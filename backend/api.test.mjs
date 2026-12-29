import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { handle } from './api.mjs';
import { localStore } from './local-store.mjs';

const origin = 'https://test.local';
const chunk = 2 * 1024 * 1024;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a6kAAAAASUVORK5CYII=', 'base64');

export function fixture(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'crous-api-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  const env = { store: localStore(directory), password: randomBytes(32).toString('hex'), ip: '127.0.0.1', ...options };
  let cookie = '';
  async function call(path, method = 'GET', body, headers = {}) {
    const raw = Buffer.isBuffer(body);
    const request = new Request(origin + path, {
      method, headers: { origin, cookie, 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...headers },
      body: raw ? body : JSON.stringify(body)
    });
    return handle(request, env);
  }
  async function login(password = env.password) {
    const response = await call('/api/login', 'POST', { password });
    assert.equal(response.status, 200);
    const full = response.headers.get('Set-Cookie');
    assert.match(full, /HttpOnly; SameSite=Strict; Path=\/api; Max-Age=28800; Secure/);
    cookie = full.split(';')[0];
    return cookie;
  }
  const guest = path => call(path, 'GET', undefined, { cookie: '' });
  return { directory, env, call, guest, login };
}

test('disabled admin, failed login throttling, same-origin writes and logout', async t => {
  const { env, call, login } = fixture(t);
  const password = env.password;
  env.password = '';
  assert.equal((await call('/api/admin')).status, 503);
  assert.equal((await call('/api/content')).status, 200);
  env.password = password;
  assert.equal((await call('/api/admin')).status, 401);
  assert.equal((await call('/api/login', 'POST', { password }, { origin: 'https://elsewhere.test' })).status, 403);
  for (let n = 0; n < 8; n++) assert.equal((await call('/api/login', 'POST', { password: 'bad' })).status, 401);
  assert.equal((await call('/api/login', 'POST', { password })).status, 429);
  env.ip = '127.0.0.2';
  await login();
  assert.equal((await call('/api/admin')).status, 200);
  assert.equal((await call('/api/settings', 'PUT', { showSamples: false }, { origin: '' })).status, 403);
  env.password = randomBytes(24).toString('hex');
  assert.equal((await call('/api/admin')).status, 401);
  await login();
  assert.equal((await call('/api/logout', 'POST', {})).status, 200);
  assert.equal((await call('/api/admin')).status, 401);
});

function passwordChange(currentPassword, newPassword) {
  return { currentPassword, newPassword, confirmPassword: newPassword };
}

test('password changes require an active same-origin session and valid credentials', async t => {
  const { env, login, call } = fixture(t);
  const change = (body, headers) => call('/api/password', 'PUT', body, headers);
  const valid = passwordChange(env.password, randomBytes(24).toString('hex'));
  assert.equal((await change(valid)).status, 401);
  await login();
  for (const origin of ['', 'https://elsewhere.test']) {
    assert.equal((await change(valid, { origin })).status, 403);
  }
  for (const body of [
    {}, { ...valid, currentPassword: undefined }, { ...valid, newPassword: undefined },
    { ...valid, confirmPassword: undefined }, { ...valid, confirmPassword: 'different' },
    ...[null, 42, 'x'.repeat(15), 'x'.repeat(129), env.password, ' ' + valid.newPassword, valid.newPassword + ' ']
      .map(next => passwordChange(env.password, next))
  ]) {
    assert.equal((await change(body)).status, 400);
  }
  assert.equal((await change({ ...valid, currentPassword: 'incorrect' })).status, 403);
  assert.equal((await call('/api/admin')).status, 200);
  await login();
});

