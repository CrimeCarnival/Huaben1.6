import { randomUUID } from 'node:crypto';
import { ApiError, catalog, check, json, readBytes, update } from './common.mjs';
import { loggedIn } from './auth.mjs';
import { sendFile, sendBookPart } from './imgbed.mjs';

const CHUNK = 2 * 1024 * 1024;
const DAY = 86400 * 1000;
const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  avif: 'image/avif', gif: 'image/gif', pdf: 'application/pdf', epub: 'application/epub+zip',
  mp3: 'audio/mpeg', wav: 'audio/wav'
};
const FILE = /\/api\/files\/([a-f0-9-]{36})\.(jpg|jpeg|png|webp|avif|gif|pdf|epub|mp3|wav)\b/g;
const chunkKey = (id, index) => `media/${id}/${index}`;
const urlFor = (id, ext) => `/api/files/${id}.${ext}`;
const isImage = ext => TYPES[ext].startsWith('image/');
const isAudio = ext => TYPES[ext].startsWith('audio/');
const complete = file => file && !file.removing && file.received === file.total;
const describe = (id, file) => ({
  url: urlFor(id, file.ext), type: TYPES[file.ext], size: file.size, total: file.total
});

// An ID3v2 tag (including the embedded artwork) may span multiple upload parts.
function mp3Offset(buf) {
  if (buf.toString('latin1', 0, 3) !== 'ID3') return 0;
  const size = buf.subarray(6, 10);
  check(buf.length >= 10 && [2, 3, 4].includes(buf[3]) && size.every(n => n < 128), 415, 'MP3 标签格式不正确');
  const footer = buf[3] === 4 && (buf[5] & 16) ? 10 : 0;
  return 10 + size.reduce((sum, n) => sum * 128 + n, 0) + footer;
}

function checkMp3Frame(buf) {
  // MPEG layer III sync, version, layer, bitrate and sample rate.
  check(buf.length >= 4 && buf[0] === 255 && (buf[1] & 0xe6) === 0xe2 && (buf[1] & 24) !== 8 &&
    (buf[2] & 240) !== 240 && (buf[2] & 12) !== 12, 415, '未找到有效的 MP3 音频帧');
}

function matchesHeader(buf, ext) {
  const head = buf.toString('latin1', 0, 128);
  switch (ext) {
    case 'pdf': return head.startsWith('%PDF-');
    // The first EPUB ZIP entry is the uncompressed 'mimetype' file.
    case 'epub': return head.startsWith('PK\x03\x04') && head.includes('mimetypeapplication/epub+zip');
    case 'png': return head.startsWith('\x89PNG\r\n\x1a\n');
    case 'jpg': case 'jpeg': return head.startsWith('\xff\xd8\xff');
    case 'gif': return /^GIF8[79]a/.test(head);
    case 'webp': return head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP';
    case 'avif': return head.slice(4, 8) === 'ftyp' && /avif|avis/.test(head.slice(8));
    case 'wav': return buf.length >= 44 && head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE' && buf.includes('fmt ');
    default: return false;
  }
}

export function validateUrl(value, files, kind) {
  if (!value) return '';
  const local = [...value.matchAll(FILE)][0];
  if (local?.[0] === value) {
    const [, id, ext] = local;
    check(complete(files[id]) && files[id].ext === ext, 400, '站内文件不存在或上传未完成');
    check(kind === 'image' ? isImage(ext) : kind === 'audio' ? isAudio(ext) : kind === ext, 400, '文件与所选格式不一致');
    return value;
  }
  let url;
  try { url = new URL(value); } catch { throw new ApiError(400, '链接格式有误，请使用 HTTPS 地址'); }
  check(url.protocol === 'https:' && !url.username && !url.password, 400, '只支持无登录凭据的 HTTPS 地址');
  return url.href;
}

export function references({ books, posts, music = [] }, publishedOnly = false) {
  const links = new Set();
  for (const item of [...books, ...posts, ...music]) {
    if (publishedOnly && !item.published) continue;
    for (const value of [item.cover, item.url]) if (value?.startsWith('/api/files/')) links.add(value);
    if (item.content) {
      // A song's publication state is controlled by the playlist, not incidental post text.
      for (const [link, , ext] of item.content.matchAll(FILE)) if (!isAudio(ext)) links.add(link);
    }
  }
  return links;
}

