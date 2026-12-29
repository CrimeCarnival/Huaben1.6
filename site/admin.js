import {
  createElement, ArrowLeft, ArrowUpRight, ArrowRight, BookOpen, CloudUpload,
  Download, Eraser, Eye, EyeOff, FileText, FileUp, ImagePlus, ImageUp, LibraryBig,
  KeyRound, Link2, LogOut, Music2, Pencil, Plus, Search, Settings2, Trash2, X
} from 'lucide';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { bedFileName, fetchBedBook, inspectBook, isBedLink } from './extract-cover.js';
import { musicManager } from './music-manager.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icon = shape => createElement(shape, { 'aria-hidden': 'true', 'stroke-width': 1.7 });
const icons = { ArrowLeft, ArrowUpRight, BookOpen, CloudUpload, Download, Eraser, Eye, FileText,
  FileUp, ImagePlus, ImageUp, KeyRound, LibraryBig, Link2, LogOut, Music2, Plus, Search, Settings2, X };
$$('[data-icon]').forEach(node => node.replaceWith(icon(icons[node.dataset.icon])));
const edit = $('#edit-form'), fields = edit.elements;
const settings = $('#preferences'), login = $('#login');
const changePassword = $('#change-password'), passwordError = $('#password-error');
const projectInputs = $$('#preferences [data-project-link]');
const MiB = 1024 * 1024;
const localAsset = /^\/api\/files\/[a-f0-9-]{36}\.(?:png|jpe?g|webp|avif|gif|epub|pdf)$/;
let data, section = 'books', filter = 'all', editing, source, localBook;
let busy = false, dirty = false, uploadController, noticeTimer;
let inspectTimer;
const manual = new Set();
const music = musicManager({ api, transfer, markDirty, notify, icon, element, saved(result) {
  Object.assign(data, { music: result.music, musicRevision: result.musicRevision });
  counts();
} });

function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function notify(message, error = false) {
  clearTimeout(noticeTimer);
  const note = $('#notice');
  note.classList.toggle('warning', error);
  note.textContent = message;
  note.hidden = false;
  noticeTimer = setTimeout(() => { note.hidden = true; }, error ? 5800 : 2700);
}

async function api(path, method = 'GET', body, signal) {
  const binary = body instanceof Blob;
  const response = await fetch('/api/' + path, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
    body: binary ? body : JSON.stringify(body)
  });
  let result;
  try { result = await response.json(); }
  catch { throw Error('未连接到内容服务，请检查后端部署。'); }
  if (response.status === 401 && !$('#studio').hidden) lock('登录已过期，请重新登录后再保存。');
  if (!response.ok) throw Object.assign(Error(result.error || '操作失败，请稍后重试。'), { status: response.status });
  return result;
}

function showPassword(button, visible) {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  input.type = visible ? 'text' : 'password';
  button.replaceChildren(icon(visible ? EyeOff : Eye));
  const label = input.id === 'password' ? '密码' : input.labels[0].textContent;
  button.setAttribute('aria-label', (visible ? '隐藏' : '显示') + label);
}
for (const button of $$('.secret button')) {
  button.onclick = () => showPassword(button, button.previousElementSibling.type === 'password');
}
function clearChangePassword() {
  changePassword.reset();
  for (const button of $$('#change-password .secret button')) showPassword(button, false);
  passwordError.hidden = true;
}
window.addEventListener('pagehide', clearChangePassword);

function lock(reason) {
  music.pause();
  clearChangePassword();
  $('#studio').hidden = true;
  $('#gate').hidden = false;
  $('#password').value = '';
  showPassword($('#reveal'), false);
  $('#password-success').hidden = true;
  $('#login-error').hidden = !reason;
  $('#login-error').textContent = reason || '';
  login.querySelector('[type="submit"]').disabled = false;
  login.querySelector('[type="submit"]').replaceChildren('进入后台', icon(ArrowRight));
}

