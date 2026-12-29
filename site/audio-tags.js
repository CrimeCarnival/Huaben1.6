// Parse only bounded metadata slices. Audio data stays in Blob slices, never in a
// text decoder; artwork is always embedded raster data, never a fetched URL.
const MiB = 1024 * 1024;
const maxTags = 8 * MiB;
const maxArt = 4 * MiB;
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const uint = (b, i, little = false) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(i, little);
const invalid = () => Error('音频文件结构不完整，请重新导出 MP3 或 WAV。');

async function read(file, offset, length, signal) {
  signal?.throwIfAborted();
  const data = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  signal?.throwIfAborted();
  return data;
}

function clean(text) {
  return text.split('\0', 1)[0].normalize('NFC').replace(/[\x00-\x1f\x7f\s]+/g, ' ')
    .trim().slice(0, 100).replace(/[\ud800-\udbff]$/, '').trim();
}

function decode(bytes, encoding = 0) {
  const b = bytes.subarray(0, 1024);
  let codec = 'utf-8';
  if (encoding === 2 || (b[0] === 254 && b[1] === 255)) codec = 'utf-16be';
  else if (encoding === 1 || (b[0] === 255 && b[1] === 254)) codec = 'utf-16le';
  try { return clean(new TextDecoder(codec, { fatal: true }).decode(b)); }
  catch { return encoding === 0 ? clean(new TextDecoder('windows-1252').decode(b)) : ''; }
}

function syncSize(b, offset) {
  let n = 0;
  for (let p = offset; p < offset + 4; p++) {
    if (p >= b.length || b[p] > 127) throw invalid();
    n = n * 128 + b[p];
  }
  return n;
}

function unsync(bytes) {
  let end = 0;
  for (let i = 0; i < bytes.length; i++) {
    bytes[end++] = bytes[i];
    if (bytes[i] === 255 && bytes[i + 1] === 0) i++;
  }
  return bytes.subarray(0, end);
}

function picture(frame, old, info) {
  const encoding = frame[0];
  const mimeEnd = old ? 3 : frame.indexOf(0, 1);
  if (mimeEnd < 1 || mimeEnd > 128 || encoding > 3 || ascii(frame, 1, 3) === '-->') return;
  const front = frame[mimeEnd + 1] === 3;
  const kind = front ? 'front' : 'cover';
  if (info[kind]) return;
  // Description strings use one or two bytes for their terminating NUL.
  const width = encoding === 1 || encoding === 2 ? 2 : 1;
  let p = mimeEnd + 2;
  for (; p < frame.length && p < 65536; p += width) {
    if (!frame[p] && (width === 1 || frame[p + 1] === 0)) break;
  }
  if (p >= 65536) return;
  const image = frame.subarray(p + width);
  if (image.length < 12 || image.length > maxArt) return;
  let ext;
  if (ascii(image, 0, 3) === '\xff\xd8\xff') ext = 'jpg';
  else if (ascii(image, 0, 8) === '\x89PNG\r\n\x1a\n') ext = 'png';
  else if (ascii(image, 0, 4) === 'RIFF' && ascii(image, 8, 4) === 'WEBP') ext = 'webp';
  else return;
  info[kind] = new File([image], 'cover.' + ext, { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext });
}

async function validCover(info, signal) {
  for (const file of [info.front, info.cover]) {
    if (!file) continue;
    if (typeof createImageBitmap !== 'function') return file;
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      return file;
    } catch {
      signal?.throwIfAborted();
    }
  }
  return null;
}

function parseId3(bytes, info) {
  const version = bytes[3], flags = bytes[5];
  if (bytes.length < 10 || ascii(bytes, 0, 3) !== 'ID3' || version < 2 || version > 4) return;
  const old = version === 2;
  const modern = version === 4;
  let tag = bytes.subarray(10, 10 + syncSize(bytes, 6));
  if (!modern && flags & 128) tag = unsync(tag);
  let p = 0;
  if (flags & 64) {
    if (old || tag.length < 4) return;
    p = modern ? syncSize(tag, 0) : uint(tag, 0) + 4;
  }
  const header = old ? 6 : 10;
  for (let i = 0; i < 1024 && p + header <= tag.length && tag[p]; i++) {
    const id = ascii(tag, p, old ? 3 : 4);
    // v2.2 uses a three-byte length, v2.3 a four-byte length, v2.4 a syncsafe length.
    const length = old ? uint(tag, p + 2) & 0xffffff : modern ? syncSize(tag, p + 4) : uint(tag, p + 4);
    const format = old ? 0 : tag[p + 9];
    p += header;
    if (p + length > tag.length) break;
    let data = tag.subarray(p, p + length);
    p += length;
    if (format & (modern ? 12 : 192)) continue; // compressed or encrypted
    if (modern && ((flags & 128) || (format & 2))) data = unsync(data);
    if (format & (modern ? 64 : 32)) data = data.subarray(1);
    if (modern && format & 1) data = data.subarray(4);
    if (id === 'TIT2' || id === 'TT2') info.title ||= decode(data.subarray(1), data[0]);
    if (id === 'APIC' || id === 'PIC') picture(data, old, info);
    if (info.title && info.front) break;
  }
}