// Retain draft resources. The 24h grace period starts when the last reference goes away.
export function refreshReferences(data) {
  const links = references(data);
  for (const link of links) {
    const [, id, ext] = [...link.matchAll(FILE)][0];
    const file = data.files[id];
    check(complete(file) && file.ext === ext, 400, '正文中有失效的站内文件，请重新上传');
    delete file.orphanedAt;
  }
  for (const [id, file] of Object.entries(data.files)) {
    if (!links.has(urlFor(id, file.ext))) file.orphanedAt ??= Date.now();
  }
}

export function backup({ books, posts, files, music, musicRevision, ipControlUrl = '', showSamples = true, projectLinks = {} }) {
  const links = references({ books, posts, music });
  const included = Object.entries(files)
    .filter(([id, file]) => links.has(urlFor(id, file.ext)))
    .map(([id, file]) => describe(id, file));
  return json({ version: 1, exportedAt: new Date().toISOString(), books, posts, music, musicRevision,
    ipControlUrl, showSamples, projectLinks, files: included },
    200, { 'Content-Disposition': 'attachment; filename="crous-content.json"' });
}

async function getPart(store, id, index) {
  const bytes = await store.get(chunkKey(id, index), { type: 'arrayBuffer' });
  check(bytes, 503, '读取分片失败，请稍后重试');
  return Buffer.from(bytes);
}

async function readRange(store, id, start, end) {
  const first = Math.floor(start / CHUNK), last = Math.floor(end / CHUNK);
  const parts = await Promise.all(Array.from({ length: last - first + 1 }, async (_, n) => {
    const bytes = await getPart(store, id, first + n);
    return bytes.subarray(n === 0 ? start % CHUNK : 0, n + first === last ? end % CHUNK + 1 : undefined);
  }));
  return Buffer.concat(parts);
}

// Match native audio players' single-range reads while keeping each response at most 4 MiB.
async function downloadAudio(request, store, id, size, headers) {
  headers['Accept-Ranges'] = 'bytes';
  if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(size) } });
  const range = request.headers.get('Range');
  let start = 0, end = size - 1;
  if (range !== null) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (match) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + size } });
    }
    end = Math.min(end, start + 2 * CHUNK - 1);
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  } else {
    check(size <= 2 * CHUNK, 413, '大音频请使用 Range 或分片读取');
  }
  headers['Content-Length'] = String(end - start + 1);
  return new Response(await readRange(store, id, start, end), { status: range === null ? 200 : 206, headers });
}

export async function download(request, env, url) {
  const match = [...url.pathname.matchAll(FILE)][0];
  check(match?.[0] === url.pathname, 404, '文件不存在');
  const [, id, ext] = match;
  const data = await catalog(env.store);
  const file = data.files[id];
  check(complete(file) && file.ext === ext &&
    (references(data, true).has(url.pathname) || await loggedIn(request, env)), 404, '文件不存在');
  const query = url.searchParams;
  if (query.get('meta') === '1') return json(describe(id, file));
  const part = query.get('part');
  const headers = { 'Content-Type': TYPES[ext], 'Content-Disposition': isImage(ext) || isAudio(ext) ? 'inline' : 'attachment' };
  if (part !== null) {
    check(/^\d{1,2}$/.test(part) && Number(part) < file.total, 416, '分片编号无效');
    headers['Content-Type'] = 'application/octet-stream';
    return new Response(await getPart(env.store, id, Number(part)), { headers });
  }
  if (isAudio(ext)) return downloadAudio(request, env.store, id, file.size, headers);
  if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Length': String(file.size) } });
  check(file.size <= 2 * CHUNK, 413, '大文件请通过小屋阅读器分片下载');
  const parts = await Promise.all(Array.from({ length: file.total }, (_, n) => getPart(env.store, id, n)));
  return new Response(Buffer.concat(parts), { headers });
}