test('password changes survive reopening storage, revoke all sessions and stay out of exports', async t => {
  const { directory, env, call, login } = fixture(t);
  const initial = env.password, first = randomBytes(8).toString('hex'), second = randomBytes(64).toString('hex');
  const otherCookie = await login();
  const cookie = await login();
  assert.notEqual(cookie, otherCookie);
  assert.equal((await call('/api/admin', 'GET', undefined, { cookie: otherCookie })).status, 200);
  const changed = await call('/api/password', 'PUT', passwordChange(initial, first));
  assert.equal(changed.status, 200);
  assert.deepEqual(await changed.json(), { ok: true });
  assert.match(changed.headers.get('Set-Cookie'), /crous_session=;.*Max-Age=0/);
  for (const stale of [cookie, otherCookie]) {
    assert.equal((await call('/api/admin', 'GET', undefined, { cookie: stale })).status, 401);
    assert.equal((await call('/api/password', 'PUT', passwordChange(first, second), { cookie: stale })).status, 401);
  }
  env.store = localStore(directory);
  assert.equal((await call('/api/login', 'POST', { password: initial })).status, 401);
  await login(first);
  assert.equal((await call('/api/password', 'PUT', passwordChange(initial, second))).status, 403);
  assert.equal((await call('/api/password', 'PUT', passwordChange(first, second))).status, 200);
  assert.equal((await call('/api/admin')).status, 401);
  env.store = localStore(directory);
  for (const password of [initial, first]) {
    assert.equal((await call('/api/login', 'POST', { password })).status, 401);
  }
  await login(second);
  const account = await env.store.get('account', { type: 'json' });
  const credentials = [initial, first, second];
  assert.ok(credentials.every(value => !JSON.stringify(account).includes(value)));
  for (const path of ['/api/content', '/api/admin', '/api/backup']) {
    const response = await call(path);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.ok(credentials.every(value => !body.includes(value)));
    assert.doesNotMatch(body, /password|credential|hash|salt|sessions|attempts/i);
  }
});

test('repeated wrong current passwords are throttled even with an active session', async t => {
  const { login, call } = fixture(t);
  await login();
  const attempt = () => call('/api/password', 'PUT', passwordChange('incorrect', randomBytes(24).toString('hex')));
  for (let n = 0; n < 8; n++) assert.equal((await attempt()).status, 403);
  assert.equal((await attempt()).status, 429);
});

test('concurrent password changes cannot replace the winning credential', async t => {
  const { env, login, call } = fixture(t);
  await login();
  const next = [randomBytes(24).toString('hex'), randomBytes(24).toString('hex')];
  const results = await Promise.all(next.map(value => call('/api/password', 'PUT', passwordChange(env.password, value))));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  const winner = results.findIndex(r => r.status === 200);
  assert.ok([401, 403, 409].includes(results[1 - winner].status));
  assert.equal((await call('/api/login', 'POST', { password: next[1 - winner] })).status, 401);
  await login(next[winner]);
});

test('settings are partial, public and included in the private backup', async t => {
  const { call, login, guest } = fixture(t);
  assert.deepEqual(await (await guest('/api/content')).json(), {
    books: [], posts: [], showSamples: true, ipControlUrl: '', projectLinks: {}
  });
  await login();
  const link = 'https://example.org/app.zip';
  assert.equal((await call('/api/settings', 'PUT', { ipControlUrl: 'http://example.org' })).status, 400);
  assert.equal((await call('/api/settings', 'PUT', { ipControlUrl: link })).status, 200);
  assert.equal((await call('/api/settings', 'PUT', { showSamples: false })).status, 200);
  assert.equal((await call('/api/settings', 'PUT', { showSamples: 'true' })).status, 400);
  assert.equal((await guest('/api/backup')).status, 401);
  for (const path of ['/api/backup', '/api/admin', '/api/content']) {
    const result = await (await call(path)).json();
    assert.equal(result.ipControlUrl, link);
    assert.equal(result.showSamples, false);
  }
  assert.equal((await call('/api/settings', 'PUT', { ipControlUrl: '' })).status, 200);
  assert.equal((await (await guest('/api/content')).json()).ipControlUrl, '');
});