async function unlock() {
  data = await api('admin');
  $('#password').value = '';
  $('#gate').hidden = true;
  $('#studio').hidden = false;
  if (!dirty && location.hash === '#music') {
    openSection('music');
  } else if (!dirty && location.hash === '#change-password') {
    openSection('settings');
    jumpToPassword();
    history.replaceState(null, '', location.pathname + location.search);
  } else if (!dirty) openSection(section);
  else notify('登录成功，请确认内容后再次保存。');
}

login.onsubmit = async event => {
  event.preventDefault();
  login.querySelector('[type="submit"]').disabled = true;
  try {
    await api('login', 'POST', { password: $('#password').value });
    await unlock();
  } catch (error) {
    lock(error.message);
    $('#password').focus();
  } finally {
    login.querySelector('[type="submit"]').disabled = false;
  }
};

function markDirty(value = true) {
  dirty = value;
  $('#dirty-state').textContent = dirty ? '有未保存的修改' : '';
}
function canLeave() {
  if (busy || uploadController || music.busy()) {
    notify('请等待当前任务完成，或取消上传。');
    return false;
  }
  return !dirty || confirm('有未保存的修改，确定放弃吗？');
}
window.addEventListener('beforeunload', event => {
  if (dirty || uploadController || music.busy()) {
    event.preventDefault();
    event.returnValue = '';
  }
});

async function run(task) {
  if (busy || uploadController) return;
  busy = true;
  $('#studio').inert = true;
  document.body.classList.add('busy');
  try { await task(); }
  catch (error) { notify(error.message, true); }
  finally {
    busy = false;
    document.body.classList.remove('busy');
    $('#studio').inert = false;
  }
}

$('#logout').onclick = () => {
  if (!canLeave()) return;
  run(async () => {
    await api('logout', 'POST', {});
    markDirty(false);
    location.replace('/admin/');
  });
};

