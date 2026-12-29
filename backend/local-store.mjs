import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

function read(path) {
  try { return readFileSync(path); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
const etag = bytes => createHash('sha256').update(bytes).digest('hex');

// A single-process, disk-backed subset of Netlify Blobs for offline development and tests.
export function localStore(root) {
  function file(key) {
    if (!/^(catalog|account|media\/[a-f0-9-]{36}\/\d+)$/.test(key)) throw new Error('Unexpected store key');
    return join(root, key);
  }
  function set(key, data, { onlyIfMatch, onlyIfNew } = {}) {
    const path = file(key);
    const current = read(path);
    if ((onlyIfNew && current) || (onlyIfMatch && (!current || etag(current) !== onlyIfMatch))) {
      return { modified: false };
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = path + '.' + randomUUID();
    writeFileSync(tmp, Buffer.from(data), { mode: 0o600 });
    renameSync(tmp, path);
    return { modified: true };
  }
  function getWithMetadata(key, { type }) {
    const bytes = read(file(key));
    if (!bytes) return null;
    const data = type === 'json' ? JSON.parse(bytes.toString())
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    return { data, etag: etag(bytes) };
  }
  return {
    getWithMetadata, set,
    get: (key, options) => getWithMetadata(key, options)?.data ?? null,
    setJSON: (key, value, options) => set(key, JSON.stringify(value), options),
    delete(key) {
      try { unlinkSync(file(key)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  };
}
