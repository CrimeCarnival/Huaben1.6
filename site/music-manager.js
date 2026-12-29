import { ArrowDown, ArrowUp, Camera, GripVertical, Pause, Play, Trash2 } from 'lucide';
import { inspectAudio, prepareAudio } from './audio-tags.js';

const MiB = 1024 * 1024;
const $ = selector => document.querySelector(selector);

function duration(file, signal) {
  const url = URL.createObjectURL(file);
  const audio = new Audio();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(failed, 15000);
    function stop() {
      clearTimeout(timer);
      signal.removeEventListener('abort', failed);
      audio.onloadedmetadata = audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
    }
    function failed() {
      stop();
      reject(Error('无法播放该文件，请检查音频格式。'));
    }
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      if (!Number.isFinite(seconds) || seconds <= 0) return failed();
      stop();
      resolve(seconds);
    };
    audio.onerror = failed;
    signal.addEventListener('abort', failed, {once:true});
    audio.preload = 'metadata';
    audio.src = url;
  });
}

export function musicManager({ api, transfer, markDirty, notify, icon, element, saved }) {
  const list = $('#music-list'), picker = $('#music-file'), preview = $('#music-preview');
  const save = $('#music-save'), reset = $('#music-reset'), stop = $('#music-stop');
  const status = $('#music-status'), placeholder = '/assets/logo.svg';
  let rows = [], current, dragging, revision, controller, dirty = false, stale = false;

  function message(value, error = false) {
    status.textContent = value;
    status.classList.toggle('error', error);
  }
  function controls() {
    save.disabled = !dirty || !!controller || stale;
    reset.disabled = !dirty || !!controller;
    reset.textContent = stale ? '重新载入' : '撤销修改';
    $('#music-workspace').inert = !!controller;
    stop.hidden = !controller;
  }
  function changed() {
    dirty = true;
    markDirty();
    if (!stale) message('有未保存的修改');
    controls();
  }
  async function task(fn) {
    if (controller) return;
    controller = new AbortController();
    controls();
    try { await fn(controller.signal); }
    catch (error) {
      if (error.status === 409) stale = true;
      if (rows.length !== list.children.length) render();
      message(controller.signal.aborted ? '已取消，已选曲目仍保留在本页。' : error.message, true);
    } finally { controller = null; controls(); }
  }
  stop.onclick = () => controller?.abort();

  function release(row) {
    if (row.audioSrc) URL.revokeObjectURL(row.audioSrc);
    if (row.artSrc) URL.revokeObjectURL(row.artSrc);
  }
  function close() {
    current = dragging = null;
    preview.pause();
    preview.removeAttribute('src');
    preview.load();
    rows.forEach(release);
    rows = [];
    list.replaceChildren();
  }
  function open(data) {
    close();
    revision = data.musicRevision;
    rows = data.music.map(item => ({...item}));
    dirty = stale = false;
    markDirty(false);
    message('');
    controls();
    render();
  }
  function tally() {
    const live = rows.filter(row => row.published).length;
    $('#music-tally').textContent = '共 ' + rows.length + ' 首 · 已上架 ' + live + ' 首';
    $('#music-count').textContent = rows.length;
    $('#music-empty').hidden = !!rows.length;
    $('#music-player').hidden = !rows.length;
  }
  function artwork(img,row) {
    img.onerror = () => { img.onerror = null; img.src = placeholder; };
    img.src = row.artSrc || row.cover || placeholder;
  }
  function sync() {
    const playing = !preview.paused;
    $('#music-player').classList.toggle('playing', playing);
    rows.forEach((row,i) => {
      const selected = row === current;
      const li = list.children[i];
      if (!li) return;
      li.classList.toggle('selected',selected);
      const button = li.querySelector('.track-play');
      button.replaceChildren(icon(selected && playing ? Pause : Play));
      button.setAttribute('aria-label', (selected && playing ? '暂停' : '试听') + '《' + row.title + '》');
    });
  }
  function select(row) {
    if (current !== row) {
      current = row;
      preview.pause();
      preview.src = row.audioSrc || row.url;
    }
    $('#music-current').textContent = row.title;
    artwork($('#music-art'),row);
    sync();
  }
  preview.onplay = preview.onpause = sync;
  preview.onerror = () => {
    if (current && preview.error) message('试听失败，请检查音频文件或网络。',true);
  };
  function move(from,to,focus) {
    if (from === to || from < 0 || to < 0 || to >= rows.length) return;
    const [row] = rows.splice(from,1);
    rows.splice(to,0,row);
    changed();
    render();
    const target = list.children[to];
    (target.querySelector(focus + ':enabled') || target.querySelector('.track-title')).focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  }
  function button(label, glyph, onClick, cls) {
    const result = element('button', 'icon ' + cls);
    result.setAttribute('aria-label', label);
    result.title = label;
    result.append(icon(glyph));
    result.onclick = onClick;
    return result;
  }
  function replaceArt(row,file) {
    if (!file) return;
    task(async signal => {
      if (!/\.(png|jpe?g|gif|webp|avif)$/i.test(file.name) || file.size > 4 * MiB) throw Error('请选择 4 MiB 以内的图片。');
      const image = await createImageBitmap(file).catch(() => null);
      if (!image) throw Error('无法读取封面图片。');
      image.close();
      signal.throwIfAborted();
      if (row.artSrc) URL.revokeObjectURL(row.artSrc);
      row.imageFile = file;
      row.artSrc = URL.createObjectURL(file);
      changed();
      render();
    });
  }

  function trackRow(row,i) {
    const li = element('li','track-row');
    const number = element('span','track-number',String(i+1).padStart(2,'0'));
    number.draggable = true;
    number.title = '拖动排序';
    number.append(icon(GripVertical));
    number.ondragstart = event => {
      dragging = row;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain',String(i+1));
      event.dataTransfer.setDragImage(li,20,24);
    };
    number.ondragend = () => { dragging = null; list.querySelectorAll('.over').forEach(el=>el.classList.remove('over')); };
    li.ondragover = e => { if (dragging) { e.preventDefault(); li.classList.add('over'); } };
    li.ondragleave = e => { if (!li.contains(e.relatedTarget)) li.classList.remove('over'); };
    li.ondrop = e => {
      if (!dragging) return;
      e.preventDefault();
      li.classList.remove('over');
      move(rows.indexOf(dragging),i,'.track-title');
      dragging = null;
    };

    const change = element('input','track-file');
    change.type = 'file';
    change.hidden = true;
    change.accept = '.jpg,.jpeg,.png,.webp,.avif,.gif';
    change.onchange = () => { replaceArt(row,change.files[0]); change.value = ''; };
    const art = button('更换第 ' + (i+1) + ' 首封面', Camera, () => change.click(),'track-art');
    const photo = element('img');
    photo.alt = '';
    photo.draggable = false;
    artwork(photo,row);
    art.prepend(photo);

    const info = element('div','track-info');
    const title = element('input','track-title');
    title.setAttribute('aria-label','第 ' + (i+1) + ' 首歌名');
    title.value = row.title;
    title.placeholder = '填写歌名';
    title.maxLength = 100;
    title.required = true;
    title.oninput = () => {
      row.title = title.value;
      if (row === current) $('#music-current').textContent = row.title;
      changed();
    };
    title.onchange = sync;
    const meta = element('div','track-meta');
    const format = (row.audioFile?.name || row.url).split('.').pop().toUpperCase();
    meta.append(element('span','',format));
    if (row.seconds) meta.append(element('span','',Math.floor(row.seconds/60)+':'+String(Math.floor(row.seconds%60)).padStart(2,'0')));
    const changeLabel = element('button','text-btn',row.cover || row.imageFile ? '更换封面' : '添加封面');
    changeLabel.onclick = () => change.click();
    meta.append(changeLabel);
    info.append(title,meta,change);

    const tools = element('div','track-tools');
    const live = element('label','check-line');
    const toggle = element('input');
    toggle.type = 'checkbox';
    toggle.checked = row.published;
    toggle.setAttribute('aria-label','第 ' + (i+1) + ' 首上架');
    const state = element('span','',row.published ? '已上架' : '草稿');
    toggle.onchange = () => {
      row.published = toggle.checked;
      state.textContent = row.published ? '已上架' : '草稿';
      tally();
      changed();
    };
    live.append(toggle,state);
    const play = button('试听',Play,() => {
      if (row === current && !preview.paused) return preview.pause();
      select(row);
      preview.play().catch(err => { if (err.name !== 'AbortError') message('试听失败，请检查音频。',true); });
    },'track-play');
    const up = button('上移',ArrowUp,()=>move(i,i-1,'.track-up'),'track-up');
    const down = button('下移',ArrowDown,()=>move(i,i+1,'.track-down'),'track-down');
    up.disabled = !i;
    down.disabled = i === rows.length-1;
    const remove = button('移除歌曲',Trash2,()=>{
      if (!confirm('从歌单移除《' + row.title + '》？保存歌单后生效。')) return;
      if (row === current) {
        current = null;
        preview.pause();
        preview.removeAttribute('src');
        preview.load();
      }
      rows.splice(i,1);
      release(row);
      changed();
      render();
    },'danger track-remove');
    tools.append(live,play,up,down,remove);
    li.append(number,art,info,tools);
    return li;
  }
  function render() {
    list.replaceChildren(...rows.map(trackRow));
    tally();
    if (rows.length) select(current || rows[0]);
  }

  $('#music-add').onclick = () => picker.click();
  picker.onchange = () => {
    const files = Array.from(picker.files);
    picker.value = '';
    if (!files.length) return;
    if (rows.length + files.length > 200) return message('歌单上限为 200 首，含草稿。',true);
    task(async signal => {
      const start = rows.length;
      const bad = [];
      for (const file of files) {
        signal.throwIfAborted();
        message('读取 ' + file.name);
        try {
          if (!/\.(mp3|wav)$/i.test(file.name)) throw Error('请使用 MP3 或 WAV。');
          if (!file.size || file.size > 128 * MiB) throw Error('每首音乐需在 128 MiB 以内。');
          const {title,cover} = await inspectAudio(file,signal);
          const audioFile = await prepareAudio(file,signal);
          if (audioFile.type !== (/\.wav$/i.test(file.name) ? 'audio/wav' : 'audio/mpeg')) throw Error('音频与扩展名不匹配。');
          const seconds = await duration(audioFile,signal);
          signal.throwIfAborted();
          rows.push({title, published:true, url:'', cover:'', audioFile, seconds,
            audioSrc: URL.createObjectURL(audioFile), imageFile:cover, artSrc:cover && URL.createObjectURL(cover)});
          dirty = true;
          markDirty();
        } catch (error) {
          signal.throwIfAborted();
          bad.push(file.name+' · '+error.message);
        }
      }
      if (rows.length>start) {
        render();
        select(rows[start]);
        list.children[start].scrollIntoView({block:'nearest'});
      }
      if (bad.length) message(bad[0]+(bad.length>1 ? ' 等 '+bad.length+' 个文件未添加。' : ''),true);
      else message('已添加 '+files.length+' 首，待保存');
    });
  };

  reset.onclick = () => {
    if (!confirm('放弃当前修改，重新载入歌单？')) return;
    task(async () => {
      const fresh = await api('admin','GET',undefined,controller.signal);
      saved(fresh);
      open(fresh);
    });
  };
  save.onclick = () => {
    if (stale) return;
    const invalid = rows.findIndex(row=>!row.title.trim());
    if (invalid !== -1) {
      list.children[invalid].querySelector('.track-title').focus();
      return message('请填写歌名。',true);
    }
    task(async signal => {
      const music = [];
      for (const [i,row] of rows.entries()) {
        const part = '第 '+(i+1)+' 首 · ';
        if (row.audioFile) {
          row.url = (await transfer(row.audioFile, signal, part+'上传音乐', false, message)).url;
          row.audioFile = null;
        }
        if (row.imageFile) {
          row.cover = (await transfer(row.imageFile, signal, part+'上传封面', false, message)).url;
          row.imageFile = null;
        }
        music.push({id:row.id,title:row.title.trim(),url:row.url,cover:row.cover,published:row.published});
      }
      signal.throwIfAborted();
      stop.hidden = true;
      message('正在保存歌单…');
      const result = await api('music','PUT',{music,revision});
      saved(result);
      open(result);
      notify('歌单已保存，首页已同步');
    });
  };
  return {open, close, pause:()=>preview.pause(), busy:()=>!!controller};
}
