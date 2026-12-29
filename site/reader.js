import {pathInBook,unpack,readPicture,paintPDF} from './book-media.js';
import './reader.css';
import { PageFlip } from 'page-flip';
import { createElement, ArrowLeft, ChevronLeft, ChevronRight, List } from 'lucide';

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const element = (tag, cls, text) => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));
const MiB = 1024 * 1024;

// page-flip 2.0.7's default render loop survives destroy(). Scope its clock
// to this instance, avoiding DOM writes while the book is sitting still.
class BookFlip extends PageFlip {
  get render() { return this.engine; }
  set render(engine) {
    this.engine = engine;
    engine.start = () => {
      engine.update();
      const tick = now => {
        if (this.dirty || engine.animation || this.getState() !== 'read') {
          this.dirty = false;
          engine.render(now);
        } else engine.timer = now;
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    };
  }
  updatePageIndex(index) {
    this.dirty = true;
    super.updatePageIndex(index);
  }
  destroy() {
    cancelAnimationFrame(this.frame);
    super.destroy();
  }
}

// Only plain text and internal raster image references leave parse5's AST.
function extractChapter(doc, file, zip) {
  const output = [];
  let buffer = '';
  const flush = heading => {
    const text = buffer.replace(/\s+/g, ' ').trim();
    if (text) output.push({ text, heading });
    buffer = '';
  };
  function walk(node, heading = false, depth = 0) {
    if (depth > 160) return;
    const tag = node.tagName;
    if (node.nodeName === '#text') { buffer += node.value; return; }
    if (/^(head|script|style|template|noscript|object|embed|iframe|form|audio|video|canvas|rt|rp)$/.test(tag)) return;
    const block = /^(p|li|div|hr|br|pre|tr|h[1-6]|blockquote|figure|figcaption|section|article)$/.test(tag);
    if (block) flush(heading);
    if (tag === 'img' || tag === 'image') {
      flush(heading);
      const attr = name => node.attrs.find(a => a.name === name)?.value;
      const image = pathInBook(file, attr('src') || attr('href'));
      const alt = attr('alt');
      if (image && zip.file(image)) output.push({ image, alt });
      else if (alt) output.push({ text: alt });
      return;
    }
    const isHeading = heading || /^h[1-6]$/.test(tag);
    for (const child of node.childNodes || []) walk(child, isHeading, depth + 1);
    if (block) flush(isHeading);
    if (tag === 'td' || tag === 'th') buffer += ' ';
  }
  walk(doc);
  flush(false);
  return output;
}

async function readEPUB(bytes, signal) {
  const [{ default: JSZip }, { parse }] = await Promise.all([import('jszip'), import('parse5')]);
  const zip = await JSZip.loadAsync(bytes);
  let remaining = 24 * MiB;
  const read = async (name, max = 6 * MiB) => {
    signal.throwIfAborted();
    const data = await unpack(zip.file(name), Math.min(max, remaining), signal);
    remaining -= data.size;
    return data.text();
  };
  const xml = async name => {
    const raw = await read(name, MiB);
    if (/<!ENTITY/i.test(raw)) throw Error('不支持自定义 XML 实体。');
    const doc = new DOMParser().parseFromString(raw, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('书籍目录无效。');
    return tag => [...doc.getElementsByTagNameNS('*', tag)];
  };
  const container = await xml('META-INF/container.xml');
  const opf = pathInBook('', container('rootfile')[0]?.getAttribute('full-path'));
  const metadata = await xml(opf);
  const manifest = new Map(metadata('item').map(item => [
    item.getAttribute('id'), pathInBook(opf, item.getAttribute('href'))
  ]));
  const chapters = [];
  const spine = metadata('itemref');
  if (spine.length > 5000) throw Error('EPUB 目录过大。');
  for (const ref of spine) {
    const path = manifest.get(ref.getAttribute('idref'));
    if (!path || !zip.file(path)) continue;
    const blocks = extractChapter(parse(await read(path)), path, zip);
    if (blocks.length) chapters.push(blocks);
  }
  return { chapters, zip };
}

function readText(pages) {
  return pages.map(page => {
    const lines = String(page).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return lines.map((text, i) => ({ text, heading: i === 0 && lines.length > 1 && text.length <= 30 }));
  }).filter(lines => lines.length);
}

function paragraph({ text, heading, continuation, gap }) {
  const node = element('p', heading ? 'cr-heading' : '', text);
  if (continuation) node.classList.add('cr-mid');
  if (gap) node.classList.add('cr-gap');
  return node;
}

// Measure using the actual reading font. A DOM Range locates the last complete
// line when a paragraph straddles two sheets without breaking a surrogate pair.
function lineBreak(node, start, lines, lineHeight) {
  const range = document.createRange();
  const topAt = offset => {
    range.setStart(node.firstChild, offset);
    range.setEnd(node.firstChild, offset + 1);
    return range.getBoundingClientRect().top;
  };
  const bottom = topAt(start) + (lines - .5) * lineHeight;
  let low = start, high = node.firstChild.length;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (topAt(mid) < bottom) low = mid;
    else high = mid;
  }
  if (/[\uDC00-\uDFFF]/.test(node.firstChild.data.charAt(high))) high++;
  return high;
}

async function paginate(chapters, probe, metrics, signal) {
  const { height, line, titleLine, gap } = metrics;
  const pages = [], toc = [];
  let anchor = 0, started = performance.now();
  for (const blocks of chapters) {
    const name = blocks.find(b => b.heading)?.text || blocks.find(b => b.text)?.text || '插图';
    toc.push({ label: name.slice(0, 42), page: pages.length });
    let page, used;
    for (let i = 0; i < blocks.length; i += 300) {
      const batch = blocks.slice(i, i + 300);
      const nodes = batch.map(b => b.image ? element('div', '') : paragraph(b));
      probe.replaceChildren(...nodes);
      for (const [j, block] of batch.entries()) {
        if (block.image) {
          pages.push({ ...block, anchor: anchor++ });
          page = null;
          continue;
        }
        const node = nodes[j];
        const lh = block.heading ? titleLine : line;
        let left = Math.max(1, Math.round(node.offsetHeight / lh));
        let offset = 0;
        while (offset < block.text.length) {
          if (performance.now() - started > 30) {
            await yieldToBrowser();
            signal.throwIfAborted();
            started = performance.now();
          }
          if (!page || used + gap + lh > height || (block.heading && used + gap + left * lh + line > height)) {
            page = { parts: [], anchor };
            pages.push(page);
            used = 0;
          }
          const spacing = used > 0 ? gap : 0;
          const count = Math.max(1, Math.floor((height - used - spacing) / lh));
          const end = left <= count ? block.text.length : lineBreak(node, offset, count, lh);
          page.parts.push({
            heading: block.heading, text: block.text.slice(offset, end), continuation: offset > 0, gap: spacing
          });
          used += spacing + Math.min(left, count) * lh;
          anchor += end - offset;
          offset = end;
          left -= count;
          if (offset < block.text.length) page = null;
        }
      }
    }
  }
  return { pages, toc };
}

function createRoom(title, author) {
  const room = element('dialog', 'cr-reader');
  room.setAttribute('aria-label', '阅读《' + title + '》');
  room.innerHTML = `
    <div class="cr-bar">
      <button type="button" class="cr-back" aria-label="返回书架"><span>返回书架</span></button>
      <div class="cr-info"><strong></strong><span></span></div>
      <div class="cr-sizes" hidden>
        <button type="button" class="cr-smaller" aria-label="缩小字号" title="缩小字号">A−</button>
        <button type="button" class="cr-larger" aria-label="放大字号" title="放大字号">A+</button>
      </div>
      <button type="button" class="cr-menu" aria-label="目录" aria-expanded="false" aria-controls="cr-toc" hidden><span>目录</span></button>
    </div>
    <div class="cr-stage" tabindex="-1">
      <div class="cr-status" role="status">正在打开书籍…</div>
      <div class="cr-deck" hidden></div>
    </div>
    <div class="cr-dock">
      <button type="button" class="cr-prev" aria-label="上一页" title="上一页（←）" disabled></button>
      <input class="cr-range" type="range" aria-label="阅读进度" min="1" max="1" value="1" disabled>
      <div class="cr-position">
        <input class="cr-go" type="text" inputmode="numeric" pattern="[0-9]*" aria-label="跳到页码" title="输入页码后按回车" maxlength="7" disabled>
        <span>/</span><span class="cr-total">—</span>
      </div>
      <button type="button" class="cr-next" aria-label="下一页" title="下一页（→）" disabled></button>
    </div>
    <div id="cr-toc" class="cr-toc" aria-label="章节目录" hidden></div>`;
  const find = name => room.querySelector('.cr-' + name);
  find('info strong').textContent = title;
  find('info span').textContent = author || '';
  for (const [key, icon] of [['back', ArrowLeft], ['prev', ChevronLeft], ['next', ChevronRight], ['menu', List]]) {
    find(key).prepend(createElement(icon, { 'aria-hidden': 'true' }));
  }
  return { room, find };
}

function sizeBook(stage, fontSize, double, isPdf) {
  const maxW = stage.clientWidth, maxH = stage.clientHeight;
  const pageWidth = Math.floor(Math.min(maxW / (double ? 2 : 1), Math.max(Math.min(maxW, 290), maxH * (isPdf ? .72 : .79)), 680));
  const pageHeight = Math.floor(Math.min(maxH, pageWidth * (double ? 1.52 : 1.83)));
  const x = Math.round(pageWidth * (double ? .10 : .077));
  const y = Math.round(clamp(pageHeight * .09, 21, 68));
  const line = Math.round(fontSize * 1.85);
  const titleLine = Math.round(fontSize * 2.18);
  const gap = Math.round(fontSize * .55);
  const width = pageWidth - x * 2, height = pageHeight - y * 2;
  const values = { x, y, width, font: fontSize, line, 'title-line': titleLine, gap };
  for (const [name, value] of Object.entries(values)) stage.style.setProperty('--pg-' + name, value + 'px');
  return { pageWidth, pageHeight, height, line, titleLine, gap };
}

let closeActive;
export async function openReader({ id, title, author, format, bytes, pages: sourcePages }) {
  closeActive?.();
  const { room, find } = createRoom(title, author);
  const stage = find('stage'), deck = find('deck'), status = find('status');
  const range = find('range'), go = find('go'), menu = find('menu'), toc = find('toc');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const key = 'crous:reader:' + (id || title);
  const oldOverflow = document.documentElement.style.overflow;
  const previousFocus = document.activeElement;
  const loaded = new Map();
  let flip, chapters, zip, pdfTask, pdf, metrics, entries;
  let layoutAbort, observer, resizeTimer, rebaseTimer;
  let cursor = 0, anchor = 0, total = 0, spread = 1, base = 0, sheets = [];
  let font = window.innerWidth < 660 ? 17 : 18;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Number.isInteger(saved?.anchor)) anchor = Math.max(0, saved.anchor);
    if (Number.isInteger(saved?.font)) font = clamp(saved.font, 14, 26);
  } catch { /* Storage is optional. */ }

  function unload(index) {
    const item = loaded.get(index);
    item.abort.abort();
    if (item.url) URL.revokeObjectURL(item.url);
    item.node.replaceChildren();
    loaded.delete(index);
  }

  function resetBook() {
    clearTimeout(rebaseTimer);
    flip?.destroy();
    flip = null;
    for (const index of loaded.keys()) unload(index);
    deck.replaceChildren();
    sheets = [];
  }

  function close() {
    if (signal.aborted) return;
    lifetime.abort();
    layoutAbort?.abort();
    observer?.disconnect();
    clearTimeout(resizeTimer);
    resetBook();
    pdfTask?.destroy().catch(() => {});
    room.close();
    room.remove();
    document.documentElement.style.overflow = oldOverflow;
    previousFocus?.focus?.({ preventScroll: true });
    closeActive = null;
  }

  function showToc(show) {
    toc.hidden = !show;
    menu.setAttribute('aria-expanded', String(show));
    if (show) toc.querySelector('button')?.focus();
    else menu.focus({ preventScroll: true });
  }

  function updateToc(list) {
    menu.hidden = list.length < 2;
    toc.replaceChildren();
    for (const { page, label } of list) {
      const button = element('button', '');
      button.type = 'button';
      button.append(element('span', '', label), element('span', '', page + 1));
      button.onclick = () => { showToc(false); jump(page); };
      toc.append(button);
    }
  }

  async function fill(index) {
    const node = sheets[index - base];
    const item = { node, abort: new AbortController() };
    loaded.set(index, item);
    const entry = entries?.[index];
    if (index >= total) {
      node.append(element('div', 'cr-plate cr-end', '全书完'));
    } else if (entry?.parts) {
      const running = element('div', 'cr-running');
      running.append(element('span', '', title));
      const flow = element('div', 'cr-flow');
      flow.append(...entry.parts.map(paragraph));
      node.append(running, flow, element('div', 'cr-folio', index + 1));
    } else {
      const plate = element('div', 'cr-plate', '正在载入…');
      node.append(plate);
      const cancel = item.abort.signal;
      try {
        const blob = pdf ? await paintPDF(pdf, index, metrics, cancel)
          : await readPicture(zip.file(entry.image), cancel);
        if (cancel.aborted) return;
        const img = new Image();
        img.alt = entry?.alt || (pdf ? '第 ' + (index + 1) + ' 页' : '书中插图');
        img.draggable = false;
        img.src = item.url = URL.createObjectURL(blob);
        await img.decode();
        if (!cancel.aborted) plate.replaceChildren(img);
      } catch {
        if (!cancel.aborted) plate.textContent = entry?.alt || '这一页暂时无法显示';
      }
    }
  }

  function progress(page) {
    go.value = String(page + 1);
    range.value = String(page + 1);
    range.style.setProperty('--read', (total <= 1 ? 100 : page * 100 / (total - 1)) + '%');
  }

  function present(index) {
    cursor = index;
    anchor = entries?.[index]?.anchor ?? index;
    try { localStorage.setItem(key, JSON.stringify({ anchor, font })); } catch { /* Optional. */ }
    find('prev').disabled = cursor === 0;
    find('next').disabled = cursor + spread >= total;
    progress(cursor);
    const nearby = [cursor, cursor + 1, cursor - 1, cursor + 2, cursor - 2, cursor + 3];
    for (const i of loaded.keys()) if (!nearby.includes(i)) unload(i);
    for (const i of nearby) {
      if (!sheets[i - base]) continue;
      sheets[i - base].setAttribute('aria-hidden', String(i < cursor || i >= cursor + spread));
      if (!loaded.has(i)) fill(i);
    }
  }

  function mount(index) {
    resetBook();
    const book = element('div', 'cr-book');
    deck.append(book);
    const count = Math.ceil(total / spread) * spread;
    // PageFlip writes styles to every sheet per frame. Restrict it to a
    // sliding window even for PDFs with thousands of pages.
    const useFlip = !reduced.matches && count > spread;
    base = useFlip ? Math.max(0, Math.min(count - 40, index - 18)) : index;
    const size = useFlip ? Math.min(40, count - base) : spread;
    sheets = Array.from({ length: size }, (_, i) => {
      const sheet = element('div', 'cr-sheet');
      if (i + base < total) sheet.setAttribute('aria-label', '第 ' + (i + base + 1) + ' 页');
      return sheet;
    });
    present(index);
    if (!useFlip) {
      if (spread === 2) sheets[0].classList.add('--left');
      book.append(...sheets);
      book.onclick = e => advance(e.clientX < window.innerWidth / 2 ? -1 : 1);
      return;
    }
    flip = new BookFlip(book, {
      width: metrics.pageWidth, height: metrics.pageHeight,
      size: 'fixed', autoSize: false, usePortrait: true,
      startPage: index - base, flippingTime: 760,
      showCover: false, showPageCorners: true, maxShadowOpacity: .36, swipeDistance: 28
    });
    flip.loadFromHTML(sheets);
    flip.on('flip', event => {
      if (signal.aborted || event.object !== flip) return;
      present(base + event.data);
      if ((base > 0 && event.data < 5) || (base + size < count && event.data >= size - 5)) {
        clearTimeout(rebaseTimer);
        rebaseTimer = setTimeout(() => { if (flip === event.object) mount(cursor); }, 0);
      }
    });
  }

  function jump(page) {
    if (!sheets.length) return;
    const index = Math.floor(clamp(page, 0, total - 1) / spread) * spread;
    if (flip && index >= base && index < base + sheets.length && flip.getState() === 'read') {
      flip.turnToPage(index - base);
    } else mount(index);
  }

  function advance(direction) {
    if (!sheets.length || (direction > 0 ? cursor + spread >= total : cursor <= 0)) return;
    if (!flip) jump(cursor + spread * direction);
    else if (direction > 0) flip.flipNext('bottom');
    else flip.flipPrev('bottom');
  }

  function fail(error) {
    if (signal.aborted) return;
    resetBook();
    deck.hidden = true;
    status.hidden = false;
    status.textContent = error?.name === 'PasswordException'
      ? '这份 PDF 需要密码，请先解除密码保护。'
      : '无法打开这本书，请检查文件是否完整、格式是否正确，或是否启用了加密。';
  }

  async function layout() {
    layoutAbort?.abort();
    layoutAbort = new AbortController();
    const measuring = layoutAbort.signal;
    if (stage.clientWidth < 100 || stage.clientHeight < 100) return;
    resetBook();
    deck.hidden = true;
    status.hidden = false;
    status.textContent = '正在排版…';
    spread = stage.clientWidth >= 730 && stage.clientHeight >= 410 && pdf?.numPages !== 1 ? 2 : 1;
    metrics = sizeBook(stage, font, spread === 2, !!pdf);
    const probe = element('div', 'cr-flow cr-probe');
    stage.append(probe);
    try {
      if (pdf) total = pdf.numPages;
      else {
        const paged = await paginate(chapters, probe, metrics, measuring);
        if (measuring.aborted) return;
        entries = paged.pages;
        total = entries.length;
        updateToc(paged.toc);
      }
      if (!total) throw Error('没有可阅读的页面。');
      const position = pdf ? anchor : entries.findLastIndex(e => e.anchor <= anchor);
      const start = Math.floor(clamp(position, 0, total - 1) / spread) * spread;
      find('sizes').hidden = !!pdf;
      find('smaller').disabled = font <= 14;
      find('larger').disabled = font >= 26;
      find('total').textContent = total;
      go.disabled = range.disabled = total < 2;
      range.max = String(total);
      deck.classList.toggle('cr-spread', spread === 2);
      deck.style.width = metrics.pageWidth * spread + 'px';
      deck.style.height = metrics.pageHeight + 'px';
      status.hidden = true;
      deck.hidden = false;
      mount(start);
    } catch (error) {
      if (!measuring.aborted) fail(error);
    } finally { probe.remove(); }
  }

  closeActive = close;
  document.body.append(room);
  document.documentElement.style.overflow = 'hidden';
  room.showModal();
  stage.focus({ preventScroll: true });
  find('back').onclick = close;
  room.oncancel = event => {
    event.preventDefault();
    if (!toc.hidden) showToc(false);
    else close();
  };
  room.onclose = close;
  menu.onclick = () => showToc(toc.hidden);
  room.addEventListener('click', event => {
    if (!toc.hidden && !menu.contains(event.target) && !toc.contains(event.target)) showToc(false);
  });
  find('smaller').onclick = () => { font = Math.max(14, font - 2); layout(); };
  find('larger').onclick = () => { font = Math.min(26, font + 2); layout(); };
  find('prev').onclick = () => advance(-1);
  find('next').onclick = () => advance(1);
  range.oninput = () => progress(Number(range.value) - 1);
  range.onchange = () => jump(Number(range.value) - 1);
  go.onfocus = () => go.select();
  go.onchange = () => /^\d+$/.test(go.value) ? jump(Number(go.value) - 1) : progress(cursor);
  document.addEventListener('keydown', event => {
    if (event.target === go && event.key === 'Enter') {
      event.preventDefault();
      stage.focus({ preventScroll: true });
      return;
    }
    if (event.target.tagName === 'INPUT' || event.ctrlKey || event.metaKey || event.altKey || !toc.hidden) return;
    switch (event.key) {
      case 'ArrowRight': case 'PageDown': advance(1); break;
      case 'ArrowLeft': case 'PageUp': advance(-1); break;
      case 'Home': jump(0); break;
      case 'End': jump(total - 1); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }, { signal, capture: true });

  try {
    if (format === 'pdf') {
      const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
      signal.throwIfAborted();
      pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
      pdfTask = pdfjs.getDocument({
        data: bytes, cMapUrl: '/vendor/cmaps/', cMapPacked: true,
        standardFontDataUrl: '/vendor/standard_fonts/', isEvalSupported: false,
        maxImageSize: 32_000_000, useWasm: false
      });
      pdf = await pdfTask.promise;
    } else if (format === 'epub') {
      ({ chapters, zip } = await readEPUB(bytes, signal));
    } else if (format === 'text') chapters = readText(sourcePages);
    else throw Error('不支持这一格式。');
    signal.throwIfAborted();
    const signature = () => [stage.clientWidth, stage.clientHeight].join('x');
    let size = signature();
    observer = new ResizeObserver(() => {
      if (size === signature()) return;
      size = signature();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(layout, 150);
    });
    observer.observe(stage);
    reduced.addEventListener('change', layout, { signal });
    await layout();
  } catch (error) { fail(error); }
}
