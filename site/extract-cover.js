import {pathInBook, unpack, readPicture, paintPDF} from './book-media.js'

// Titles and authors are suggestions. Never copy markup or control codes into a form field.
function clean(value) {
  const text = String(value ?? '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim()
  return /^(untitled|unknown|无标题|未命名|null)$/i.test(text) ? '' : text.slice(0, 160)
}

async function thumbnail(file, signal) {
  const image = await readPicture(file, signal)
  const bitmap = await createImageBitmap(image)
  try {
    const scale = Math.min(1, 680 / bitmap.width, 1000 / bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .9))
  } finally { bitmap.close() }
}

async function inspectEpub(file, signal, includeCover) {
  const {default: JSZip} = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  async function xml(path) {
    const raw = await (await unpack(zip.file(path), 1024*1024, signal)).text()
    if (/<!ENTITY/i.test(raw)) throw Error()
    const doc = new DOMParser().parseFromString(raw,'application/xml')
    if (doc.querySelector('parsererror')) throw Error()
    return tag => [...doc.getElementsByTagNameNS('*',tag)]
  }
  const container = await xml('META-INF/container.xml')
  const path = pathInBook('', container('rootfile')[0]?.getAttribute('full-path'))
  const manifest = await xml(path)
  const info = {
    title: clean(manifest('title')[0]?.textContent),
    author: clean(manifest('creator').map(tag => tag.textContent).filter(Boolean).join('、'))
  }
  if (!includeCover) return info

  // EPUB 3 cover-image, EPUB 2 cover meta, then conventional filenames.
  const items = manifest('item')
  const id = manifest('meta').find(tag => tag.getAttribute('name') === 'cover')?.getAttribute('content')
  const list = [
    items.find(item => item.getAttribute('properties')?.split(/\s+/).includes('cover-image')),
    id && items.find(item => item.getAttribute('id') === id),
    items.find(item => /(^|\/)(cover|front|封面)[-_.\d]*\.(?:png|jpe?g|webp|avif|gif)$/i.test(item.getAttribute('href')))
  ]
  const candidates = new Set(list.filter(Boolean).map(item => pathInBook(path, item.getAttribute('href'))))
  // An older publication may point to an XHTML cover instead of the actual image.
  const ref = manifest('reference').find(item => item.getAttribute('type') === 'cover')
  const first = manifest('itemref')[0]?.getAttribute('idref')
  const firstPage = ref || items.find(item => item.getAttribute('id') === first)
  const coverPage = pathInBook(path, firstPage?.getAttribute('href'))
  if (coverPage && /\.(?:x?html?|svg)$/i.test(coverPage)) {
    try {
      const page = await xml(coverPage)
      const img = page('img')[0] || page('image')[0]
      const href = img?.getAttribute('src') || img?.getAttribute('href') || img?.getAttribute('xlink:href')
      if (href) candidates.add(pathInBook(coverPage, href))
    } catch { /* An invalid cover page need not hide bibliographic info. */ }
  }
  for (const name of candidates) {
    signal.throwIfAborted()
    try {
      info.cover = await thumbnail(zip.file(name), signal)
      if (info.cover) break
    } catch { /* Try another internal cover candidate. */ }
  }
  return info
}

async function inspectPdf(file, signal, includeCover) {
  const pdf = await import('pdfjs-dist/build/pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs'
  const task = pdf.getDocument({
    data:await file.arrayBuffer(), isEvalSupported:false, useWasm:false,
    maxImageSize:32_000_000, cMapUrl:'/vendor/cmaps/', cMapPacked:true,
    standardFontDataUrl:'/vendor/standard_fonts/'
  })
  const cancel = () => task.destroy().catch(() => {})
  signal.addEventListener('abort', cancel, { once:true })
  try {
    const doc = await task.promise
    const {info, metadata} = await doc.getMetadata().catch(() => ({}))
    const creator = metadata?.get('dc:creator')
    const result = {
      title: clean(info?.Title) || clean(metadata?.get('dc:title')),
      author: clean(info?.Author) || clean(Array.isArray(creator) ? creator.join('、') : creator)
    }
    if (includeCover) {
      result.cover = await paintPDF(doc, 0, {pageWidth:350, pageHeight:515}, signal).catch(() => null)
    }
    return result
  } finally {
    signal.removeEventListener('abort', cancel)
    await task.destroy()
  }
}

function deadline(cancel, milliseconds) {
  return AbortSignal.any ? AbortSignal.any([cancel, AbortSignal.timeout(milliseconds)]) : cancel
}

export async function inspectBook(file, format, cancel, includeCover=true) {
  const signal = deadline(cancel, 20_000)
  signal.throwIfAborted()
  const result = await (format === 'pdf' ? inspectPdf : inspectEpub)(file, signal, includeCover)
  signal.throwIfAborted()
  const blob = result.cover
  result.cover = blob?.size ? new File([blob], blob.type === 'image/webp' ? 'cover.webp' : 'cover.png', {type:blob.type}) : null
  return result
}

export function isBedLink(value) {
  try {
    const url = new URL(value)
    return url.origin === 'https://cloudflare-imgbed-a5u.pages.dev' && !url.username && !url.password &&
      /^\/file\/.+/.test(url.pathname)
  } catch { return false }
}

export function bedFileName(value) {
  const name = new URL(value).pathname.split('/').at(-1)
  try { return decodeURIComponent(name) } catch { return name }
}

export async function fetchBedBook(value, cancel) {
  if (!isBedLink(value)) throw Error('请粘贴图床的书籍直链。')
  const signal = deadline(cancel, 60_000)
  const response = await fetch(value, {signal, redirect:'error', credentials:'omit', referrerPolicy:'no-referrer'})
  if (!response.ok || !response.body) throw Error('无法读取图床中的书籍。')
  const max = 128 * 1024 * 1024
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    if (Number(response.headers.get('content-length')) > max) throw Error('文件超出 128 MiB。')
    while (true) {
      const { value:chunk, done } = await reader.read()
      if (done) break
      size += chunk.length
      if (size > max) throw Error('文件超出 128 MiB。')
      chunks.push(chunk)
    }
  } finally { await reader.cancel().catch(() => {}) }
  const file = new Blob(chunks)
  const signature = await file.slice(0, 5).text()
  const format = signature.startsWith('%PDF-') ? 'pdf' : signature.startsWith('PK') ? 'epub' : ''
  if (!format) throw Error('图床链接未返回 PDF 或 EPUB 文件。')
  return {file:new File([file], bedFileName(value)), format}
}
