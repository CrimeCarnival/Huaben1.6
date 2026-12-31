import {createHash} from 'node:crypto'
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import JSZip from 'jszip'

// Explicit lists keep unrelated site content and local files out of each ZIP.
const tools={
  huaben:{name:'HuaBen',dir:'projects/script/',files:['script.css','script.js']},
  songdown:{name:'SongDown',dir:'projects/audio/',files:['audio.css','audio.js']},
  crousimg:{name:'CrousIMG',dir:'projects/image/',files:['styles.css','script.js'],
    vendor:['jszip.min.js'],licenses:['jszip']},
  library:{name:'CrousLibrary',vendor:['tailwind.min.css','jszip.min.js','jspdf.umd.min.js',
    'epub.min.js','marked.umd.js','purify.min.js'],
    licenses:['tailwindcss','fontawesome-free','jszip','jspdf','epubjs','marked','dompurify','pdfjs-dist']}
}
const read=(path,encoding)=>readFile('dist/'+path,encoding)

// Browsers restrict module imports and fetch() from file://. Load the two
// original PDF.js modules as blobs and serve their binary resources in memory.
function pdfLoader(source,worker,resources){
  const url=code=>URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
  const bytes=file=>Uint8Array.from(atob(resources[file]),c=>c.charCodeAt(0))
  class BinaryResource {
    async fetch({filename}){return bytes(filename)}
  }
  let module
  return async data=>{
    module??=import(url(source))
    const pdfjs=await module
    pdfjs.GlobalWorkerOptions.workerSrc ||= url(worker)
    return pdfjs.getDocument({
      data,isEvalSupported:false,useWorkerFetch:false,
      CMapReaderFactory:class {
        async fetch({name}){return {cMapData:bytes(name+'.bcmap'),isCompressed:true}}
      },
      StandardFontDataFactory:BinaryResource,
      WasmFactory:BinaryResource
    }).promise
  }
}

async function libraryHTML(add){
  const resources={}
  for(const dir of ['cmaps','standard_fonts','wasm']){
    const root='node_modules/pdfjs-dist/'+dir+'/'
    for(const file of (await readdir(root)).sort()){
      if(file.startsWith('LICENSE'))add('licenses/'+dir+'-'+file+'.txt',await readFile(root+file))
      else if(/\.(bcmap|pfb|ttf|wasm)$/.test(file))resources[file]=await readFile(root+file,'base64')
    }
  }
  const pdf=[await read('vendor/pdf.min.mjs','utf8'),await read('vendor/pdf.worker.min.mjs','utf8'),resources]
  add('vendor/pdf-offline.js',`const loadPdf=(${pdfLoader})(...${JSON.stringify(pdf)})`)
  const css='vendor/fontawesome/css/all.min.css'
  // Modern desktop browsers only need the compressed WOFF2 variants.
  const styles=(await read(css,'utf8')).replace(/,url\(\.\.\/webfonts\/[\w.-]+\.ttf\) format\("truetype"\)/g,'')
  add(css,styles)
  const fonts=Array.from(styles.matchAll(/url\(\.\.\/webfonts\/([\w.-]+)\)/g),match=>match[1])
  for(const font of new Set(fonts)){
    const file='vendor/fontawesome/webfonts/'+font
    add(file,await read(file))
  }
  const html=await read('library.html','utf8')
  const loader=/^([ \t]*)async function loadPdf\(data\) \{.*?^\1\}/ms
  if(!loader.test(html))throw Error('请同步更新离线书库的 PDF 加载方式')
  return html.replace(loader,'')
    .replace('</head>','  <script defer src="./vendor/pdf-offline.js"></script>\n</head>')
    .replace(/<img [^>]*src="(https:\/\/[^"]+)" alt="([^"]+)"[^>]*>/g,
      '<a href="$1" target="_blank" rel="noreferrer">联网查看 $2</a>')
}

export async function prepareWebDownloads(){
  const downloads={}
  const notices=(await readdir('dist/licenses')).sort()
  await mkdir('dist/downloads',{recursive:true})
  for(const [slug,{name,dir,files=[],vendor=[],licenses=[]}] of Object.entries(tools)){
    const zip=new JSZip()
    // Stable timestamps keep the checksums reproducible across builds.
    const add=(path,data)=>zip.file(path,data,{date:new Date('1980-01-01T00:00:00Z'),createFolders:false})
    const html=dir?await read(dir+'index.html','utf8'):await libraryHTML(add)
    add('index.html',html.replaceAll('../../assets/','./assets/')
      .replace(/(["(])\/(vendor|assets)\//g,'$1./$2/')
      .replace(/href="\/(#projects)?"/g,'href="https://crous.top/$1"'))
    add('assets/logo.svg',await read('assets/logo.svg'))
    for(const file of files){
      let content=await read(dir+file,'utf8')
      if(content.includes('/assets/sunset.webp')){
        content=content.replaceAll('/assets/sunset.webp','data:image/webp;base64,'+await read('assets/sunset.webp','base64'))
      }
      add(file,content)
    }
    for(const file of vendor)add('vendor/'+file,await read('vendor/'+file))
    for(const file of notices){
      if(licenses.some(pkg=>file.startsWith(pkg+'-')))add('licenses/'+file,await read('licenses/'+file))
    }
    add('README.txt','绘可小屋 · '+name+' 离线版\r\n\r\n请完整解压后，用新版 Chrome 或 Edge 打开 index.html。返回小屋和访问外部网站需要联网。\r\n'+
      (slug==='library'?'本机书库保存在浏览器中，与线上版相互独立。请保留原书和笔记备份。\r\n':''))
    const archive=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'})
    const url='/downloads/'+name+'-web.zip'
    await writeFile('dist'+url,archive)
    downloads[slug]={url,size:archive.length<1048576?Math.ceil(archive.length/1024)+' KiB':(archive.length/1048576).toFixed(1)+' MiB',
      sha256:createHash('sha256').update(archive).digest('hex')}
  }
  return downloads
}
