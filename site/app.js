import {
  createElement, Search,Moon,Sun,Menu,BookOpen,ArrowUpRight,Play,Pause,SkipForward,ChevronDown,LibraryBig,
  FolderOpen,ArrowRight,ChevronLeft,ChevronRight,Blocks,Feather,ArrowUp,X,Download
} from 'lucide'
import { setupHero } from './hero-depth.js'
import { setupRadio } from './radio.js'
import { samples, notes } from './samples.js'
import { openLibrary } from './virtual-library.js'
import { projects } from './projects.js'
import { sfxEntry } from './sfxhome/entry.js'

const $ = s => document.querySelector(s)
const $$ = s => Array.from(document.querySelectorAll(s))
const el = (tag,cls,text) => {
  const n = document.createElement(tag)
  if(cls) n.className = cls
  if(text != null) n.textContent = text
  return n
}
const icon = i => createElement(i,{'aria-hidden':'true','stroke-width':1.8})
const icons = { Search,Moon,Sun,Menu,BookOpen,ArrowUpRight,Play,Pause,SkipForward,ChevronDown,LibraryBig,FolderOpen,
  ArrowRight,ChevronLeft,ChevronRight,Blocks,Feather,ArrowUp,X }
for(const node of $$('[data-icon]')) node.replaceWith(icon(icons[node.dataset.icon]))