test('public project downloads and canonical BV IDs survive partial saves and backup', async t => {
  const { call, login, guest } = fixture(t);
  const save = projectLinks => call('/api/settings', 'PUT', { projectLinks });
  const bilibili = 'BV1d2345AbCd';
  const downloads = {
    sfxhome: 'https://downloads.example.org/sfx.zip',
    'remote-control': 'https://example.org/remote',
    'league-cooldown': 'https://example.org/league.zip?version=1',
    ysmpro: 'https://example.org/ysmpro.zip'
  };
  assert.equal((await save(downloads)).status, 401);
  await login();
  const ipControlUrl = 'https://example.org/ip.zip';
  await call('/api/settings', 'PUT', { ipControlUrl, showSamples: false });
  assert.equal((await save(downloads)).status, 200);
  for (const input of [bilibili, 'https://www.bilibili.com/video/' + bilibili + '/?p=1#play',
    'https://m.bilibili.com/video/' + bilibili, 'https://bilibili.com/video/' + bilibili + '/']) {
    const response = await save({ bilibili: input });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).projectLinks, { ...downloads, bilibili });
  }
  await call('/api/settings', 'PUT', { showSamples: true });
  for (const path of ['/api/admin', '/api/content', '/api/backup']) {
    const result = await (await (path === '/api/content' ? guest(path) : call(path))).json();
    assert.deepEqual(result.projectLinks, { ...downloads, bilibili });
    assert.equal(result.ipControlUrl, ipControlUrl);
    assert.equal(result.showSamples, true);
  }
  const cleared = await (await save({ bilibili: '', sfxhome: '' })).json();
  assert.deepEqual(cleared.projectLinks, { ...downloads, bilibili: '', sfxhome: '' });
  assert.deepEqual((await (await guest('/api/content')).json()).projectLinks, cleared.projectLinks);
});

test('rejects unknown projects, non-HTTPS downloads and nonstandard Bilibili URLs atomically', async t => {
  const { call, guest, login } = fixture(t);
  await login();
  const links = [
    null, false, 'link', [], { unknown: '' }, { ipControlUrl: '' }, { constructor: '' },
    { ['__proto__']: 'https://example.org' }, { sfxhome: 5 }, { bilibili: null },
    ...['http://example.org', 'https:user', 'javascript:alert(1)', 'https://user:pwd@example.org',
      '/api/files/book.pdf', 'https://example.org/' + 'a'.repeat(2050)].map(sfxhome => ({ sfxhome })),
    ...['BV123', 'https://b23.tv/abcd', 'https://bilibili.com.evil.test/video/BV1d2345AbCd',
      'http://www.bilibili.com/video/BV1d2345AbCd', 'https://me@bilibili.com/video/BV1d2345AbCd',
      'https://www.bilibili.com/video/BV1d2345AbCd/injected'].map(bilibili => ({ bilibili }))
  ];
  for (const projectLinks of links) {
    assert.equal((await call('/api/settings', 'PUT', { projectLinks, showSamples: false })).status, 400);
  }
  const data = await (await guest('/api/content')).json();
  assert.equal(data.showSamples, true);
  assert.deepEqual(data.projectLinks, {});
});

test('rejects invalid records, file signatures, oversized chunks and malformed uploads', async t => {
  const { call, login } = fixture(t);
  await login();
  for (const url of ['javascript:alert(1)', 'data:text/plain,test', 'https://user:pwd@example.org', '//example.org', '/api/files/x.pdf']) {
    assert.equal((await call('/api/books', 'POST', { title: 'A', url })).status, 400);
  }
  assert.equal((await call('/api/posts', 'POST', { title: '无正文' })).status, 400);
  assert.equal((await call('/api/upload?name=x.svg&part=0&total=1', 'POST', png)).status, 415);
  assert.equal((await call('/api/upload?name=x.pdf&part=0&total=1', 'POST', png)).status, 415);
  assert.equal((await call('/api/upload?name=x.epub&part=0&total=1', 'POST', Buffer.from('PK\x03\x04'))).status, 415);
  assert.equal((await call('/api/upload?name=x.pdf&part=0&total=65', 'POST', png)).status, 413);
  assert.equal((await call('/api/upload?name=x.png&part=0&total=1', 'POST', Buffer.alloc(chunk + 1))).status, 413);
  assert.equal((await call('/api/upload?name=x.png&part=1&total=2&id=bad', 'POST', png)).status, 400);
});