async function mp3(file, signal, info) {
  let start = 0, end = file.size, budget = maxTags;
  for (let count = 0; ; count++) {
    const header = await read(file, start, 10, signal);
    if (ascii(header, 0, 3) !== 'ID3') break;
    if (count >= 8) throw invalid();
    const size = 10 + syncSize(header, 6);
    const footer = header[3] === 4 && (header[5] & 16) ? 10 : 0;
    if (start + size + footer > end) throw invalid();
    if (info && size <= budget) {
      parseId3(await read(file, start, size, signal), info);
      budget -= size;
    }
    start += size + footer;
  }
  if (end - start >= 128) {
    const tail = await read(file, end - 128, 128, signal);
    if (ascii(tail, 0, 3) === 'TAG') {
      if (info) info.title ||= decode(tail.subarray(3, 33));
      end -= 128;
      if (end - start >= 227 && ascii(await read(file, end - 227, 4, signal), 0, 4) === 'TAG+') end -= 227;
    }
  }
  // APEv2 may precede ID3v1. Its length includes the footer, but not the optional header.
  if (end - start >= 32) {
    const footer = await read(file, end - 32, 32, signal);
    if (ascii(footer, 0, 8) === 'APETAGEX') {
      const size = uint(footer, 12, true);
      if (size < 32 || end - size <= start) throw invalid();
      end -= size;
      if (end - start >= 32 && ascii(await read(file, end - 32, 8, signal), 0, 8) === 'APETAGEX') end -= 32;
    }
  }
  if (!info) {
    // An appended ID3v2.4 tag ends with a ten-byte reverse header.
    if (end - start >= 20) {
      const footer = await read(file, end - 10, 10, signal);
      if (ascii(footer, 0, 3) === '3DI' && footer[3] === 4) {
        const offset = end - 20 - syncSize(footer, 6);
        if (offset > start && ascii(await read(file, offset, 3, signal), 0, 3) === 'ID3') end = offset;
      }
    }
    const frame = await read(file, start, 4, signal);
    if (frame.length < 4 || frame[0] !== 255 || (frame[1] & 0xe0) !== 0xe0 || end <= start + 4) throw invalid();
    return new File([file.slice(start, end)], file.name, { type: 'audio/mpeg' });
  }
}

function infoTitle(bytes) {
  for (let p = 4, count = 0; p + 8 <= bytes.length && count < 256; count++) {
    const size = uint(bytes, p + 4, true);
    if (p + 8 + size > bytes.length) break;
    if (ascii(bytes, p, 4) === 'INAM') return decode(bytes.subarray(p + 8, p + 8 + size));
    p += 8 + size + (size & 1);
  }
}

// Jump over PCM data even if the metadata follows it. Preserve all unrelated
// chunks, including format extensions, cue points and the original padding.
async function wave(file, header, signal, info) {
  if (header.length < 12 || ascii(header, 8, 4) !== 'WAVE') throw invalid();
  const end = 8 + uint(header, 4, true);
  if (end > file.size) throw invalid();
  const pieces = [header];
  let budget = maxTags, total = 12, p = 12;
  for (let count = 0; p < end; count++) {
    if (count >= 256 || p + 8 > end) throw invalid();
    const chunk = await read(file, p, 12, signal);
    const id = ascii(chunk, 0, 4);
    const size = uint(chunk, 4, true);
    const limit = p + 8 + size;
    if (limit > end) throw invalid();
    const next = Math.min(end, limit + (size & 1));
    const list = id === 'LIST' && size >= 4 && ascii(chunk, 8, 4) === 'INFO';
    const tag = id.toUpperCase() === 'ID3 ';
    if (list || tag) {
      if (info && size <= budget) {
        const bytes = await read(file, p + 8, size, signal);
        if (tag) parseId3(bytes, info);
        else info.wavTitle ||= infoTitle(bytes);
        budget -= size;
      }
    } else if (!['bext', 'iXML', 'axml', '_PMX', 'XMP '].includes(id)) {
      pieces.push(file.slice(p, next));
      total += next - p;
    }
    p = next;
  }
  if (!info) {
    if (total <= 12) throw invalid();
    new DataView(header.buffer).setUint32(4, total - 8, true);
    return new File(pieces, file.name, { type: 'audio/wav' });
  }
}

async function processFile(file, signal, info) {
  const header = await read(file, 0, 12, signal);
  if (ascii(header, 0, 4) === 'RIFF') return wave(file, header, signal, info);
  return mp3(file, signal, info);
}

export async function inspectAudio(file, signal) {
  const info = {};
  try { await processFile(file, signal, info); }
  catch { signal?.throwIfAborted(); } // Malformed optional metadata must not erase the filename.
  const cover = await validCover(info, signal);
  signal?.throwIfAborted();
  const fallback = clean(file.name.replace(/\.[^.]+$/, '')) || '未命名音乐';
  return { title: info.title || info.wavTitle || fallback, cover };
}

// Upload only audio, not the user's original tag set (prompts, account info etc.).
export async function prepareAudio(file, signal) {
  return processFile(file, signal);
}