function counts() {
  for (const kind of ['books', 'posts']) $('#' + kind + '-count').textContent = data[kind].length;
  $('#music-count').textContent = data.music?.length ?? 0;
}
function openSection(name) {
  if (section === 'music') music.close();
  if (name === 'music' || location.hash === '#music') {
    history.replaceState(null, '', location.pathname + location.search + (name === 'music' ? '#music' : ''));
  }
  clearChangePassword();
  markDirty(false);
  section = name;
  editing = null;
  localBook = null;
  const prefs = section === 'settings', books = section === 'books';
  counts();
  $$('[data-nav]').forEach(button => {
    if (button.dataset.nav === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  $('#settings').hidden = !prefs;
  $('#collection').hidden = prefs || name === 'music';
  $('#music').hidden = name !== 'music';
  $('#editor').hidden = true;
  if (name === 'music') {
    music.open(data);
  } else if (prefs) {
    populateSettings();
  } else {
    $('#section-name').textContent = books ? 'LIBRARY' : 'JOURNAL';
    $('#title').textContent = books ? '书架管理' : '图文资料';
    $('#add span').textContent = books ? '添加书籍' : '新建图文';
    $('#search').placeholder = books ? '搜索书名或作者' : '搜索标题或分类';
    $('#search').value = '';
    filter = 'all';
    renderList();
  }
  window.scrollTo(0, 0);
}
$$('[data-nav]').forEach(button => { button.onclick = () => { if (canLeave()) openSection(button.dataset.nav); }; });
window.addEventListener('hashchange', () => {
  if ($('#studio').hidden) return;
  const destination = location.hash === '#music' ? 'music' : location.hash === '#change-password' ? 'settings' : 'books';
  if (destination === section && destination !== 'settings') return;
  if (!canLeave()) {
    history.replaceState(null, '', location.pathname + location.search + (section === 'music' ? '#music' : ''));
    return;
  }
  openSection(destination);
  if (destination === 'settings') jumpToPassword();
});
$('#back').onclick = () => {
  if (!canLeave()) return;
  markDirty(false);
  $('#editor').hidden = true;
  $('#collection').hidden = false;
  window.scrollTo(0, 0);
};

function action(label, onClick, cls = '', glyph) {
  const button = element('button', cls, glyph ? '' : label);
  if (glyph) {
    button.append(icon(glyph));
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  button.onclick = onClick;
  return button;
}
function linkAllowed(url) {
  if (localAsset.test(url)) return true;
  try {
    const value = new URL(url);
    return value.protocol === 'https:' && !value.username && !value.password;
  } catch { return false; }
}
function renderList() {
  const books = section === 'books', all = data[section];
  const query = $('#search').value.trim().toLocaleLowerCase();
  $$('[data-filter]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.filter === filter));
  const matches = all.filter(item => {
    const status = filter === 'all' || (filter === 'live') === item.published;
    return status && [item.title, item.author, item.category].join(' ').toLocaleLowerCase().includes(query);
  });
  const empty = $('.blank');
  empty.hidden = !!matches.length;
  if (!matches.length) {
    $('.medallion').replaceChildren(icon(books ? BookOpen : FileText));
    $('.blank h2').textContent = all.length ? '没有找到匹配的内容' : (books ? '书架还空着' : '还没有图文');
    $('.blank p').textContent = all.length ? '试试其他关键词或发布状态。' :
      (books ? '上传 EPUB、PDF，或添加一个阅读链接。' : '把照片和文字整理成一篇随手记。');
    $('.blank button').textContent = all.length ? '重置筛选' : (books ? '添加第一本书' : '写第一篇图文');
    $('.blank button').onclick = () => all.length ? openSection(section) : startEdit();
  }
  $('#records').replaceChildren(...matches.map(item => {
    const row = element('li', 'record');
    const thumb = element('div', books ? 'thumb book' : 'thumb');
    thumb.append(icon(books ? BookOpen : FileText));
    if (linkAllowed(item.cover)) {
      const img = element('img');
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => img.remove();
      img.src = item.cover;
      thumb.append(img);
    }
    const name = element('div', 'name');
    const format = item.format === 'link' ? '链接' : item.format?.toUpperCase();
    const subtitle = books ? [format, item.author].filter(Boolean).join(' · ') : (item.category || '未分类');
    name.append(action(item.title, () => startEdit(item), 'record-title'), element('span', '', subtitle));
    const date = element('time', '', new Date(item.updatedAt).toLocaleDateString('zh-CN'));
    date.dateTime = item.updatedAt;
    const status = action(item.published ? '下架' : '发布', () => changeState(item), 'toggle');
    const state = element('span', 'status' + (item.published ? ' live' : ''), item.published ? '已发布' : '草稿');
    const buttons = element('div', 'record-actions');
    buttons.append(status, action('编辑' + item.title, () => startEdit(item), 'icon', Pencil),
      action('删除' + item.title, () => remove(item), 'icon danger', Trash2));
    row.append(thumb, name, date, state, buttons);
    return row;
  }));
}
$$('[data-filter]').forEach(btn => { btn.onclick = () => { filter = btn.dataset.filter; renderList(); }; });
$('#search').oninput = renderList;
function changeState(item) {
  const verb = item.published ? '下架' : '发布';
  if (!confirm('确定' + verb + '「' + item.title + '」吗？')) return;
  run(async () => {
    const response = await api(section + '/' + item.id, 'PUT', { published: !item.published });
    Object.assign(item, response.item);
    renderList();
    notify('已' + verb);
  });
}
function remove(item) {
  if (!confirm('永久删除「' + item.title + '」？此操作无法撤销。')) return;
  run(async () => {
    await api(section + '/' + item.id, 'DELETE');
    data[section] = data[section].filter(entry => entry.id !== item.id);
    counts();
    renderList();
    notify('记录已删除');
  });
}

function selectSource(value) {
  clearTimeout(inspectTimer);
  source = value;
  $$('[data-source]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.source === source));
  $('#book-drop').hidden = source !== 'file';
  $('#book-link').hidden = source !== 'link';
  $('#inspect-link').hidden = !isBedLink(fields.url.value);
  bookStatus(source === 'file' ? localBook?.status : '', source === 'file' && localBook?.warning);
}
function bookStatus(message, warning = false) {
  $('#book-status').textContent = message || '';
  $('#book-status').classList.toggle('warning', !!warning);
}
function useImgBed() {
  return data.imgbed && (section !== 'books' || $('#use-imgbed').checked);
}
function storageHint() {
  $('#book-storage').hidden = !data.imgbed;
  $('#storage-hint').textContent = useImgBed()
    ? '选择文件后立即上传。草稿与下架书籍仍可通过图床直链访问。'
    : '新上传的文件保存在本站，发布后访客才能访问。已有链接不受影响。';
  $('#image-hint').textContent = useImgBed()
    ? '图片最多 4 MiB。选中后立即上传至外部图床，草稿图片也可凭直链访问。'
    : '图片最多 4 MiB。保存在本站，支持 JPG、PNG、WEBP、GIF 和 AVIF。';
}
$('#use-imgbed').onchange = storageHint;
function startEdit(item = null) {
  const books = section === 'books';
  editing = item;
  edit.reset();
  $('#editor').className = books ? 'books' : 'posts';
  $('#collection').hidden = true;
  $('#editor').hidden = false;
  $('#edit-title').textContent = (item ? '编辑' : books ? '添加' : '新建') + (books ? '书籍' : '图文');
  $('#title-label').textContent = books ? '书名' : '标题';
  $('#back span').textContent = books ? '返回书架' : '返回图文';
  $('#edit-state').textContent = item ? (item.published ? '已发布' : '草稿') : '新建';
  $('#edit-state').classList.toggle('live', !!item?.published);
  $('#draft').textContent = item?.published ? '转为草稿' : '保存草稿';
  $('#publish').textContent = item?.published ? '更新发布' : '发布';
  manual.clear();
  for (const name of ['title', 'author', 'description', 'cover', 'category', 'content']) {
    fields[name].value = item?.[name] ?? '';
    if (fields[name].value) manual.add(name);
  }
  localBook = item?.url && localAsset.test(item.url) ? { url: item.url, format: item.format } : null;
  $('#file-text').textContent = localBook ? '已上传 ' + localBook.format.toUpperCase() + '，点击替换' : '点击或拖入书籍';
  if (books && item && !localBook) {
    fields.url.value = item.url;
    fields.format.value = item.format;
  }
  if (localBook) $('#use-imgbed').checked = false;
  storageHint();
  selectSource(item && !localBook ? 'link' : 'file');
  markDirty(false);
  preview();
  window.scrollTo(0, 0);
  fields.title.focus({ preventScroll: true });
}
$('#add').onclick = () => startEdit();
$$('[data-source]').forEach(btn => { btn.onclick = () => {
  if (uploadController) return;
  selectSource(btn.dataset.source);
  markDirty();
}; });

function renderMarkdown(value) {
  const content = DOMPurify.sanitize(marked.parse(value, { breaks: true }), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'em', 'del', 'ol', 'ul', 'li',
      'blockquote', 'pre', 'code', 'img', 'a', 'table', 'thead', 'tr', 'th', 'tbody', 'td'],
    ALLOWED_ATTR: ['src', 'href', 'alt', 'title'],
    ALLOW_DATA_ATTR: false
  });
  for (const image of content.querySelectorAll('img')) {
    if (!linkAllowed(image.getAttribute('src'))) image.remove();
    else image.loading = 'lazy';
  }
  for (const anchor of content.querySelectorAll('a')) {
    if (!linkAllowed(anchor.getAttribute('href'))) anchor.removeAttribute('href');
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  return content;
}
let previewTimer;
function preview() {
  clearTimeout(previewTimer);
  const books = section === 'books', url = fields.cover.value.trim();
  const image = $('#preview-image');
  image.hidden = !linkAllowed(url);
  if (image.hidden) image.removeAttribute('src');
  else if (image.getAttribute('src') !== url) {
    image.onerror = () => { image.hidden = true; };
    image.src = url;
  } else if (image.complete && !image.naturalWidth) image.hidden = true;
  $('#preview-title').textContent = fields.title.value.trim() || (books ? '未填写书名' : '未填写标题');
  $('#preview-meta').textContent = books ? fields.author.value : fields.category.value;
  if (books) $('#preview-body').textContent = fields.description.value;
  else $('#preview-body').replaceChildren(renderMarkdown(fields.content.value));
}
edit.oninput = event => {
  if (event.target.type === 'file' || event.target === $('#use-imgbed')) return;
  if (event.target === fields.url) {
    fields.format.value = fields.url.value.match(/\.(epub|pdf)(?:[?#]|$)/i)?.[1].toLowerCase() || 'link';
    clearTimeout(inspectTimer);
    bookStatus('');
    $('#inspect-link').hidden = !isBedLink(fields.url.value);
    if (!$('#inspect-link').hidden) inspectTimer = setTimeout(inspectLink, 450);
  }
  if (['title', 'author', 'cover'].includes(event.target.name)) manual.add(event.target.name);
  markDirty();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(preview, 220);
};

function insertImage(url, label = '') {
  const area = fields.content;
  const alt = label.replace(/[\[\]\\\n]/g, '');
  const address = url.replaceAll('(', '%28').replaceAll(')', '%29');
  const prefix = area.selectionStart ? '\n\n' : '';
  area.setRangeText(prefix + '![' + alt + '](' + address + ')\n\n', area.selectionStart, area.selectionEnd, 'end');
  area.focus();
  markDirty();
  preview();
}
$('#insert-link').onclick = () => {
  $('#image-dialog form').reset();
  $('#image-dialog').showModal();
};
$('#cancel-image').onclick = () => $('#image-dialog').close();
$('#image-dialog form').onsubmit = event => {
  event.preventDefault();
  const field = $('#image-url');
  if (!linkAllowed(field.value)) {
    field.setCustomValidity('请输入可访问的 HTTPS 图片地址');
    field.reportValidity();
    return;
  }
  $('#image-dialog').close();
  insertImage(new URL(field.value).href, $('#image-alt').value);
};
$('#image-url').oninput = event => event.target.setCustomValidity('');

async function withTransfer(task) {
  if (busy || uploadController) return;
  uploadController = new AbortController();
  const { signal } = uploadController;
  const controls = $$('#edit-form input[type=file], #edit-form [type=submit], #use-imgbed, #inspect-link, [data-source], [name=url], [name=format]');
  controls.forEach(control => { control.disabled = true; });
  $('#upload-progress').hidden = false;
  try {
    await task(signal);
  } catch (error) {
    if (signal.aborted) notify('已停止处理，已上传的文件仍会保留。');
    else notify(error.message, true);
  } finally {
    uploadController = null;
    $('#upload-progress').hidden = true;
    controls.forEach(control => { control.disabled = false; });
  }
}

async function transfer(file, signal, label, external = useImgBed(), report) {
  const total = Math.ceil(file.size / (2 * MiB));
  let id, url, warning;
  for (let part = 0; part < total; part++) {
    const progress = label + ' ' + (part + 1) + ' / ' + total;
    if (report) report(progress);
    else {
      $('#progress-text').textContent = progress;
      $('progress').value = 100 * part / total;
    }
    const query = new URLSearchParams({ name: file.name, part, total });
    if (!external) query.set('storage', 'site');
    if (id) query.set('id', id);
    const piece = file.slice(part * 2 * MiB, (part + 1) * 2 * MiB);
    ({ id, url, warning } = await api('upload?' + query, 'POST', piece, signal));
  }
  if (!url) throw Error('文件未完整上传，请重试。');
  return { url, warning };
}

function setBookDefaults(name) {
  if (!manual.has('title')) fields.title.value = name.replace(/\.(epub|pdf)$/i, '').slice(0, 160);
  if (!manual.has('author')) fields.author.value = '';
  if (!manual.has('cover')) fields.cover.value = '';
  markDirty();
  preview();
}

async function recognize(file, format, signal, book) {
  setBookDefaults(file.name);
  $('#progress-text').textContent = '识别书名、作者和封面…';
  $('progress').removeAttribute('value');
  const info = await inspectBook(file, format, signal, !manual.has('cover')).catch(() => ({}));
  signal.throwIfAborted();
  if (info.title && !manual.has('title')) fields.title.value = info.title;
  if (info.author && !manual.has('author')) fields.author.value = info.author;
  preview();
  let status = book?.status || '已读取图床书籍。';
  if (!manual.has('title') && !info.title) status += '已用文件名填写书名。';
  if (!manual.has('cover')) {
    if (info.cover) {
      try {
        const external = useImgBed() && !book?.warning;
        const { url } = await transfer(info.cover, signal, '上传封面', external);
        if (!manual.has('cover')) fields.cover.value = url;
      } catch {
        signal.throwIfAborted();
        status += '封面上传失败，可手动补充。';
      }
    } else status += '未找到可用封面，可手动补充。';
  }
  if (book) book.status = status;
  bookStatus(status, book?.warning);
  preview();
}

async function inspectLink() {
  clearTimeout(inspectTimer);
  const url = fields.url.value.trim();
  if ($('#editor').hidden || $('#studio').hidden || source !== 'link' || !isBedLink(url)) return;
  await withTransfer(async signal => {
    $('#progress-text').textContent = '读取图床书籍…';
    $('progress').removeAttribute('value');
    let result;
    try {
      result = await fetchBedBook(url, signal);
    } catch {
      signal.throwIfAborted();
      setBookDefaults(bedFileName(url));
      bookStatus('无法从图床读取书籍，请检查直链和访问权限，或手动填写书籍资料。', true);
      return;
    }
    fields.format.value = result.format;
    await recognize(result.file, result.format, signal);
  });
}
$('#inspect-link').onclick = inspectLink;

async function upload(file, target) {
  if (!file || uploadController || busy) return;
  const book = target === 'book', ext = file.name.split('.').at(-1).toLowerCase();
  const allowed = book ? ['pdf', 'epub'] : ['png', 'jpeg', 'jpg', 'gif', 'webp', 'avif'];
  if (!allowed.includes(ext)) return notify('不支持这种文件，请选择 ' + allowed.join('、'), true);
  if (!file.size || file.size > (book ? 128 : 4) * MiB) {
    return notify(book ? '书籍不能为空或超过 128 MiB' : '图片不能为空或超过 4 MiB', true);
  }
  await withTransfer(async signal => {
    const { url, warning } = await transfer(file, signal, book ? '上传书籍' : '上传图片');
    markDirty();
    if (book) {
      const status = warning || (isBedLink(url) ? '书籍已上传至图床。' : '书籍已上传至本站。');
      localBook = { url, format: ext, status, warning };
      $('#file-text').textContent = file.name + ' · 点击替换';
      bookStatus(status, warning);
      await recognize(file, ext, signal, localBook);
    } else if (target === 'cover') {
      manual.add('cover');
      fields.cover.value = url;
    } else insertImage(url, file.name.split('.').slice(0, -1).join('.'));
    preview();
    notify(warning || '上传完成，保存后生效。', !!warning);
  });
}
for (const target of ['book', 'cover', 'inline']) {
  $('#' + target + '-file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    upload(file, target);
  };
}
$('#cancel-upload').onclick = () => uploadController?.abort();
const drop = $('#book-drop');
drop.ondragover = event => { event.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = event => {
  event.preventDefault();
  drop.classList.remove('over');
  upload(event.dataTransfer.files[0], 'book');
};

edit.onsubmit = event => {
  event.preventDefault();
  const published = event.submitter?.value === 'live';
  const record = { title: fields.title.value.trim(), published, cover: fields.cover.value.trim() };
  if (!record.title) return notify('请先填写标题。', true);
  if (record.cover && !linkAllowed(record.cover)) return notify('封面请使用 HTTPS 图片直链或上传文件。', true);
  if (section === 'books') {
    const book = source === 'file' ? localBook : { url: fields.url.value.trim(), format: fields.format.value };
    if (!book || !linkAllowed(book.url)) return notify('请上传书籍或填写 HTTPS 链接。', true);
    Object.assign(record, { url:book.url, format:book.format, author: fields.author.value, description: fields.description.value });
  } else {
    Object.assign(record, { category: fields.category.value, content: fields.content.value });
  }
  if (editing?.published && !published && !confirm('转为草稿后，访客将无法看到这条内容。继续吗？')) return;
  run(async () => {
    const { item } = editing ? await api(section + '/' + editing.id, 'PUT', record) : await api(section, 'POST', record);
    if (editing) data[section] = data[section].map(entry => entry.id === item.id ? item : entry);
    else data[section].unshift(item);
    openSection(section);
    notify(published ? '已发布到小屋' : '已保存为草稿');
  });
};

function jumpToPassword() {
  changePassword.scrollIntoView({ block: 'start' });
  changePassword.elements.currentPassword.focus({ preventScroll: true });
}
$('#password-jump').onclick = jumpToPassword;
function passwordProblem(message, input) {
  passwordError.textContent = message;
  passwordError.hidden = false;
  input?.focus();
}
changePassword.oninput = () => { passwordError.hidden = true; };
changePassword.onsubmit = event => {
  event.preventDefault();
  if (dirty) return passwordProblem('上方设置有未保存的修改，请先保存设置再修改密码。');
  const { currentPassword, newPassword, confirmPassword } = changePassword.elements;
  const next = newPassword.value;
  const length = Array.from(next).length;
  if (length < 16 || length > 128) return passwordProblem('新密码需要 16–128 个字符。', newPassword);
  if (next.trim() !== next) return passwordProblem('新密码首尾不能有空白字符。', newPassword);
  if (next === currentPassword.value) return passwordProblem('新密码不能与当前密码相同。', newPassword);
  if (next !== confirmPassword.value) return passwordProblem('两次输入的新密码不一致。', confirmPassword);
  passwordError.hidden = true;
  run(async () => {
    try {
      await api('password', 'PUT', {
        currentPassword: currentPassword.value, newPassword: next, confirmPassword: confirmPassword.value
      });
    } catch (error) {
      if (error.status === 401) return; // api() already sent the user to the login form.
      if (error.status === 403) currentPassword.value = '';
      for (const button of $$('#change-password .secret button')) showPassword(button, false);
      return passwordProblem(error.status ? error.message : '未收到修改结果，请检查网络后重新登录确认。');
    }
    lock('');
    $('#password-success').hidden = false;
    window.scrollTo(0, 0);
    $('#password').focus({ preventScroll: true });
  });
};

function populateSettings() {
  settings.elements.ipControlUrl.value = data.ipControlUrl || '';
  settings.elements.showSamples.checked = data.showSamples !== false;
  for (const input of projectInputs) input.value = data.projectLinks?.[input.name] || '';
}
settings.oninput = () => markDirty();
settings.onsubmit = event => {
  event.preventDefault();
  for (const input of $$('#preferences input[type=url]')) {
    const link = input.value.trim();
    if (link && (!/^https:\/\//i.test(link) || !linkAllowed(link))) {
      input.focus();
      return notify('下载地址请使用不含登录凭据的 HTTPS 链接。', true);
    }
  }
  const value = {
    ipControlUrl: settings.elements.ipControlUrl.value.trim(),
    showSamples: settings.elements.showSamples.checked,
    projectLinks: {}
  };
  for (const input of projectInputs) {
    const link = input.value.trim();
    if (link !== (data.projectLinks?.[input.name] || '')) value.projectLinks[input.name] = link;
  }
  run(async () => {
    const { ipControlUrl, showSamples, projectLinks } = await api('settings', 'PUT', value);
    Object.assign(data, { ipControlUrl, showSamples, projectLinks });
    populateSettings();
    markDirty(false);
    notify('设置已保存');
  });
};
$('#backup').onclick = () => run(async () => {
  const backup = await api('backup');
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const a = element('a');
  a.href = URL.createObjectURL(blob);
  a.download = '绘可小屋-目录-' + backup.exportedAt.slice(0, 10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  notify('目录已导出，请另行备份书籍、图片和音频原件。');
});
$('#cleanup').onclick = () => {
  if (!confirm('确定永久删除超过 24 小时未被引用的本站上传文件吗？此操作无法撤销。')) return;
  run(async () => {
    let count = 0, result;
    do {
      result = await api('cleanup', 'POST', {});
      count += result.removed;
    } while (result.remaining > 0);
    notify(count ? '已清理 ' + count + ' 个文件。' : '暂无需要清理的文件。');
  });
};
unlock().catch(error => lock(error.status === 401 ? '' : error.message));