test('larger PDF uploads in order, public reads reassemble bytes, unpublishing revokes access', async t => {
  const { login, call, guest } = fixture(t);
  await login();
  const bytes = Buffer.alloc(3 * chunk + 731, 0x35);
  bytes.write('%PDF-1.5\n');
  let id, url;
  for (let index = 0; index < 4; index++) {
    const part = bytes.subarray(index * chunk, (index + 1) * chunk);
    const query = `/api/upload?name=book.pdf&total=4&part=${index}` + (id ? '&id=' + id : '');
    const response = await call(query, 'POST', part);
    assert.equal(response.status, 200);
    ({ id, url } = await response.json());
    if (index < 3) assert.equal(url, undefined);
  }
  assert.equal((await guest(url)).status, 404);
  const { item } = await (await call('/api/books', 'POST', { title: '分片测试', url, format: 'pdf' })).json();
  assert.equal((await guest(url + '?part=0')).status, 404);
  assert.equal((await call('/api/books/' + item.id, 'PUT', { published: true })).status, 200);
  assert.equal((await guest(url)).status, 413);
  assert.equal((await guest(url + '?part=4')).status, 416);
  const meta = await (await guest(url + '?meta=1')).json();
  assert.equal(meta.size, bytes.length);
  assert.equal(meta.total, 4);
  const reads = [];
  for (let n = 0; n < meta.total; n++) reads.push(Buffer.from(await (await guest(url + '?part=' + n)).arrayBuffer()));
  assert.ok(Buffer.concat(reads).equals(bytes));
  assert.equal((await call('/api/books/' + item.id, 'PUT', { published: false })).status, 200);
  assert.equal((await guest(url + '?meta=1')).status, 404);
  assert.equal((await call('/api/books/' + item.id, 'DELETE')).status, 200);
});

test('draft references retain local images, publication and removal control file access, cleanup waits 24h', async t => {
  const { login, call, guest, env } = fixture(t);
  await login();
  const { id, url } = await (await call('/api/upload?name=x.png&part=0&total=1', 'POST', png)).json();
  const { item } = await (await call('/api/posts', 'POST', { title: '图文', content: '![图](' + url + ')' })).json();
  assert.equal((await guest(url)).status, 404);
  assert.equal((await (await guest('/api/content')).json()).posts.length, 0);
  assert.equal((await (await call('/api/backup')).json()).files[0].url, url);
  assert.equal((await call('/api/posts/' + item.id, 'PUT', { published: true })).status, 200);
  const resource = await guest(url);
  assert.equal(resource.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await resource.arrayBuffer()).equals(png));
  await call('/api/posts/' + item.id, 'DELETE');
  assert.equal((await guest(url)).status, 404);
  assert.equal((await (await call('/api/cleanup', 'POST', {})).json()).removed, 0);
  const data = await env.store.get('catalog', { type: 'json' });
  data.files[id].orphanedAt = Date.now() - 25 * 60 * 60 * 1000;
  await env.store.setJSON('catalog', data);
  assert.equal((await (await call('/api/cleanup', 'POST', {})).json()).removed, 1);
  assert.equal((await call(url)).status, 404);
  assert.equal(await env.store.get('media/' + id + '/0', { type: 'arrayBuffer' }), null);
});

test('Cloudflare ImgBed uses only server token and a fixed host, with a mock provider', async t => {
  const { login, call, env } = fixture(t, { imgbedToken: 'test-token' });
  await login();
  let request;
  env.fetch = async (url, options) => {
    request = { url, options };
    return Response.json([{ src: '/file/one.png' }]);
  };
  const upload = () => call('/api/upload?name=one.png&part=0&total=1', 'POST', png);
  assert.equal((await (await upload()).json()).url, 'https://cloudflare-imgbed-a5u.pages.dev/file/one.png');
  assert.equal(request.url, 'https://cloudflare-imgbed-a5u.pages.dev/upload');
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.equal(request.options.body.get('file').size, png.length);
  env.fetch = async () => Response.json([{ src: 'https://example.org/file/x.png' }]);
  assert.equal((await upload()).status, 502);
});