const root = document.documentElement
const lightScene = setupHero($('#home'))
function themeLabel(){
  const label = root.classList.contains('dark') ? '切换暮色' : '切换夜景'
  $('#theme').setAttribute('aria-label',label)
  $('#theme').title = label
}
themeLabel()
$('#theme').onclick = () => {
  const night = root.classList.toggle('dark')
  themeLabel()
  lightScene(night)
  try{localStorage.setItem('crous-night',night ? 'yes' : 'no')}catch{}
}
const menu = $('#menu')
function showNav(open){
  menu.setAttribute('aria-expanded',String(open))
  $('#navigation').classList.toggle('open',open)
}
menu.onclick = () => showNav(menu.getAttribute('aria-expanded') !== 'true')
document.addEventListener('click', e => {if(!menu.contains(e.target)) showNav(false)})
document.addEventListener('keydown', e => {
  if(e.key==='Escape') showNav(false)
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!$('dialog[open]')){
    e.preventDefault()
    search('all')
  }
})
const timeFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const clock = () => $('#clock').textContent = timeFormat.format(new Date())
clock()
setInterval(clock,15000)
const panel=$('#panel'), body=$('#panel-body')
const groups={books:'全部书籍',projects:'我的项目',posts:'全部图文',all:'搜索小屋'}
let books=[],posts=[],shelfPage=0,perPage,reading,waiting=true
function pop(title,cls=''){
  body.className=cls
  const head=el('h2','',title)
  head.id='panel-title'
  body.replaceChildren(head)
  if(!panel.open) panel.showModal()
  panel.scrollTop=0
  return head
}
function close(){reading?.abort();panel.close()}
$('.close').onclick=close
panel.oncancel=()=>reading?.abort()
panel.onclose=()=>{
  if(location.hash.startsWith('#note/')) history.replaceState(null,'','#notes')
}
panel.onclick=e=>{if(e.target===panel) close()}
function urlButton(title,url,cls='pill'){
  const a=el('a',cls,title)
  a.href=url
  if(/^https:/.test(url)) {a.target='_blank';a.rel='noopener noreferrer'}
  a.append(icon(url[0]==='/'?ArrowRight:ArrowUpRight))
  return a
}
function photo(index){
  const frame=el('span','photo photo-'+index)
  const desktop=index>=7
  const tile=desktop?index-7:index
  if(desktop)frame.classList.add('desktop-art')
  frame.style.setProperty('--hx',(tile%2)*100+'%')
  frame.style.setProperty('--hy',Math.floor(tile/2)*(desktop?100:50)+'%')
  frame.setAttribute('aria-hidden','true')
  if(index===6) frame.append(el('span','clip-time','▶  00:32'))
  return frame
}
function picture(src,alt,onError,loading='lazy'){
  const img=el('img')
  img.alt=alt
  img.referrerPolicy='no-referrer'
  img.loading=loading
  img.onerror=()=>{img.remove();onError?.()}
  img.src=src
  return img
}
const coverRatios=new WeakMap()
function makeBook(b){
  const item=el('button','volume')
  item.dataset.bookId=b.id
  item.setAttribute('aria-label','打开《'+b.title+'》')
  item.title=b.title+(b.author?' · '+b.author:'')
  const shape=el('span','book'),cover=el('span','cover')
  shape.setAttribute('aria-hidden','true')
  function fallback(){
    const hue=(b.title.charCodeAt(0)*37)%360
    cover.replaceChildren()
    cover.classList.add('fallback')
    cover.style.setProperty('--hue',hue)
  }
  if(b.cover || samples.includes(b)){
    const img=picture(b.cover||'/assets/covers.webp','',fallback,b.cover?'lazy':'eager')
    cover.append(img)
    if(b.cover){
      // Fit the physical book to its image, keeping the slot and the shelf fixed.
      const fit=()=>{
        if(img.naturalHeight) coverRatios.set(b,img.naturalWidth/img.naturalHeight)
        if(coverRatios.has(b)) shape.style.setProperty('--cover-ratio',coverRatios.get(b))
      }
      img.onload=fit
      fit()
    }else{
      img.className='art'
      img.style.setProperty('--x',b.art%3*50+'%')
      img.style.setProperty('--y',Math.floor(b.art/3)*100+'%')
      const copy=el('span','sample-copy')
      const subtitle=el('small','sample-subtitle',b.subtitle)
      copy.dataset.art=b.art
      subtitle.lang='en'
      copy.append(el('b','sample-title',b.title),subtitle)
      cover.append(copy)
    }
  }else fallback()
  shape.append(el('span','back'),el('span','spine'),el('span','edges'),cover)
  item.append(shape)
  item.onclick=()=>openBook(b)
  return item
}
function renderShelf(){
  const list=$('#volumes')
  if(waiting){
    list.replaceChildren(...Array.from({length:perPage},()=>el('span','skeleton')))
    return
  }
  const count=Math.max(1,Math.ceil(books.length/perPage))
  shelfPage=(shelfPage+count)%count
  list.replaceChildren(...books.slice(perPage*shelfPage,perPage*(shelfPage+1)).map(makeBook))
  if(!books.length) list.append(el('p','empty','书架暂时空着，欢迎去本地书库读一本自己的书。'))
  $$('.turn').forEach(btn=>btn.hidden=count===1)
}
function sizeShelf(){
  const n=window.innerWidth<=620?3:window.innerWidth<=900?4:6
  if(n!==perPage){
    perPage=n
    shelfPage=0
    renderShelf()
  }
}
$('.before').onclick=()=>{shelfPage--;renderShelf()}
$('.after').onclick=()=>{shelfPage++;renderShelf()}
window.addEventListener('resize',sizeShelf)
let swipeX
$('.shelf').addEventListener('touchstart',e=>swipeX=e.touches[0].clientX,{passive:true})
$('.shelf').addEventListener('touchend',e=>{
  const dx=e.changedTouches[0].clientX-swipeX
  if(Math.abs(dx)>50) (dx>0?$('.before'):$('.after')).click()
},{passive:true})

