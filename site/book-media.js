const MiB=1024*1024;
// Keep archive paths internal. No EPUB reference is ever used as a network URL.
function pathInBook(base, href) {
  if (!href || /^[a-z][\w+.-]*:|^\/\//i.test(href.trim())) return '';
  try {
    const path = decodeURIComponent(href.split(/[?#]/)[0]);
    const parts = path.startsWith('/') ? [] : base.split('/').slice(0, -1);
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  } catch { return ''; }
}

function unpack(file, limit, signal) {
  if (!file || file.dir || file._data?.uncompressedSize > limit) {
    throw Error('EPUB 中有缺失或过大的文件。');
  }
  return new Promise((resolve, reject) => {
    let total = 0;
    const parts = [];
    const stream = file.internalStream('uint8array');
    stream.on('data', part => {
      total += part.length;
      if (total > limit || signal.aborted) {
        stream.pause();
        reject(Error('已停止解压。'));
      } else parts.push(part);
    }).on('error', reject).on('end', () => resolve(new Blob(parts))).resume();
  });
}

async function readPicture(file, signal) {
  const blob = await unpack(file, 12 * MiB, signal);
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const sig = String.fromCharCode(...head);
  let type;
  if (head[0] === 255 && head[1] === 216 && head[2] === 255) type = 'jpeg';
  else if (sig.startsWith('\x89PNG\r\n\x1a\n')) type = 'png';
  else if (/^GIF8[79]a/.test(sig)) type = 'gif';
  else if (sig.startsWith('RIFF') && sig.endsWith('WEBP')) type = 'webp';
  else if (/ftypavif/.test(sig)) type = 'avif';
  else throw Error('不支持的插图格式。');
  return blob.slice(0, blob.size, 'image/' + type);
}

async function paintPDF(pdf, index, metrics, signal) {
  const page = await pdf.getPage(index + 1);
  signal.throwIfAborted();
  const base = page.getViewport({ scale: 1 });
  const density = Math.min(2.5, Math.max(1.65, window.devicePixelRatio || 1));
  const scale = Math.min(density * metrics.pageWidth / base.width, density * metrics.pageHeight / base.height,
    Math.sqrt(3_000_000 / (base.width * base.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const task = page.render({ canvas, viewport });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    // StPageFlip clones pages in portrait mode, so a canvas would turn blank.
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .95));
  } finally {
    signal.removeEventListener('abort', cancel);
    page.cleanup();
    canvas.width = canvas.height = 0;
  }
}

export { pathInBook, unpack, readPicture, paintPDF };