test('ImgBed accepts a book via the server and local-only uploads never contact the provider', async t => {
  const { login, call, guest, env } = fixture(t, { imgbedToken: 'test-token' });
  await login();
  const calls = [];
  env.fetch = async (url, options) => {
    calls.push({ url, options });
    return Response.json([{ src: '/file/novel.epub' }]);
  };
  const epub = Buffer.from('PK\x03\x04mimetypeapplication/epub+zip');
  const endpoint = '/api/upload?name=novel.epub&part=0&total=1';
  const result = await (await call(endpoint, 'POST', epub)).json();
  assert.equal(result.url, 'https://cloudflare-imgbed-a5u.pages.dev/file/novel.epub');
  assert.equal(calls[0].url, 'https://cloudflare-imgbed-a5u.pages.dev/upload');
  const { headers, body, redirect } = calls[0].options;
  assert.equal(redirect, 'error');
  assert.equal(headers.Authorization, 'Bearer test-token');
  assert.equal(body.get('file').type, 'application/epub+zip');
  assert.ok(Buffer.from(await body.get('file').arrayBuffer()).equals(epub));
  const local = await (await call(endpoint + '&storage=site', 'POST', epub)).json();
  assert.match(local.url, /^\/api\/files\//);
  assert.equal((await guest(local.url)).status, 404);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(await (await call('/api/admin')).text(), /test-token/);
});

test('multipart books use ImgBed init, sequential chunks and merge without exposing the provider ID', async t => {
  const { login, call, env } = fixture(t, { imgbedToken: 'test-token' });
  await login();
  const routes = [], sent = [];
  const uploadId = 'upload_123_random';
  env.fetch = async (url, { body }) => {
    routes.push(new URL(url).search);
    if (routes.length === 1) return Response.json({ success: true, uploadId });
    if (body.get('uploadId') !== uploadId || body.get('totalChunks') !== '2' ||
        body.get('originalFileType') !== 'application/pdf') throw Error('invalid form');
    if (body.has('file')) {
      sent.push(Buffer.from(await body.get('file').arrayBuffer()));
      return Response.json({ success: true, uploadId, chunkIndex: Number(body.get('chunkIndex')) });
    }
    return Response.json([{ src: '/file/book.pdf' }]);
  };
  const endpoint = '/api/upload?name=book.pdf&total=2&part=';
  const first = Buffer.alloc(chunk);
  first.write('%PDF-1.6');
  const result = await (await call(endpoint + '0', 'POST', first)).json();
  assert.deepEqual(Object.keys(result), ['id']);
  const last = Buffer.from('%%EOF');
  const finish = await (await call(endpoint + '1&id=' + result.id, 'POST', last)).json();
  assert.deepEqual(finish, { id: result.id, url: 'https://cloudflare-imgbed-a5u.pages.dev/file/book.pdf' });
  assert.deepEqual(routes, ['?initChunked=true', '?chunked=true', '?chunked=true', '?chunked=true&merge=true']);
  assert.ok(sent[0].equals(first) && sent[1].equals(last));
  assert.doesNotMatch(await (await call('/api/backup')).text(), /test-token|upload_123_random/);
});

test('failed provider uploads preserve all local parts and never publish a draft or return secrets', async t => {
  const { login, call, guest, env } = fixture(t, { imgbedToken: 'test-token' });
  await login();
  let attempts = 0;
  env.fetch = async () => {
    attempts++;
    return Response.json({ error: 'test-token' }, { status: 403 });
  };
  const endpoint = '/api/upload?name=book.pdf&total=2&part=';
  const first = Buffer.alloc(chunk);
  first.write('%PDF-1.6');
  const { id } = await (await call(endpoint + '0', 'POST', first)).json();
  const last = Buffer.from('%%EOF');
  const result = await (await call(endpoint + '1&id=' + id, 'POST', last)).json();
  assert.equal(attempts, 1);
  assert.match(result.warning, /已保存在本站/);
  assert.doesNotMatch(JSON.stringify(result), /test-token/);
  assert.equal(result.url, '/api/files/' + id + '.pdf');
  assert.equal((await guest(result.url)).status, 404);
  assert.ok(Buffer.from(await (await call(result.url)).arrayBuffer()).equals(Buffer.concat([first, last])));
  env.fetch = async () => Response.json([{ src: 'https://other.test/file/redirect.pdf' }]);
  const unsafe = await (await call('/api/upload?name=book.pdf&total=1&part=0', 'POST', first)).json();
  assert.match(unsafe.warning, /已保存在本站/);
  assert.match(unsafe.url, /^\/api\/files\//);
});

test('concurrent edits to different records do not overwrite one another', async t => {
  const { call, login } = fixture(t);
  await login();
  const writes = await Promise.all([1, 2, 3, 4].map(number => call('/api/books', 'POST',
    { title: '书 ' + number, url: 'https://example.org/book/' + number, published: true })));
  assert.ok(writes.every(response => response.status === 201));
  const data = await (await call('/api/content')).json();
  assert.equal(data.books.length, 4);
});