async function readBinary(url,signal,notify){
  const local=url.startsWith('/api/files/')
  const get=async path=>{
    const response=await fetch(path,{signal,referrerPolicy:'no-referrer',credentials:local?'same-origin':'omit'})
    if(!response.ok) throw Error('无法获取书籍')
    return response
  }
  if(!local){
    const response=await get(url)
    const max=128*1024*1024
    const reader=response.body.getReader()
    let size=0
    const chunks=[]
    while(true){
      const {done,value}=await reader.read()
      if(done) break
      size+=value.length
      if(size>max){await reader.cancel();throw Error('文件超过 128 MiB')}
      chunks.push(value)
      notify((size/1048576).toFixed(1)+' MiB')
    }
    const buffer=await new Blob(chunks).arrayBuffer()
    const header=new TextDecoder().decode(buffer.slice(0,5))
    if(!/^(%PDF-|PK)/.test(header)) throw Error('链接没有返回书籍文件')
    return buffer
  }
  const {size,total}=await (await get(url+'?meta=1')).json()
  const bytes=new Uint8Array(size)
  let offset=0
  for(let n=0;n<total;n++){
    const data=new Uint8Array(await (await get(url+'?part='+n)).arrayBuffer())
    bytes.set(data,offset)
    offset+=data.length
    notify(Math.round(offset/size*100)+'%')
  }
  if(offset!==size) throw Error('下载不完整')
  return bytes.buffer
}
async function openBook(book){
  const {format,url,title,author,description}=book
  if(format==='link'){
    pop(title)
    body.append(el('p','by',author||'外部阅读'),el('p','description',description),urlButton('前往阅读',url))
    return
  }
  reading?.abort()
  const current=reading=new AbortController()
  const signal=current.signal
  pop(title)
  const progress=el('p','by','正在打开…')
  body.append(progress,el('p','description',description))
  try{
    const [{openReader},bytes]=await Promise.all([
      import('./reader.js'),
      url ? readBinary(url,signal,t=>progress.textContent='正在读取书籍 · '+t) : undefined
    ])
    if(signal.aborted) return
    reading=null
    panel.close()
    await openReader({...book,bytes})
  }catch(error){
    if(signal.aborted) return
    pop(title)
    body.append(el('p','description','暂时无法读取这本书。请检查网络连接，外部文件还需允许跨域读取。'))
    if(url?.startsWith('https:')) body.append(urlButton('打开原链接',url))
    const retry=el('button','pill','重试')
    retry.onclick=()=>openBook(book)
    body.append(retry)
  }
}
function fengshaCard(p){
  const card=el('article','work work-fengsha')
  const art=picture(p.detail+'assets/art-04.webp','')
  art.className='fengsha-scene'
  const copy=el('div','fengsha-copy')
  const title=el('h3')
  const label=p.title+' · '+p.name
  title.append(picture(p.detail+'assets/title.png',label,()=>{title.textContent=label}))
  const action=el('div','fengsha-action')
  const launch=urlButton('进入官网',p.detail,'launch')
  launch.setAttribute('aria-label','进入《'+label+'》官网')
  action.append(launch,el('span','',p.platform))
  copy.append(title,el('p','',p.desc),action)
  card.append(art,copy)
  return card
}
function renderWorks(group='all'){
  $('#works').replaceChildren(...projects.filter(p=>group==='all'||group===p.group).map(p=>{
    if(p.slug==='fengsha') return fengshaCard(p)
    if(p.slug==='sfxhome') return sfxEntry
    const card=el('article','work work-'+p.art)
    const picture=photo(p.art)
    const content=el('div','work-info')
    const header=el('div','work-head')
    header.append(el('h3','',p.title),el('span','',p.name))
    const row=el('div','work-links')
    const launch=urlButton('查看详情',p.detail,'launch')
    launch.setAttribute('aria-label','查看'+p.name+'详情')
    row.append(launch)
    if(p.slug==='ipcontrol'){
      const download=el('a','source download', '下载 v'+p.version)
      download.href=p.detail+'#downloads'
      download.setAttribute('aria-label','下载 IPControl v'+p.version+'，选择 Windows 或 Mac 版本')
      download.prepend(icon(Download))
      row.append(download)
    }else if(p.url) row.append(urlButton(p.action,p.url,'source'))
    else row.append(el('small','platform',p.platform))
    content.append(header,el('p','',p.desc),row)
    card.append(picture,content)
    return card
  }))
}
for(const filter of $$('[data-group]')) filter.onclick=()=>{
  for(const item of $$('[data-group]')) item.setAttribute('aria-pressed',String(item===filter))
  renderWorks(filter.dataset.group)
}
function renderPosts(){
  const journal=$('#journal')
  journal.replaceChildren(...posts.slice(0,4).map(post=>{
    const item=el('button','entry')
    if(post.cover) item.append(picture(post.cover,''))
    else if(post.art!=null) item.append(photo(post.art))
    item.append(el('span','category',post.category||'图文'),el('strong','',post.title))
    if(post.createdAt) item.append(el('time','',post.createdAt.slice(0,10)))
    item.append(icon(ArrowUpRight))
    item.onclick=()=>showPost(post)
    return item
  }))
  if(!posts.length) journal.append(el('p','empty','暂时还没有公开的随手记。'))
}
async function showPost(post){
  pop(post.title,'post')
  const article=el('article')
  const meta=el('p','by',[post.category,post.createdAt?.slice(0,10)].filter(Boolean).join(' · '))
  if(post.id){
    const hash='#note/'+post.id
    if(location.hash!==hash)history.pushState(null,'',hash)
    const copy=el('button','share','复制文章链接')
    copy.onclick=async()=>{
      try{
        await navigator.clipboard.writeText(location.href)
        copy.textContent='链接已复制'
      }catch{
        prompt('复制文章链接',location.href)
      }
    }
    meta.append(copy)
  }
  body.append(meta)
  if(post.cover) body.append(picture(post.cover,post.title))
  else if(post.art!=null) body.append(photo(post.art))
  body.append(article)
  article.textContent=post.content
  const {markdown}=await import('./markdown.js')
  article.replaceChildren(markdown(post.content))
}
function followNote(){
  if(!location.hash.startsWith('#note/')){
    if(panel.open && body.classList.contains('post'))close()
    return
  }
  const post=posts.find(p=>p.id===location.hash.slice(6))
  if(post)showPost(post)
  else if(!waiting){
    pop('没有找到这篇随手记')
    body.append(el('p','description','文章可能已经下架。'))
  }
}
window.addEventListener('hashchange',followNote)
function search(type){
  pop(groups[type],'browse')
  const input=el('input')
  input.type='search'
  input.placeholder=type==='books'?'搜索书名或作者':type==='posts'?'搜索标题、分类或正文':'搜索书籍、项目、随手记'
  input.setAttribute('aria-label',input.placeholder)
  const results=el('div','results')
  body.append(input,results)
  input.focus()
  function draw(){
    const q=input.value.trim().toLowerCase()
    results.replaceChildren()
    for(const [key,list] of Object.entries({books,projects,posts})){
      if(type!=='all'&&key!==type) continue
      const matched=list.filter(v=>[v.title,v.author,v.category,v.content,v.name,v.desc,v.description,v.keywords].join(' ').toLowerCase().includes(q))
      if(!matched.length) continue
      results.append(el('h3','',groups[key]+' · '+matched.length))
      for(const v of matched){
        const row=el('button','result')
        row.append(el('span','',v.title),el('small','',v.author||v.category||v.name||v.format?.toUpperCase()),icon(ArrowRight))
        row.onclick=()=>{
          if(key==='projects') location.assign(v.detail)
          else if(key==='books') openBook(v)
          else showPost(v)
        }
        results.append(row)
      }
    }
    if(!results.childElementCount) results.append(el('p','empty','没有找到相关内容'))
  }
  input.oninput=draw
  input.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click()}
  draw()
}
const enterLibrary=$('[data-search="books"]')
$$('[data-search]').forEach(btn=>btn.onclick=()=>btn===enterLibrary
  ?openLibrary({books,makeBook,openBook,origin:btn}):search(btn.dataset.search))
