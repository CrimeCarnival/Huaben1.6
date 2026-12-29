(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const audio = $('preview'), play = $('play'), seek = $('seek'), save = $('save');
  const choose = $('choose'), picker = $('file'), rate = $('rate'), channels = $('channels');
  const canvas = $('wave'), message = $('message');
  const context = canvas.getContext('2d');
  let source, output, peaks, frame, busy = false;

  const duration = time => {
    const s = Math.floor(Number.isFinite(time) ? time : 0);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  const size = n => n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';

  function status(text, error = false) {
    message.textContent = text;
    message.classList.toggle('error', error);
  }

  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    context.clearRect(0, 0, width, height);
    const n = Math.floor(width / 4);
    const fraction = audio.duration ? audio.currentTime / audio.duration : 0;
    for (let i = 0; i < n; i++) {
      const amp = peaks
        ? Math.max(...peaks.subarray(Math.floor(i * peaks.length / n), Math.ceil((i + 1) * peaks.length / n)))
        : .08 + .52 * Math.abs(Math.sin(i * .67) * Math.sin(i * .27) * Math.cos(i * .16));
      const h = Math.min(height, 2 + amp * height * .95);
      context.fillStyle = !peaks ? '#9eb8a58c' : (i / n < fraction ? '#f7cd86' : '#a6bdae');
      context.fillRect(4 * i, (height - h) / 2, 2, h);
    }
    if (peaks) {
      context.fillStyle = '#ffd98b';
      context.fillRect(Math.min(width - 2, width * fraction), 0, 2, height);
    }
  }

  function progress() {
    $('elapsed').textContent = duration(audio.currentTime);
    seek.value = audio.currentTime || 0;
    seek.setAttribute('aria-valuetext', duration(audio.currentTime));
    draw();
  }
  function tick() {
    progress();
    if (!audio.paused) frame = requestAnimationFrame(tick);
  }
  function playbackState() {
    cancelAnimationFrame(frame);
    document.body.classList.toggle('playing', !audio.paused);
    play.title = audio.paused ? '播放试听' : '暂停试听';
    play.setAttribute('aria-label', play.title);
    $('playIcon').setAttribute('d', audio.paused ? 'M8 4v16l13-8Z' : 'M6 4h4v16H6Zm8 0h4v16h-4Z');
    tick();
  }
  audio.onplay = audio.onpause = audio.onended = playbackState;
  audio.onloadedmetadata = () => {
    if (!output || !Number.isFinite(audio.duration)) return;
    $('length').textContent = duration(audio.duration);
    seek.max = audio.duration;
    play.disabled = seek.disabled = false;
    progress();
  };
  play.onclick = async () => {
    if (!audio.paused) return audio.pause();
    try { await audio.play(); }
    catch { status('当前浏览器无法试听，可下载 WAV 后播放。', true); }
  };
  seek.oninput = () => {
    audio.currentTime = Number(seek.value);
    progress();
  };
  new ResizeObserver(draw).observe(canvas);

  // Accept ordinary local audio containers only. A matching extension alone
  // never authorizes a file. No network, remote URL input, or plug-ins.
  async function supported(file) {
    const bytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const sig = (offset, text) => [...text].every((c, i) => bytes[i + offset] === c.charCodeAt(0));
    switch (file.name.split('.').pop().toLowerCase()) {
      case 'wav': {
        if (!sig(0, 'RIFF') || !sig(8, 'WAVE')) return false;
        const view = new DataView(bytes.buffer);
        let i = 12;
        while (i + 10 <= bytes.length) {
          const length = view.getUint32(i + 4, true);
          if (sig(i, 'fmt ')) {
            let code = view.getUint16(i + 8, true);
            if (code === 65534 && length >= 40 && i + 48 <= bytes.length) code = view.getUint16(i + 32, true);
            return code === 1 || code === 3;
          }
          i += 8 + length + (length % 2);
        }
        return false;
      }
      case 'mp3': return sig(0, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2);
      case 'flac': return sig(0, 'fLaC');
      case 'ogg':
      case 'opus': return sig(0, 'OggS') && (sig(28, 'OpusHead') || sig(29, 'vorbis'));
      default: return false;
    }
  }

  function wavHeader(channels, rate, size) {
    const bytes = new ArrayBuffer(44), view = new DataView(bytes);
    const tag = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    tag(0, 'RIFF');
    view.setUint32(4, size + 36, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, size, true);
    return bytes;
  }

  // Write one interleaved PCM chunk at a time and collect amplitude peaks from
  // the resulting samples so the preview and download share the same bytes.
  async function encode(buffer, mono) {
    const count = mono ? 1 : buffer.numberOfChannels;
    const dataSize = buffer.length * count * 2;
    if (!buffer.length || dataSize > 0xffffffff - 36) throw Error('WAV size');
    const parts = [wavHeader(count, buffer.sampleRate, dataSize)];
    const src = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const wave = new Float32Array(1024);
    const chunk = 131072;
    let last = performance.now();
    for (let start = 0; start < buffer.length; start += chunk) {
      const end = Math.min(buffer.length, start + chunk);
      const bytes = new ArrayBuffer((end - start) * count * 2);
      const view = new DataView(bytes);
      let offset = 0;
      for (let i = start; i < end; i++) {
        const bin = Math.floor(i * wave.length / buffer.length);
        for (let c = 0; c < count; c++) {
          let sample = 0;
          if (mono) {
            for (let j = 0; j < src.length; j++) sample += src[j][i];
            sample /= src.length;
          } else sample = src[c][i];
          sample = Math.min(1, Math.max(-1, sample)) || 0;
          wave[bin] = Math.max(wave[bin], Math.abs(sample));
          view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
          offset += 2;
        }
      }
      parts.push(new Blob([bytes]));
      if (performance.now() - last > 28) {
        status('正在转换 · ' + Math.round(end / buffer.length * 100) + '%');
        await new Promise(resolve => setTimeout(resolve, 0));
        last = performance.now();
      }
    }
    return { blob: new Blob(parts, { type: 'audio/wav' }), wave, count };
  }

  function clear() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (output) URL.revokeObjectURL(output);
    output = peaks = null;
    play.disabled = seek.disabled = true;
    $('length').textContent = '0:00';
    save.removeAttribute('href');
    save.setAttribute('aria-disabled', 'true');
    progress();
  }

  async function convert(file) {
    if (!file || busy) return;
    busy = choose.disabled = rate.disabled = channels.disabled = true;
    clear();
    source = file;
    $('filename').textContent = file.name;
    $('details').textContent = size(file.size) + ' · 点击更换文件';
    status('正在读取本地音频…');
    try {
      if (!await supported(file)) {
        source = null;
        return status('请选择未加密的 MP3、PCM WAV、FLAC、OGG 或 OPUS 音频。', true);
      }
      const decoder = new OfflineAudioContext(1, 1, Number(rate.value));
      const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
      if (buffer.numberOfChannels > 2 && channels.value === 'keep') {
        return status('这份音频超过两个声道，请选择「混合为单声道」。', true);
      }
      const { blob, wave, count } = await encode(buffer, channels.value === 'mono');
      peaks = wave;
      output = URL.createObjectURL(blob);
      audio.src = output;
      save.href = output;
      save.download = (file.name.replace(/\.[^.]+$/, '') || 'SongDown') + '-PCM.wav';
      save.setAttribute('aria-disabled', 'false');
      const mono = count === 1;
      document.querySelector('.label span:last-child').textContent = mono ? 'MONO' : 'STEREO';
      status('PCM 16 位 · ' + (mono ? '单声道' : '立体声') + ' · ' + size(blob.size));
      draw();
    } catch {
      status('未能转换，请检查音频是否完整，或尝试更短的文件。', true);
    } finally {
      busy = choose.disabled = rate.disabled = channels.disabled = false;
    }
  }

  choose.onclick = () => picker.click();
  picker.onchange = () => { convert(picker.files[0]); picker.value = ''; };
  rate.onchange = channels.onchange = () => convert(source);
  for (const event of ['dragover', 'drop']) {
    window.addEventListener(event, e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  }
  choose.ondragover = event => { event.preventDefault(); if (!busy) choose.classList.add('drag'); };
  choose.ondragleave = () => choose.classList.remove('drag');
  choose.ondrop = event => {
    event.preventDefault();
    choose.classList.remove('drag');
    const files = event.dataTransfer.files;
    if (files.length !== 1) return status('请一次选择一个本地音频文件。', true);
    convert(files[0]);
  };
  window.addEventListener('pagehide', e => { if (!e.persisted) clear(); });
})();
