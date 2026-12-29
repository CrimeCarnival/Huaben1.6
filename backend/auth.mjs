import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { check, json, readJson, update } from './common.mjs';

const lifetime = 8 * 60 * 60;
const cooldown = 15 * 60 * 1000;
const hash = s => createHash('sha256').update(s).digest();
const keyed = (key, s) => createHmac('sha256', key).update(s).digest('hex');

function getSession(request, password) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)crous_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (token && password?.length >= 16) return keyed(password, 'session:' + token);
}

function cookie(request, token) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return { 'Set-Cookie': `crous_session=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${token ? lifetime : 0}${secure}` };
}

export function configured(password) {
  check(password?.trim().length >= 16, 503, '请先在服务端设置至少 16 个字符的 ADMIN_PASSWORD');
}

export async function loggedIn(request, { store, password }) {
  const session = getSession(request, password);
  if (!session) return false;
  const account = await store.get('account', { type: 'json' });
  return (account?.sessions?.[session] ?? 0) > Date.now();
}

export async function logout(request, { store, password }) {
  const session = getSession(request, password);
  if (session) await update(store, 'account', data => { if (data.sessions) delete data.sessions[session]; });
  return json({ ok: true }, 200, cookie(request, ''));
}

export async function login(request, { store, password, ip }) {
  configured(password);
  const body = await readJson(request, 4096);
  const client = keyed(password, 'client:' + ip);
  const token = randomBytes(32).toString('hex');
  const valid = typeof body.password === 'string' && timingSafeEqual(hash(body.password), hash(password));
  const now = Date.now();
  await update(store, 'account', account => {
    const attempts = account.attempts ??= {};
    const sessions = account.sessions ??= {};
    for (const key in attempts) if (attempts[key].expires <= now) delete attempts[key];
    for (const key in sessions) if (sessions[key] <= now) delete sessions[key];
    check((attempts[client]?.count ?? 0) < 8, 429, '登录尝试过多，请在 15 分钟后重试');
    if (!valid) {
      check(Object.keys(attempts).length < 2000, 429, '请稍后重试');
      const entry = attempts[client] ??= { count: 0, expires: now + cooldown };
      entry.count++;
      return;
    }
    delete attempts[client];
    const active = Object.keys(sessions);
    if (active.length >= 20) delete sessions[active[0]];
    sessions[keyed(password, 'session:' + token)] = now + lifetime * 1000;
  });
  check(valid, 401, '密码错误');
  return json({ ok: true }, 200, cookie(request, token));
}
