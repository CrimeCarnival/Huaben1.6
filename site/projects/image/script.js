// Adapted from CrimeCarnival/CrousIMG. All processing stays inside this tab.
'use strict'

const $ = id => document.getElementById(id)
const paperSizes = [
  ["A5",14.8,21],
  ["A4",29.7,21],
  ["A3",29.7,42],
  ["3 寸",5.1,7.6],
  ["5 寸",8.9,12.7],
  ["6 寸",10.2,15.2],
  ["A2",42,59.4],
  ["A1",59.4,84.1],
  ["1 寸",2.5,3.5],
  ["2 寸",3.5,4.5],
  ["7 寸",12.7,17.8],
  ["8 寸",15.2,20.3],
  ["10 寸",20.3,25.4],
  ["12 寸",25.4,30.5],
  ["14 寸",28,35.6],
  ["16 寸",30.5,40.6],
  ["18 寸",35.6,45.7],
  ["20 寸",40.6,50.8],
  ["24 寸",50.8,61],
  ["30 寸",61,76.2],
  ["32 寸",66,81.3],
  ["36 寸",61,91.4]
]
const dimensions = [$('widthInput'), $('heightInput')]
const margins = [...document.querySelectorAll('.margins input')]
const example = { url:'/assets/sunset.webp', turns:0, name:'示例图 · 日落小屋' }
const queue = []
let selected = 0
let previewId = 0
let busy = false
let canDownload = false

function selectSize(index) {
  const [, w, h] = paperSizes[index]
  $('widthInput').value = w
  $('heightInput').value = h
  refresh()
}

for (const [index,[name, w, h]] of paperSizes.entries()) {
  if (index < 6) {
    const button = document.createElement('button')
    button.textContent = name
    button.title = w + ' × ' + h + ' cm'
    button.onclick = () => selectSize(index)
    $('presets').append(button)
  } else {
    $('presetSelect').add(new Option(name + '  ·  ' + w + ' × ' + h + ' cm', index))
  }
}
$('presetSelect').onchange = event => {
  if (event.target.value !== '') selectSize(Number(event.target.value))
}
$('swapButton').onclick = () => {
  const [w, h] = dimensions.map(el => el.value)
  $('widthInput').value = h
  $('heightInput').value = w
  refresh()
}
$('resetButton').onclick = () => {
  $('sync').checked = false
  $('dpiInput').value = 300
  margins.forEach(el => el.value = 0)
  document.querySelector('[value=contain]').checked = true
  selectSize(1)
}
$('controls').oninput = event => {
  const target = event.target
  if (target === $('presetSelect')) return
  if ($('sync').checked && (target === $('sync') || margins.includes(target))) {
    const value = target === $('sync') ? margins[0].value : target.value
    margins.forEach(el => el.value = value)
  }
  refresh()
}

function readOptions() {
  const [w,h] = dimensions.map(el => el.valueAsNumber)
  const dpi = $('dpiInput').valueAsNumber
  const edges = margins.map(el => el.valueAsNumber)
  const preset = paperSizes.findIndex(([,width,height]) => width === w && height === h)
  Array.from($('presets').children).forEach((button,i) => button.setAttribute('aria-pressed', String(i === preset)))
  $('presetSelect').value = preset >= 6 ? String(preset) : ''
  if (!(w > 0 && h > 0)) throw Error('请填写大于 0 的宽度和高度。')
  if (!Number.isInteger(dpi) || dpi < 1 || dpi > 65535) throw Error('DPI 需要是 1 到 65535 的整数。')
  if (!edges.every(value => value >= 0)) throw Error('请填写四边的留白尺寸，最小为 0。')
  const width = Math.round(w * dpi / 2.54)
  const height = Math.round(h * dpi / 2.54)
  if (!width || !height) throw Error('输出小于 1 像素，请增加尺寸或 DPI。')
  if (width * height > 100e6 || Math.max(width,height) > 16384) throw Error('画布过大，请减小打印尺寸或 DPI。')
  const [top,bottom,left,right] = edges.map(value => Math.round(value * dpi / 25.4))
  if (left + right >= width || top + bottom >= height) throw Error('边距超出了纸张范围，请减少留白。')
  const cover = document.querySelector('[name=fit]:checked').value === 'cover'
  return {w,h,dpi,width,height,left,top,availableW:width-left-right,availableH:height-top-bottom,cover}
}