export async function upload(request, env, query) {
  const { store } = env;
  const name = query.get('name') ?? '';
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  check(ext && Object.hasOwn(TYPES, ext), 415, '仅支持 PDF、EPUB、MP3、WAV、JPG、PNG、WEBP、GIF 和 AVIF');
  const part = query.get('part'), total = query.get('total');
  check(/^\d{1,2}$/.test(part) && /^[1-9]\d?$/.test(total) && +part < +total, 400, '分片参数有误');
  check(+total <= (isImage(ext) ? 2 : 64), 413, '书籍和音频上限为 128 MiB，图片上限为 4 MiB');
  const bytes = await readBytes(request, CHUNK);
  check(bytes.length && (+part === +total - 1 || bytes.length === CHUNK), 400, '除末片外，每片必须为 2 MiB');
  const id = +part === 0 ? randomUUID() : query.get('id');
  check(/^[a-f0-9-]{36}$/.test(id), 400, '上传标识无效');
  // The first part pins the destination. Adding a token halfway through an upload
  // must never turn a local draft into an externally hosted file.
  let external = !isAudio(ext) && Boolean(env.imgbedToken) && query.get('storage') !== 'site';
  let uploadId, warning, pendingFrame;
  if (+part === 0) {
    if (ext === 'mp3') {
      const offset = mp3Offset(bytes);
      if (offset + 4 <= bytes.length) checkMp3Frame(bytes.subarray(offset));
      else {
        check(+total > 1 && offset + 4 <= +total * CHUNK, 415, 'MP3 标签不完整');
        pendingFrame = offset;
      }
    } else check(matchesHeader(bytes, ext), 415, '文件内容与扩展名不符，或格式不规范');
    await update(store, 'catalog', data => {
      data.files[id] = { ext, total: +total, received: 0, size: 0, orphanedAt: Date.now(), external };
      if (pendingFrame) data.files[id].pendingFrame = pendingFrame;
    });
  } else {
    const file = (await catalog(store)).files[id];
    check(file && !file.removing && file.ext === ext && file.total === +total && file.received === +part,
      409, '上传已失效或分片顺序有误，请重新上传');
    ({ external, uploadId, warning, pendingFrame } = file);
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  const result = await store.set(chunkKey(id, +part), buffer, { onlyIfNew: true });
  check(result.modified || bytes.equals(await getPart(store, id, +part)), 409, '分片内容冲突，请重新上传');
  if (pendingFrame && +part + 1 === +total) {
    check(pendingFrame + 4 <= +part * CHUNK + bytes.length, 415, 'MP3 标签不完整');
    checkMp3Frame(await readRange(store, id, pendingFrame, pendingFrame + 3));
  }
  let remote;
  if (external) {
    try {
      if (!env.imgbedToken) throw Error('Missing upload token');
      if (!isImage(ext) && +total > 1) {
        remote = await sendBookPart(env, id + '.' + ext, TYPES[ext], bytes, +part, +total, uploadId);
      } else if (+part + 1 === +total) {
        const chunks = +part === 0 ? [bytes] : [await getPart(store, id, 0), bytes];
        remote = { url: await sendFile(env, id + '.' + ext, TYPES[ext], chunks) };
      }
    } catch {
      // Never expose provider messages, request URLs or credentials.
      if (isImage(ext)) throw new ApiError(502, '图床上传失败，请检查上传令牌和图床设置，或改用图片直链');
      external = false;
      warning = '图床未确认上传成功，书籍已保存在本站。请检查上传令牌、存储渠道或粘贴图床直链。';
    }
  }
  const file = await update(store, 'catalog', data => {
    const record = data.files[id];
    check(record && !record.removing && record.received === +part, 409, '分片已处理，请重新上传');
    if (remote?.uploadId) record.uploadId = remote.uploadId;
    else delete record.uploadId;
    if (warning) {
      record.external = false;
      record.warning = warning;
    }
    record.received++;
    if (record.received === record.total) delete record.pendingFrame;
    record.orphanedAt = Date.now();
    record.size += bytes.length;
    return record;
  });
  if (file.received < file.total) return json({ id });
  if (remote?.url) {
    // Large uploads may use 64 parts. Let the regular orphan cleanup reclaim these
    // after the retention period instead of risking a timeout in the last request.
    if (file.total <= 2) await removeFile(store, id, file);
    return json({ id, url: remote.url });
  }
  return json({ id, url: urlFor(id, ext), warning });
}

async function removeFile(store, id, file) {
  // A failed catalog write may have left one more physical chunk than the manifest records.
  const count = Math.min(file.received + 1, file.total);
  for (let offset = 0; offset < count; offset += 8) {
    const batch = Array.from({ length: Math.min(8, count - offset) }, (_, i) => store.delete(chunkKey(id, offset + i)));
    await Promise.all(batch);
  }
  await update(store, 'catalog', data => { delete data.files[id]; });
}

export async function cleanup({ store }) {
  // Mark before deleting so that a concurrent edit cannot reclaim a file during removal.
  const { batch, remaining } = await update(store, 'catalog', data => {
    const unused = Object.entries(data.files).filter(([, f]) => f.orphanedAt <= Date.now() - DAY);
    const batch = unused.slice(0, 4);
    for (const [, file] of batch) file.removing = true;
    return { batch, remaining: unused.length - batch.length };
  });
  for (const [id, file] of batch) await removeFile(store, id, file);
  return json({ ok: true, removed: batch.length, remaining });
}
