// These are the upload routes in CrimeCarnival/CloudFlare-ImgBed/functions/upload.
// The server, not the browser, holds both the provider session ID and the token.
const origin = 'https://cloudflare-imgbed-a5u.pages.dev';

async function send(env, form, query, signal) {
  const response = await (env.fetch ?? fetch)(origin + '/upload' + query, {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.imgbedToken },
    body: form, redirect: 'error', signal
  });
  if (!response.ok) throw Error('Upload rejected');
  return response.json();
}

function checkedLink(response) {
  const path = (Array.isArray(response) ? response[0] : response)?.src;
  const url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password || !/^\/file\/.+/.test(url.pathname) ||
      url.href.length > 2048) throw Error('Invalid upload location');
  return url.href;
}

export async function sendFile(env, name, type, chunks) {
  const form = new FormData();
  form.set('file', new Blob(chunks, { type }), name);
  return checkedLink(await send(env, form, '', AbortSignal.timeout(18_000)));
}

// One incoming part per function invocation, including the initial and final calls.
// No large Blob or secret-bearing redirect is needed for books up to 128 MiB.
export async function sendBookPart(env, name, type, bytes, part, total, uploadId) {
  const signal = AbortSignal.timeout(22_000);
  const metadata = new FormData();
  metadata.set('originalFileName', name);
  metadata.set('originalFileType', type);
  metadata.set('totalChunks', String(total));
  if (part === 0) {
    const init = await send(env, metadata, '?initChunked=true', signal);
    if (!init.success || !/^[a-zA-Z0-9_-]{1,160}$/.test(init.uploadId ?? '')) throw Error('Invalid session');
    uploadId = init.uploadId;
  }
  if (!uploadId) throw Error('Missing session');
  const body = new FormData();
  for (const [key, value] of metadata) body.set(key, value);
  body.set('file', new Blob([bytes], { type }), name);
  body.set('chunkIndex', String(part));
  body.set('uploadId', uploadId);
  const response = await send(env, body, '?chunked=true', signal);
  if (!response.success || response.uploadId !== uploadId || response.chunkIndex !== part) throw Error('Missing part');
  if (part + 1 < total) return { uploadId };
  metadata.set('uploadId', uploadId);
  return { url: checkedLink(await send(env, metadata, '?chunked=true&merge=true', signal)) };
}
