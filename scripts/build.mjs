import {prepareInstallers} from './installers.mjs'
import {prepareWebDownloads} from './web-downloads.mjs'
import {buildProjectPages} from './project-pages.mjs'
import {build} from 'esbuild'
import {cp,mkdir,writeFile,rm,readdir} from 'node:fs/promises'
import {basename} from 'node:path'
import {tracks} from '../site/tracks.js'

const copy=(from,to)=>cp(from,'dist/'+to,{recursive:true})
await rm('dist',{recursive:true,force:true})
await mkdir('dist/vendor',{recursive:true})
await copy('index.html','index.html')
for(const item of ['assets','projects','admin','admin.css','detail.css','library.html','style.css','theme.js','robots.txt','404.html']){
  await copy('site/'+item,item)
}
await build({
  entryPoints:['site/app.js','site/admin.js','site/detail.js'],
  bundle:true,format:'esm',platform:'browser',target:'es2022',splitting:true,
  chunkNames:'chunks/[name]-[hash]',outdir:'dist',minify:true,legalComments:'eof'
})
const vendor=[
  'dompurify/dist/purify.min.js','tailwindcss/dist/tailwind.min.css',
  'pdfjs-dist/build/pdf.min.mjs','pdfjs-dist/build/pdf.worker.min.mjs','pdfjs-dist/cmaps','pdfjs-dist/standard_fonts',
  'jszip/dist/jszip.min.js','jspdf/dist/jspdf.umd.min.js','epubjs/dist/epub.min.js','marked/lib/marked.umd.js'
]
for(const file of vendor)await copy('node_modules/'+file,'vendor/'+basename(file))
for(const part of ['webfonts','css/all.min.css'])await copy('node_modules/@fortawesome/fontawesome-free/'+part,'vendor/fontawesome/'+part)
await copy('node_modules/@fortawesome/fontawesome-free/svgs/brands/github.svg','assets/github.svg')
for(const name of ['@fontsource/ma-shan-zheng','@fontsource/noto-serif-sc','@fortawesome/fontawesome-free','jszip','jspdf','epubjs','marked','dompurify','tailwindcss','pdfjs-dist','lucide','parse5','page-flip']){
  const path='node_modules/'+name
  for(const filename of await readdir(path)){
    if(/^licen[sc]e/i.test(filename))await copy(path+'/'+filename,'licenses/'+basename(name)+'-'+filename+'.txt')
  }
}
const work=await buildProjectPages({...await prepareInstallers(),...await prepareWebDownloads()})
const pages=[...work,'/','/library','/projects/image/','/projects/script/','/projects/audio/']
await writeFile('dist/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+pages.map(path=>'  <url><loc>https://crous.top'+path+'</loc></url>').join('\n')+'\n</urlset>\n')

// Fail closed if a page or a required local resource was left out of a release.
const {access,readFile}=await import('node:fs/promises')
const {projects}=await import('../site/projects.js')
const html=new Set([...pages,'/admin/','/404.html',...projects.map(p=>p.url).filter(url=>url?.startsWith('/'))])
for(const path of html){
  const file=path.endsWith('/')?path+'index.html':path.endsWith('.html')?path:path+'.html'
  const content=await readFile('dist'+file,'utf8')
  for(const [,link] of content.matchAll(/<(?:link|script|img)\b[^>]*?\b(?:src|href)="([^"]+)"/gi)){
    if(!link.startsWith('/')&&!link.startsWith('.'))continue
    await access('dist'+new URL(link,'https://crous.top'+file).pathname)
  }
}
for(const asset of ['apps.webp','library.webp','ipcontrol.jpg','ipcontrol.mp4','ip-desk.jpg','ip-dusk.jpg','sunset.webp','moon.webp','covers.webp','works.webp','brush.woff2','serif.woff2']){
  await access('dist/assets/'+asset)
}
for(const {file} of tracks){
  await access('dist/assets/music/'+file+'.mp3')
  await access('dist/assets/music/'+file+'.jpg')
}
console.log('Built and checked',html.size,'entry routes in dist/')
