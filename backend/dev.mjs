import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './api.mjs';
import { localStore } from './local-store.mjs';

const defaultRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', avif: 'image/avif',
  gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff',
  ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf', epub: 'application/epub+zip', wasm: 'application/wasm',
  mp3: 'audio/mpeg', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  wav: 'audio/wav', ogg: 'audio/ogg', exe: 'application/octet-stream', vtt: 'text/vtt; charset=utf-8',
  xml: 'application/xml', txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', zip: 'application/zip'
};

// Single byte ranges for media seeking and resumable downloads. Ignore unfamiliar
// units and multi-range requests, which need a multipart response.
function byteRange(value, length) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value?.trim() || '');
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1;
  return start <= end ? { start, end } : false;
}

async function staticFile(url, root, { method, headers: requestHeaders }) {
  if (!['GET', 'HEAD'].includes(method)) return new Response(null, { status: 405 });
  root = await realpath(root).catch(() => root);
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return new Response(null, { status: 400 }); }
  if (path.split('/').some(name => name.startsWith('.')) || /[\\\0]/.test(path)) return new Response(null, { status: 404 });
  const candidates = path.endsWith('/') ? [path + 'index.html'] : [path, path + '.html', path + '/index.html'];
  for (const candidate of candidates) {
    const file = await realpath(join(root, candidate)).catch(() => null);
    if (!file || !file.startsWith(root + sep)) continue;
    const info = await stat(file);
    if (!info.isFile()) continue;
    const extension = extname(file).slice(1).toLowerCase();
    const headers = {
      'Content-Type': types[extension] || 'application/octet-stream',
      'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
    };
    if (extension === 'exe' || extension === 'zip') headers['Content-Disposition'] = 'attachment';
    const range = method === 'GET' && !requestHeaders['if-range']
      ? byteRange(requestHeaders.range, info.size) : null;
    if (range === false) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + info.size } });
    }
    headers['Content-Length'] = String(range ? range.end - range.start + 1 : info.size);
    if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${info.size}`;
    const stream = method === 'HEAD' ? null : createReadStream(file, range || {});
    return new Response(stream, { status: range ? 206 : 200, headers });
  }
  return new Response('页面不存在，请先运行 npm run build', { status: 404 });
}

export function server({ root = resolve(defaultRoot), env }) {
  return createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) || !req.url.startsWith('/') || req.url.startsWith('//')) {
        res.writeHead(400).end();
        return;
      }
      const url = new URL('http://' + host + req.url);
      let response;
      if (url.pathname.startsWith('/api/')) {
        const hasBody = !['GET', 'HEAD'].includes(req.method);
        const request = new Request(url, {
          method: req.method, headers: req.headers, body: hasBody ? req : undefined, duplex: 'half'
        });
        response = await handle(request, { ...env, ip: req.socket.remoteAddress });
      } else {
        response = await staticFile(url, root, req);
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (req.method === 'HEAD' || !response.body) res.end();
      else await pipeline(response.body, res);
    } catch (error) {
      if (res.destroyed || error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
      console.error('Local server error', error.name, error.code ?? '');
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const dataDir = resolve(process.env.DATA_DIR || '.crous-data');
  const root = resolve(defaultRoot);
  if (dataDir === root || dataDir.startsWith(root + sep)) throw new Error('DATA_DIR 不能位于 dist 内');
  const env = { store: localStore(dataDir), password: process.env.ADMIN_PASSWORD, imgbedToken: process.env.IMGBED_TOKEN };
  server({ env }).listen(port, '127.0.0.1', () => {
    console.log('绘可小屋  http://127.0.0.1:' + port);
    if (!(env.password?.trim().length >= 16)) console.log('后台未开启。请在 .env 中设置至少 16 个字符的 ADMIN_PASSWORD 并重启。');
  });
}