function message(text, error = false) {
  $('notice').textContent = text
  $('notice').classList.toggle('error',error)
}
function toggleButtons() {
  const empty = queue.length === 0
  $('controls').disabled = busy
  for (const id of ['choose','chooseFolder','rotateButton']) $(id).disabled = busy
  $('clearButton').disabled = $('removeButton').disabled = busy || empty
  $('singleButton').disabled = $('exportButton').disabled = busy || empty || !canDownload
}
function selectedItem() {
  return queue[selected] || example
}
function showList() {
  const tray = $('thumbnails')
  $('count').textContent = queue.length
  $('empty').hidden = queue.length > 0
  $('clearButton').hidden = queue.length === 0
  tray.replaceChildren()
  queue.forEach((item,index) => {
    const button = document.createElement('button')
    const img = new Image()
    img.loading = 'lazy'
    img.alt = item.name
    img.src = item.url
    button.title = item.name
    button.onclick = () => {
      if (busy) return
      selected = index
      refresh()
    }
    button.append(img)
    tray.append(button)
  })
  refresh()
}

function addFiles(files) {
  if (busy) return
  const supported = Array.from(files).filter(f => /^image\/(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.type))
  if (!supported.length) return message('请选择 JPEG、PNG、WebP、AVIF、GIF 或 BMP 图片。',true)
  selected = queue.length
  for (const file of supported) {
    // The File object is retained in memory. DOM dataset values are strings.
    queue.push({file,name:file.name,url:URL.createObjectURL(file),turns:0})
  }
  showList()
  if (files.length !== supported.length) message('已忽略 ' + (files.length - supported.length) + ' 个不支持的文件。')
}
for (const [button, input] of [['choose','fileInput'],['chooseFolder','folderInput']]) {
  $(button).onclick = () => $(input).click()
  $(input).onchange = event => {
    addFiles(event.target.files)
    event.target.value = ''
  }
}
if (!('webkitdirectory' in $('folderInput'))) $('chooseFolder').hidden = true
document.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  $('stage').classList.toggle('dragging',!busy)
})
document.addEventListener('dragleave',e => {
  if (!e.relatedTarget) $('stage').classList.remove('dragging')
})
document.addEventListener('drop',e => {
  e.preventDefault()
  $('stage').classList.remove('dragging')
  addFiles(e.dataTransfer.files)
})
$('removeButton').onclick = () => {
  if (!queue.length) return
  URL.revokeObjectURL(queue.splice(selected,1)[0].url)
  selected = Math.max(0,Math.min(selected,queue.length-1))
  showList()
}
$('clearButton').onclick = () => {
  if (!confirm('从列表移除全部图片？本机原图会保留。')) return
  queue.splice(0).forEach(item => URL.revokeObjectURL(item.url))
  selected = 0
  showList()
}
$('rotateButton').onclick = () => {
  const item = selectedItem()
  item.turns = (item.turns + 1) % 4
  refresh()
}

function resizePaper() {
  const width = $('previewImage').width
  const height = $('previewImage').height
  const maxW = $('stage').clientWidth - 76
  const maxH = $('stage').clientHeight - 80
  const scale = Math.min(maxW / width,maxH / height)
  $('paper').style.width = width * scale + 'px'
  $('paper').style.height = height * scale + 'px'
}
new ResizeObserver(resizePaper).observe($('stage'))

async function renderImage(item, config, preview) {
  const image = new Image()
  image.src = item.url
  try { await image.decode() }
  catch { throw Error('无法读取“' + item.name + '”，请移除这张图片后重试。') }
  const {width,height,availableW,availableH,left,top,cover} = config
  const canvas = document.createElement('canvas')
  const factor = preview ? Math.min(1,1440/Math.max(width,height)) : 1
  canvas.width = Math.max(1,Math.round(width*factor))
  canvas.height = Math.max(1,Math.round(height*factor))
  const ctx = canvas.getContext('2d',{alpha:false})
  if (!ctx) throw Error('浏览器暂时无法创建画布，请降低分辨率。')
  ctx.scale(canvas.width/width,canvas.height/height)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0,0,width,height)
  ctx.beginPath()
  ctx.rect(left,top,availableW,availableH)
  ctx.clip()
  const rotated = item.turns % 2
  const scale = (cover ? Math.max : Math.min)(
    availableW / (rotated ? image.height : image.width),
    availableH / (rotated ? image.width : image.height)
  )
  ctx.translate(left + availableW/2, top + availableH/2)
  ctx.rotate(item.turns * Math.PI/2)
  ctx.imageSmoothingQuality = 'high'
  ctx.scale(scale,scale)
  ctx.drawImage(image,-image.width/2,-image.height/2)
  return canvas
}