function display({books:cloudBooks=[],posts:cloudPosts=[],showSamples=true,music}={}){
  books=showSamples?[...cloudBooks,...samples]:cloudBooks
  posts=showSamples?[...cloudPosts,...notes]:cloudPosts
  waiting=false
  enterLibrary.disabled=false
  renderShelf()
  renderPosts()
  setupRadio($('#radio'),music)
  followNote()
}
// Reserve the shelf height without showing samples the owner may have hidden.
async function refresh(){
  const notice=$('#notice')
  notice.hidden=true
  waiting=true
  enterLibrary.disabled=true
  sizeShelf()
  renderShelf()
  $$('.turn').forEach(b=>b.hidden=true)
  try{
    const response=await fetch('/api/content',{cache:'no-store',signal:AbortSignal.timeout(12000)})
    if(!response.ok)throw Error()
    display(await response.json())
  }catch{
    waiting=false
    notice.hidden=false
    const retry=el('button','','重新加载')
    retry.onclick=refresh
    notice.replaceChildren('暂时无法同步书架与图文。',retry)
    $('#volumes').replaceChildren(el('p','empty','书架暂时离线，可以先去本地书库阅读。'))
    $('#journal').replaceChildren(el('p','empty','图文暂时无法加载。'))
  }
}
renderWorks()
refresh()
if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){
      root.classList.remove('defer-photos')
      observer.disconnect()
    }
  },{rootMargin:'240px'})
  root.classList.add('defer-photos')
  observer.observe($('#works'))
  observer.observe($('#notes'))
}
