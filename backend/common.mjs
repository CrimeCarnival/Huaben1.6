export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(condition, status, message) {
  if (!condition) throw new ApiError(status, message);
}

export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

export async function readBytes(request, limit) {
  check(Number(request.headers.get('content-length')) <= limit, 413, '请求体过大');
  const chunks = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body) {
      size += chunk.length;
      check(size <= limit, 413, '请求体过大');
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks);
}

export async function readJson(request, limit = 512 * 1024) {
  check(request.headers.get('content-type')?.split(';')[0].trim() === 'application/json', 415, '请发送 JSON');
  const body = await readBytes(request, limit);
  let data;
  try { data = JSON.parse(body.toString()); } catch { throw new ApiError(400, 'JSON 格式错误'); }
  check(data && typeof data === 'object' && !Array.isArray(data), 400, '需要 JSON 对象');
  return data;
}

// The updater may run more than once. Keep network/file side effects outside it.
// Async checks (such as password verification) must run against each new version.
export async function update(store, key, edit) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const entry = await store.getWithMetadata(key, { type: 'json' });
    const data = entry?.data ?? (key === 'catalog' ? { books: [], posts: [], files: {} } : {});
    const result = await edit(data);
    if (key === 'catalog') {
      check(Buffer.byteLength(JSON.stringify(data)) <= 4 * 1024 * 1024, 413, '目录已满，请先备份并精简图文或清理旧文件');
    }
    const condition = entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    if ((await store.setJSON(key, data, condition)).modified) return result;
  }
  throw new ApiError(409, '其他窗口正在写入，请刷新后重试');
}

export async function catalog(store) {
  return await store.get('catalog', { type: 'json' }) ?? { books: [], posts: [], files: {} };
}