async function refresh() {
  const id = ++previewId
  const item = selectedItem()
  $('filename').textContent = item.name
  $('filename').title = item.name
  Array.from($('thumbnails').children).forEach((button,i) => {
    button.setAttribute('aria-pressed',String(i === selected))
    button.firstChild.style.transform = 'rotate(' + queue[i].turns * 90 + 'deg)'
    if (i === selected) {
      const tray = $('thumbnails')
      const offset = button.getBoundingClientRect().left - tray.getBoundingClientRect().left
      if (offset < 6 || offset + button.clientWidth > tray.clientWidth - 6) tray.scrollLeft += offset - 8
    }
  })
  canDownload = false
  toggleButtons()
  message('')
  try {
    const config = readOptions()
    const {w,h,width,height,dpi} = config
    $('measureX').textContent = w + ' cm'
    $('measureY').textContent = h + ' cm'
    $('previewDimensions').textContent = width + ' × ' + height + ' px'
    $('summaryText').textContent = width + ' × ' + height + ' px · ' + dpi + ' DPI'
    const canvas = await renderImage(item, config, true)
    if (id !== previewId) return
    canvas.id = 'previewImage'
    canvas.setAttribute('aria-label','排版预览，' + item.name)
    $('previewImage').replaceWith(canvas)
    $('paper').hidden = false
    resizePaper()
    canDownload = true
    toggleButtons()
  } catch (error) {
    if (id !== previewId) return
    $('paper').hidden = true
    for (const key of ['measureX','measureY','previewDimensions','summaryText']) $(key).textContent = ''
    message(error.message,true)
  }
}

// Browser JPEG encoders often default to 96 DPI. Keep the selected print density in APP0.
async function jpeg(canvas,dpi) {
  const data = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.95))
  if (!data) throw Error('浏览器无法导出该尺寸，请降低 DPI 后重试。')
  const header = new Uint8Array(await data.slice(0,20).arrayBuffer())
  if (header[0] !== 255 || header[1] !== 216) throw Error('JPEG 编码失败。')
  const hasJfif = header[2] === 255 && header[3] === 224 && String.fromCharCode(...header.slice(6,11)) === 'JFIF\0'
  const bytes = hasJfif ? header : new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1,1,1,0,0,0,0,0,0])
  bytes[13] = 1
  new DataView(bytes.buffer).setUint16(14,dpi)
  new DataView(bytes.buffer).setUint16(16,dpi)
  return new Blob([bytes,data.slice(hasJfif ? 20 : 2)],{type:'image/jpeg'})
}
function download(blob, name) {
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),30000)
}
async function exportImages(batch) {
  if (busy || !queue.length || !canDownload) return
  busy = true
  toggleButtons()
  const progress = $('progressBar')
  progress.hidden = false
  progress.value = 0
  try {
    const config = readOptions()
    const files = batch ? queue : [selectedItem()]
    if (batch && !window.JSZip) throw Error('压缩组件未载入，请刷新页面后重试。')
    const zip = batch ? new JSZip() : null
    for (const [index,item] of files.entries()) {
      message('正在处理第 ' + (index+1) + ' 张，共 ' + files.length + ' 张')
      const canvas = await renderImage(item,config,false)
      const blob = await jpeg(canvas,config.dpi)
      canvas.width = canvas.height = 0
      const name = item.name.replace(/\.[^.]*$/,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_') || 'image'
      if (batch) zip.file(String(index+1).padStart(3,'0') + '_' + name + '.jpg',blob)
      else download(blob,name + '-Crous.jpg')
      progress.value = (index+1) / files.length * 90
    }
    if (batch) {
      message('正在生成 ZIP 压缩包…')
      const archive = await zip.generateAsync({type:'blob'},info => { progress.value = 90 + info.percent / 10 })
      download(archive,'CrousIMG-' + config.width + 'x' + config.height + '.zip')
    }
    message('已生成 ' + files.length + ' 张图片，已发起下载。')
  } catch (error) { message(error.message,true) }
  finally {
    busy = false
    progress.hidden = true
    toggleButtons()
  }
}
$('singleButton').onclick = () => exportImages(false)
$('exportButton').onclick = () => exportImages(true)
showList()
