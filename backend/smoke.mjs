// Run manually with Node to test loopback HTTP against the local Netlify Blobs emulator.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { server } from './dev.mjs';

const directory = await mkdtemp(join(tmpdir(), 'crous-smoke-'));
const password = randomBytes(32).toString('hex');
const token = randomBytes(32).toString('hex');
const emulator = new BlobsServer({ directory: join(directory, 'blobs'), token });
let app;
try {
  const { address } = await emulator.start();
  const store = getStore({ name: 'crous-v1', consistency: 'strong', apiURL: address, siteID: 'test', token });
  app = server({ root: directory, env: { store, password } });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const origin = 'http://127.0.0.1:' + app.address().port;
  await writeFile(join(directory, 'index.html'), 'hello');
  assert.equal(await (await fetch(origin + '/')).text(), 'hello');
  assert.equal((await fetch(origin + '/.env')).status, 404);
  const login = await fetch(origin + '/api/login', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const file = Buffer.alloc(2 * 1024 * 1024 + 200);
  file.write('%PDF-1.5\n');
  let id, url;
  for (const part of [0, 1]) {
    const query = '?name=test.pdf&part=' + part + '&total=2' + (id ? '&id=' + id : '');
    const response = await fetch(origin + '/api/upload' + query, {
      method: 'POST', headers: { origin, cookie, 'Content-Type': 'application/octet-stream' },
      body: file.subarray(part * 2097152, (part + 1) * 2097152)
    });
    assert.equal(response.status, 200);
    ({ id, url } = await response.json());
  }
  assert.equal((await fetch(origin + url)).status, 404);
  const added = await fetch(origin + '/api/books', {
    method: 'POST', headers: { origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '书', format: 'pdf', url, published: true })
  });
  assert.equal(added.status, 201);
  const content = await (await fetch(origin + '/api/content')).json();
  assert.equal(content.books[0].url, url);
  assert.ok(Buffer.from(await (await fetch(origin + url)).arrayBuffer()).equals(file));

  // Verify persistence with a fresh client for the same isolated Blobs store.
  const newPassword = randomBytes(24).toString('hex');
  const change = await fetch(origin + '/api/password', {
    method: 'PUT', headers: { origin, cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: password, newPassword, confirmPassword: newPassword })
  });
  assert.equal(change.status, 200);
  assert.equal((await fetch(origin + '/api/admin', { headers: { cookie } })).status, 401);
  const credentials = await getStore({ name: 'crous-v1', consistency: 'strong', apiURL: address, siteID: 'test', token })
    .get('account', { type: 'json' });
  assert.equal(credentials.credential.version, 1);
  assert.ok(!JSON.stringify(credentials).includes(newPassword));
  for (const [candidate, expected] of [[password, 401], [newPassword, 200]]) {
    const result = await fetch(origin + '/api/login', {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: candidate })
    });
    assert.equal(result.status, expected);
  }
  console.log('Netlify Blobs emulator + local HTTP server passed');
} finally {
  if (app) app.close();
  await emulator.stop();
  await rm(directory, { recursive: true, force: true });
}
