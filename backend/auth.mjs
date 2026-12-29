import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { check, json, readJson, update } from './common.mjs';

const lifetime = 8 * 60 * 60;
const cooldown = 15 * 60 * 1000;
const hash = s => createHash('sha256').update(s).digest();
const keyed = (key, s) => createHmac('sha256', key).update(s).digest('hex');
const derive = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

async function newCredential(password) {
  const salt = randomBytes(16);
  const digest = await derive(password, salt, 32, scryptOptions);
  return { version: 1, salt: salt.toString('hex'), digest: digest.toString('hex') };
}

async function matches(candidate, account, initial) {
  if (typeof candidate !== 'string' || !candidate.isWellFormed()) return false;
  // Once changed, the initial deployment password is never an alternative login.
  if (!Object.hasOwn(account, 'credential')) return timingSafeEqual(hash(candidate), hash(initial));
  const saved = account.credential;
  check(saved?.version === 1 && /^[a-f0-9]{32}$/.test(saved.salt) && /^[a-f0-9]{64}$/.test(saved.digest),
    503, '管理账号配置异常，请联系站点管理员');
  const digest = await derive(candidate, Buffer.from(saved.salt, 'hex'), 32, scryptOptions);
  return timingSafeEqual(digest, Buffer.from(saved.digest, 'hex'));
}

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

// Login and password changes share a throttle. Verify against the account version
// being written, including after an ETag conflict with a logout or password change.
async function authenticate({ store, password, ip }, candidate, onSuccess, session) {
  const client = keyed(password, 'client:' + ip);
  return update(store, 'account', async account => {
    const now = Date.now();
    const attempts = account.attempts ??= {};
    const sessions = account.sessions ??= {};
    for (const key in attempts) if (attempts[key].expires <= now) delete attempts[key];
    for (const key in sessions) if (sessions[key] <= now) delete sessions[key];
    if (session) check(sessions[session] > now, 401, '请重新登录绘可后台');
    check((attempts[client]?.count ?? 0) < 8, 429, '登录尝试过多，请在 15 分钟后重试');
    if (!await matches(candidate, account, password)) {
      check(attempts[client] || Object.keys(attempts).length < 2000, 429, '请稍后重试');
      const entry = attempts[client] ??= { count: 0, expires: now + cooldown };
      entry.count++;
      return false;
    }
    delete attempts[client];
    await onSuccess(account);
    return true;
  });
}

export async function login(request, env) {
  configured(env.password);
  const body = await readJson(request, 4096);
  const token = randomBytes(32).toString('hex');
  const valid = await authenticate(env, body.password, ({ sessions }) => {
    const active = Object.keys(sessions);
    if (active.length >= 20) delete sessions[active[0]];
    sessions[keyed(env.password, 'session:' + token)] = Date.now() + lifetime * 1000;
  });
  check(valid, 401, '密码错误');
  return json({ ok: true }, 200, cookie(request, token));
}

export async function changePassword(request, env) {
  const session = getSession(request, env.password);
  check(session, 401, '请先登录绘可后台');
  const { currentPassword, newPassword, confirmPassword } = await readJson(request, 8192);
  check(typeof currentPassword === 'string' && currentPassword.length, 400, '请输入当前密码');
  check(typeof newPassword === 'string' && newPassword.isWellFormed() &&
    [...newPassword].length >= 16 && [...newPassword].length <= 128,
    400, '新密码长度须为 16 至 128 个字符');
  check(newPassword === newPassword.trim() && !/[\u0000-\u001f\u007f]/.test(newPassword),
    400, '新密码不能包含控制字符或首尾空白');
  check(newPassword === confirmPassword, 400, '两次输入的新密码不一致');
  check(newPassword !== currentPassword, 400, '新密码不能与当前密码相同');
  const valid = await authenticate(env, currentPassword, async account => {
    const credential = await newCredential(newPassword);
    check(account.sessions[session] > Date.now(), 401, '请重新登录绘可后台');
    account.credential = credential;
    account.sessions = {};
    account.attempts = {};
  }, session);
  check(valid, 403, '当前密码不正确');
  return json({ ok: true }, 200, cookie(request, ''));
}
