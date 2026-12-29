import { randomUUID } from 'node:crypto';
import { ApiError, catalog, check, json, readJson, update } from './common.mjs';
import { changePassword, configured, loggedIn, login, logout } from './auth.mjs';
import { backup, cleanup, download, refreshReferences, upload, validateUrl } from './files.mjs';
import { defaultMusic } from '../site/tracks.js';

function field(value, max, name, required = false) {
  const text = value ?? '';
  check(typeof text === 'string' && text.length <= max, 400, `${name}最多 ${max} 个字符`);
  const normalized = text.normalize('NFC').replaceAll('\r\n', '\n').trim();
  check(!required || normalized, 400, `请填写${name}`);
  check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized), 400, `${name}包含无效字符`);
  return normalized;
}

function downloadLink(value) {
  check(typeof value === 'string', 400, '请提供下载地址或空字符串');
  const link = field(value, 2048, '下载地址');
  check(!link || /^https:\/\/[^/\\\s]+(?:[/?#][^\\\s]*)?$/i.test(link), 400, '下载地址请使用完整的 HTTPS 链接');
  const normalized = validateUrl(link, {}, 'link');
  check(normalized.length <= 2048, 400, '编码后的下载地址最多 2048 个字符');
  return normalized;
}

function videoId(value) {
  check(typeof value === 'string', 400, '请提供 BV 号或 B 站视频地址');
  const video = field(value, 2048, 'B 站视频地址');
  if (!video || /^BV[A-Za-z0-9]{10}$/.test(video)) return video;
  const match = video.match(/^https:\/\/(?:(?:www|m)\.)?bilibili\.com\/video\/(BV[A-Za-z0-9]{10})\/?(?:[?#]\S*)?$/);
  check(match, 400, '请输入 BV 号或完整的 B 站 HTTPS 视频地址');
  return match[1];
}

const downloads = new Set(['sfxhome', 'remote-control', 'league-cooldown', 'ysmpro']);
function projectChanges(links) {
  check(links && typeof links === 'object' && !Array.isArray(links), 400, '项目链接应为对象');
  const changes = {};
  for (const [key, value] of Object.entries(links)) {
    check(downloads.has(key) || key === 'bilibili', 400, '不支持此项目链接');
    changes[key] = key === 'bilibili' ? videoId(value) : downloadLink(value);
  }
  return changes;
}

function settings({ ipControlUrl = '', showSamples = true, projectLinks = {} }) {
  return { ipControlUrl, showSamples, projectLinks };
}

function playlist({ music = defaultMusic, musicRevision = 0 }) {
  return { music, musicRevision };
}

function musicFile(value, files, kind) {
  const audio = kind === 'audio';
  const path = field(value, 2048, audio ? '音频地址' : '封面地址', audio);
  if (!path || defaultMusic.some(track => track[audio ? 'url' : 'cover'] === path)) return path;
  check(path.startsWith('/api/files/'), 400, '音乐和封面请使用本站上传的文件');
  return validateUrl(path, files, kind);
}

async function saveMusic(request, { store }) {
  const { music, revision } = await readJson(request);
  check(Array.isArray(music) && Number.isSafeInteger(revision) && revision >= 0, 400, '请提供歌单和有效版本号');
  check(music.length <= 200, 400, '歌单最多保存 200 首歌曲（含草稿）');
  const saved = await update(store, 'catalog', data => {
    const current = playlist(data);
    check(revision === current.musicRevision, 409, '歌单已被修改，请刷新后重试');
    const known = new Set([...current.music, ...defaultMusic].map(track => track.id));
    const ids = new Set();
    data.music = music.map(track => {
      check(track && typeof track === 'object' && !Array.isArray(track), 400, '歌曲资料无效');
      check(track.id === undefined || known.has(track.id), 400, '未知的歌曲编号');
      const id = track.id ?? randomUUID();
      check(!ids.has(id), 400, '歌单内的歌曲编号不能重复');
      ids.add(id);
      const title = field(track.title, 100, '歌名', true);
      check(!/[\t\r\n]/.test(title), 400, '歌名应为单行');
      check(typeof track.published === 'boolean', 400, '请明确歌曲是否公开');
      return {
        id, title, published: track.published,
        url: musicFile(track.url, data.files, 'audio'),
        cover: musicFile(track.cover, data.files, 'image')
      };
    });
    data.musicRevision = revision + 1;
    refreshReferences(data);
    return playlist(data);
  });
  return json({ ok: true, ...saved });
}

function validate(kind, input, files) {
  const published = input.published ?? false;
  check(typeof published === 'boolean', 400, '发布状态无效');
  const title = field(input.title, 160, '标题', true);
  const cover = validateUrl(field(input.cover, 2048, '封面地址'), files, 'image');
  if (kind === 'books') {
    const { format = 'link' } = input;
    check(['link', 'pdf', 'epub'].includes(format), 400, '书籍格式无效');
    const url = validateUrl(field(input.url, 2048, '书籍链接', true), files, format);
    return {
      title, cover, published, url, format,
      author: field(input.author, 160, '作者'),
      description: field(input.description, 4000, '简介')
    };
  }
  const content = field(input.content, 100000, '正文');
  check(content || cover, 400, '请填写正文或添加图片');
  return { title, cover, published, content, category: field(input.category, 64, '分类') };
}

async function mutate(request, { store }, kind, id) {
  const method = request.method;
  check((id && ['DELETE', 'PUT'].includes(method)) || (!id && method === 'POST'), 405, '请求方式不受支持');
  const body = method === 'DELETE' ? null : await readJson(request);
  const item = await update(store, 'catalog', data => {
    const list = data[kind];
    const index = id ? list.findIndex(entry => entry.id === id) : -1;
    const old = list[index];
    check(!id || old, 404, '记录不存在');
    let entry;
    if (method === 'DELETE') {
      [entry] = list.splice(index, 1);
    } else {
      const now = new Date().toISOString();
      entry = {
        ...validate(kind, { ...old, ...body }, data.files),
        id: old?.id ?? randomUUID(), createdAt: old?.createdAt ?? now, updatedAt: now
      };
      if (old) list[index] = entry;
      else list.unshift(entry);
    }
    refreshReferences(data);
    return entry;
  });
  return json({ ok: true, item }, method === 'POST' ? 201 : 200);
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (method === 'GET' && path === '/api/content') {
    const data = await catalog(env.store);
    return json({
      books: data.books.filter(b => b.published), posts: data.posts.filter(p => p.published),
      music: playlist(data).music.filter(track => track.published), ...settings(data)
    });
  }
  if (['GET', 'HEAD'].includes(method) && path.startsWith('/api/files/')) return download(request, env, url);

  if (!['GET', 'HEAD'].includes(method)) {
    check(request.headers.get('origin') === url.origin, 403, '只允许从本站提交请求');
  }
  if (path === '/api/login' && method === 'POST') return login(request, env);
  if (path === '/api/logout' && method === 'POST') return logout(request, env);
  configured(env.password);
  check(await loggedIn(request, env), 401, '请先登录绘可后台');
  if (path === '/api/password' && method === 'PUT') return changePassword(request, env);
  if (path === '/api/music' && method === 'PUT') return saveMusic(request, env);
  if (path === '/api/admin' && method === 'GET') {
    const data = await catalog(env.store);
    return json({ books: data.books, posts: data.posts, ...settings(data), ...playlist(data), imgbed: Boolean(env.imgbedToken) });
  }
  if (path === '/api/settings' && method === 'PUT') {
    const { ipControlUrl, showSamples, projectLinks } = await readJson(request, 48 * 1024);
    const changes = {};
    if (ipControlUrl !== undefined) changes.ipControlUrl = downloadLink(ipControlUrl);
    if (showSamples !== undefined) {
      check(typeof showSamples === 'boolean', 400, '样例显示状态无效');
      changes.showSamples = showSamples;
    }
    const links = projectLinks === undefined ? {} : projectChanges(projectLinks);
    check(Object.keys(changes).length || Object.keys(links).length, 400, '请提供要保存的设置');
    const saved = await update(env.store, 'catalog', data => {
      Object.assign(data, changes);
      if (projectLinks !== undefined) data.projectLinks = { ...data.projectLinks, ...links };
      return settings(data);
    });
    return json({ ok: true, ...saved });
  }
  if (path === '/api/backup' && method === 'GET') {
    const data = await catalog(env.store);
    return backup({ ...data, ...playlist(data) });
  }
  if (path === '/api/cleanup' && method === 'POST') return cleanup(env);
  if (path === '/api/upload' && method === 'POST') return upload(request, env, url.searchParams);
  const match = path.match(/^\/api\/(books|posts)(?:\/([a-f0-9-]{36}))?$/);
  if (match) return mutate(request, env, match[1], match[2]);
  throw new ApiError(404, '接口不存在');
}

export async function handle(request, env) {
  let response;
  try {
    response = await route(request, env);
  } catch (error) {
    if (error instanceof ApiError) response = json({ error: error.message }, error.status);
    else {
      console.error('Crous API storage error', error.name, error.code ?? '');
      response = json({ error: '数据服务暂时不可用，请稍后重试' }, 500);
    }
  }
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  response.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  response.headers.set('X-Robots-Tag', 'noindex');
  return response;
}
