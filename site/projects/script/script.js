// Adapted from CrimeCarnival/HuaBen, HB1.6.html (7a22cfd). Never parse script
// text or role names as markup, including inside the rich clipboard payload.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const input = $('input'), output = $('output');
  const sample = [
    '旁白：傍晚的风从窗缝里钻进来，桌上的剧本翻了一页。',
    '小满：你听，屋顶上是什么声音？',
    '【阿秋】谁把一把豆子撒在了瓦片上？',
    '',
    '旁白：两个人一齐抬头，第一滴雨落到窗台上。',
    '小满：原来是雨。我们把它录下来吧。',
    '阿秋：好，等我数到三。'
  ].join('\n');
  const palette = ['#9e3c31', '#21548b', '#226344', '#823d78', '#814611', '#005c64', '#51398b', '#8f284b'];
  const colors = new Map([['旁白', '#555c53']]);
  const edits = new Map(), aliases = new Map(), history = [];
  let marks = [], activeRoles = [], previous = '', messageTimer;

  // The ornament is decorative, independent of the user's text.
  const bars = [];
  for (let i = 0; i <= 62; i++) {
    const x = 4 + 7 * i;
    if (Math.abs(x - 221) < 48) continue;
    const h = 2 + Math.abs(Math.sin(i * .67) * Math.cos(i * .26)) * (30 - Math.abs(i - 31) / 1.25);
    bars.push('M' + x + ' ' + (43 - h) + 'v' + 2 * h);
  }
  $('signal').setAttribute('d', bars.join(' '));

  function notify(text) {
    clearTimeout(messageTimer);
    $('message').textContent = text;
    messageTimer = setTimeout(() => { $('message').textContent = ''; }, 3000);
  }

  function clean(role) {
    return role.trim().replace(/^[【「"“]|[】」"”]$/g, '').replace(/\s+/g, ' ').trim();
  }

  function canonical(role) {
    while (aliases.has(role)) role = aliases.get(role);
    return role;
  }

  function color(role) {
    if (!colors.has(role)) colors.set(role, palette[(colors.size - 1) % palette.length]);
    return colors.get(role);
  }

  // Keep byte-for-byte text (including indentation) and represent color as
  // offsets so manual assignments can coexist with automatic recognition.
  function parse(text) {
    let offset = 0, lastRole = '';
    const runs = [];
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      const match = line.match(/^[【「"“]([^】」"”]{1,48})[】」"”]/)
        || line.match(/^([\p{L}\p{N}_·.\- ]{1,48}?)\s*[:：]/u)
        || line.match(/^([\p{L}\p{N}_]{1,12})[ \t　]+\S/u);
      const role = match ? clean(match[1]) : (line && /^\s/.test(raw) ? lastRole : '');
      if (raw.length) runs.push({ start: offset, end: offset + raw.length, role });
      offset += raw.length;
      if (offset < text.length) runs.push({ start: offset, end: ++offset, role: '' });
      lastRole = role;
    }
    return runs;
  }

  function paint(runs, mark) {
    const result = [];
    for (const run of runs) {
      if (mark.end <= run.start || mark.start >= run.end) {
        result.push(run);
        continue;
      }
      if (run.start < mark.start) result.push({ ...run, end: mark.start });
      result.push({ start: Math.max(run.start, mark.start), end: Math.min(run.end, mark.end), role: mark.role });
      if (run.end > mark.end) result.push({ ...run, start: mark.end });
    }
    return result;
  }

  function render() {
    const text = input.value;
    let runs = parse(text);
    for (const mark of marks) runs = paint(runs, mark);
    const active = new Set(), fragment = document.createDocumentFragment();
    for (const run of runs) {
      const value = text.slice(run.start, run.end);
      if (run.role) {
        const role = canonical(run.role);
        active.add(role);
        const span = document.createElement('span');
        span.textContent = value;
        span.style.color = color(role);
        fragment.append(span);
      } else fragment.append(document.createTextNode(value));
    }
    output.replaceChildren(fragment);
    activeRoles = [...active];
    $('stats').textContent = active.size + ' 位角色 · ' + text.replace(/\s/g, '').length + ' 字';
    $('copy').disabled = !text.trim();
    buildPalette();
  }

  function apply(roles) {
    const valid = new Map();
    for (const role of roles) {
      if (!edits.has(role)) continue;
      const hex = edits.get(role).trim().replace(/^#?/, '#');
      if (!/^#[0-9a-f]{6}$/i.test(hex)) return notify('请为「' + role + '」填写六位颜色值，例如 #21548b');
      valid.set(role, hex);
    }
    if (!valid.size) return notify('当前颜色已经应用。');
    for (const [role, hex] of valid) {
      colors.set(role, hex);
      edits.delete(role);
    }
    render();
    notify('已更新 ' + valid.size + ' 位角色的颜色。');
  }

  function buildPalette() {
    const controls = document.createDocumentFragment();
    const options = document.createDocumentFragment();
    for (const role of activeRoles) {
      const row = document.createElement('div');
      row.className = 'role';
      const name = document.createElement('strong');
      name.textContent = role;
      const swatch = document.createElement('input');
      swatch.type = 'color';
      swatch.setAttribute('aria-label', role + ' 的颜色');
      const hex = document.createElement('input');
      hex.type = 'text';
      hex.setAttribute('aria-label', role + ' 的十六进制颜色值');
      hex.maxLength = 7;
      hex.required = true;
      hex.pattern = '#?[a-fA-F0-9]{6}';
      hex.value = edits.get(role) ?? color(role);
      swatch.value = hex.validity.valid ? hex.value.replace(/^#?/, '#') : color(role);
      const button = document.createElement('button');
      button.className = 'plain';
      button.textContent = '应用';
      button.setAttribute('aria-label', '应用「' + role + '」的颜色');
      swatch.oninput = () => {
        hex.value = swatch.value;
        edits.set(role, swatch.value);
      };
      hex.oninput = () => {
        if (hex.validity.valid) swatch.value = hex.value.replace(/^#?/, '#');
        edits.set(role, hex.value);
      };
      hex.onkeydown = event => { if (event.key === 'Enter') apply([role]); };
      button.onclick = () => apply([role]);
      row.append(swatch, name, hex, button);
      controls.append(row);
      options.append(new Option(role, role));
    }
    if (!activeRoles.length) controls.append('写下「角色名：台词」，或手动标选原文，即可调整颜色。');
    $('roles').replaceChildren(controls);
    $('names').replaceChildren(options.cloneNode(true));
    const from = $('from').value, to = $('to').value;
    $('from').replaceChildren(options.cloneNode(true));
    $('to').replaceChildren(options);
    if (activeRoles.includes(from)) $('from').value = from;
    $('to').value = activeRoles.includes(to) && to !== $('from').value ? to
      : activeRoles.find(role => role !== $('from').value) || '';
    $('apply').disabled = !activeRoles.length;
    $('undo').hidden = !history.length;
    $('mergeSection').hidden = activeRoles.length < 2 && !history.length;
    $('mergeHint').hidden = $('mergeSection').hidden;
    $('merge').disabled = activeRoles.length < 2;
  }

  function updateText() {
    // Move untouched manual selections with the surrounding text. A rewritten
    // selection is reparsed from the new dialogue, never painted at an old offset.
    const text = input.value;
    if (text === previous) return;
    let start = 0, end = previous.length;
    const delta = text.length - previous.length;
    while (start < text.length && text[start] === previous[start]) start++;
    while (end > start && end + delta > start && text[end + delta - 1] === previous[end - 1]) end--;
    marks = marks.filter(m => m.end <= start || m.start >= end).map(m =>
      m.start >= end ? { ...m, start: m.start + delta, end: m.end + delta } : m);
    previous = text;
    render();
  }

  $('auto').onclick = () => {
    updateText();
    render();
    notify(activeRoles.length ? '已为 ' + activeRoles.length + ' 位角色着色。' : '未找到角色，请使用「角色名：台词」或手动标选。');
  };

  $('mark').onclick = () => {
    const role = clean($('role').value);
    const start = input.selectionStart, end = input.selectionEnd;
    if (start === end) { input.focus(); return notify('先在剧本原文里选中台词。'); }
    if (!role) { $('role').focus(); return notify('请输入或选择一位角色。'); }
    marks.push({ start, end, role });
    render();
    notify('已将选中的台词标为「' + role + '」。');
  };
  $('role').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('mark').click(); };
  $('apply').onclick = () => apply(activeRoles);
  $('merge').onclick = () => {
    const from = $('from').value, to = $('to').value;
    if (!from || !to || from === to) return notify('请选择两位不同的角色。');
    // Only canonical names appear in the controls, so each edge joins two
    // distinct roots and cannot introduce a cycle.
    aliases.set(from, to);
    history.push(from);
    render();
    notify('「' + from + '」已采用「' + to + '」的配色。');
  };
  $('undo').onclick = () => {
    aliases.delete(history.pop());
    render();
    notify('已撤销上一次合并。');
  };

  $('copy').onclick = async () => {
    const pre = document.createElement('pre');
    pre.style.cssText = 'white-space:pre-wrap;font:16px/1.8 sans-serif;margin:0';
    pre.append(...Array.from(output.childNodes, node => node.cloneNode(true)));
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([input.value], { type: 'text/plain' }),
        'text/html': new Blob([pre.outerHTML], { type: 'text/html' })
      })]);
      notify('已带色复制，请粘贴到支持富文本的编辑器。');
    } catch {
      const range = document.createRange(), selection = window.getSelection();
      range.selectNodeContents(output);
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        if (document.execCommand('copy')) {
          selection.removeAllRanges();
          return notify('已复制画本。');
        }
      } catch { /* Leave the preview selected for manual copying. */ }
      notify('浏览器未允许自动复制，预览已选中，请手动复制。');
    }
  };

  function reset(text) {
    if (input.value.trim() && input.value !== sample && !confirm('当前剧本和标注将被替换，继续吗？')) return;
    input.value = previous = text;
    marks = [];
    edits.clear();
    aliases.clear();
    history.length = 0;
    colors.clear();
    colors.set('旁白', '#555c53');
    $('role').value = '';
    render();
  }

  input.oninput = updateText;
  $('clear').onclick = () => { reset(''); input.focus(); };
  $('example').onclick = () => reset(sample);
  reset(sample);
})();
