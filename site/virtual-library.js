import './virtual-library.css'
import {createElement, ArrowLeft, BookOpen, LibraryBig, List, Search, ArrowUpRight, ChevronRight, X} from 'lucide'

const formats = {epub:'EPUB',pdf:'PDF',link:'链接',text:'短篇'}
const glyph = shape => createElement(shape,{'aria-hidden':'true','stroke-width':1.65})
const bookKey = el => el.dataset.bookId || el.title
const node = (tag,name,text) => {
  const el = document.createElement(tag)
  if(name) el.className = 'vl-' + name
  if(text != null) el.textContent = text
  return el
}

function hasProgress(book){
  try { return JSON.parse(localStorage.getItem('crous:reader:' + (book.id || book.title)))?.anchor > 0 }
  catch { return false }
}

// Move each real book between its two positions. Unmatched volumes arrive from behind the shelf.
function traverse(room,leave){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches || !room.animate) return
  const ease = 'cubic-bezier(.25,.75,.2,1)'
  const duration = leave ? 450 : 750
  const animations = []
  const play = (target,keys,delay=0) => {
    const motion = target.animate(keys,{
      duration:duration-delay, delay:leave ? 0 : delay, fill:'both',
      direction:leave ? 'reverse' : 'normal', easing:leave ? 'ease-out' : ease
    })
    animations.push(motion)
    return motion
  }
  const origins = new Map()
  for(const el of document.querySelectorAll('#volumes .volume')){
    const rect = el.getBoundingClientRect()
    if(rect.bottom > 0 && rect.top < innerHeight) origins.set(bookKey(el),rect)
  }
  const backdrop = play(room.querySelector('.vl-scene'),[
    {opacity:0,transform:'scale(.96)'},{opacity:1,offset:.65},{opacity:1,transform:'scale(1.025)'}
  ])
  play(room.querySelector('.vl-head'),[{opacity:0,transform:'translateY(-20px)'},{opacity:1,transform:'none'}],100)
  if(room.querySelector('.vl-index, .vl-empty')){
    play(room.querySelector('.vl-stacks'),[{opacity:0},{opacity:1}])
  }else{
    const rows = [...room.querySelectorAll('.vl-row')].filter(row=>{
      const rect = row.getBoundingClientRect()
      return rect.bottom >= 0 && rect.top <= innerHeight
    })
    const books = rows.flatMap(row=>[...row.querySelectorAll('.vl-slot')])
    const destinations = books.map(el=>el.getBoundingClientRect())
    for(const row of rows){
      play(row.querySelector('.vl-furniture'),[{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'none'}])
    }
    books.forEach((el,i)=>{
      const rect = destinations[i]
      const source = origins.get(bookKey(el.querySelector('.volume')))
      if(!source){
        play(el,[{transform:'translateY(30px) scale(.75)',opacity:0},{transform:'none',opacity:1}],Math.min(i*16,115))
        return
      }
      const dx = source.x-rect.x, dy = source.y-rect.y, scale = source.width/rect.width
      const frames = [{transform:`translate(${dx}px,${dy}px) scale(${scale})`}]
      // When a single row wraps, drop the trailing books first so they clear the first row.
      if(dx>40 && dy<-60) frames.push({offset:.4,transform:`translate(${dx*.94}px,${dy*.22}px) scale(${scale})`})
      play(el,[...frames,{transform:'none'}])
      play(el.querySelector('.vl-label'),[{opacity:0},{opacity:1}],200)
    })
  }
  return {finished:backdrop.finished, cancel:()=>animations.forEach(m=>m.cancel())}
}

function shelfCount(total){
  if(innerWidth<560) return 2
  if(total<=6 || innerWidth<815) return 3
  if(total<=8 || innerWidth<1050) return 4
  return innerWidth<1290 || total<=10 ? 5 : 6
}

let current

export function openLibrary({books, makeBook, openBook, origin}){
  if(current) return
  const room = current = node('dialog','room')
  room.setAttribute('aria-labelledby','vl-title')
  room.innerHTML = `
    <div class="vl-scene" aria-hidden="true"><div class="vl-dust"></div></div>
    <div class="vl-scroll">
      <header class="vl-head">
        <div class="vl-header">
          <button type="button" class="vl-back" aria-label="返回小屋" autofocus>返回小屋</button>
          <div class="vl-title">
            <div class="vl-ornament" aria-hidden="true"></div>
            <h2 id="vl-title">林间图书馆</h2>
          </div>
          <button type="button" class="vl-view"></button>
        </div>
        <div class="vl-toolbar">
          <nav class="vl-filters" aria-label="筛选藏书"></nav>
          <div class="vl-search">
            <input type="search" placeholder="搜索书名、作者" aria-label="搜索书名、作者" autocomplete="off">
            <button class="vl-clear" type="button" aria-label="清空搜索" hidden></button>
          </div>
        </div>
      </header>
      <div class="vl-stacks"></div>
      <p class="vl-status" role="status"></p>
    </div>`
  const find = cls => room.querySelector('.vl-'+cls)
  const scroll = find('scroll'), head = find('head'), stages = find('stacks')
  const input = find('search').querySelector('input'), clear = find('clear')
  const view = find('view'), back = find('back'), filters = find('filters')
  const lifecycle = new AbortController(), {signal} = lifecycle
  // Reuse the already visible home landscape while the interior is loading.
  const scene = find('scene')
  const panorama = node('img','panorama')
  panorama.alt = ''
  panorama.onload = () => panorama.classList.add('vl-ready')
  panorama.src = '/assets/library.webp'
  scene.style.backgroundImage = document.documentElement.classList.contains('dark') ?
    'url(/assets/moon.webp)' : 'url(/assets/sunset.webp)'
  scene.prepend(panorama)
  find('ornament').append(glyph(BookOpen))
  back.prepend(glyph(ArrowLeft))
  find('search').prepend(glyph(Search))
  clear.append(glyph(X))
  for(let n=0;n<24;n++){
    const dust = node('i')
    dust.style.cssText = 'left:'+Math.random()*100+'%;top:'+Math.random()*100+'%;animation-delay:-'+16*Math.random()+'s'
    find('dust').append(dust)
  }
  let columns = shelfCount(books.length), layout = 'shelf', filter = 'all', closing = false
  const kinds = Object.keys(formats).filter(f=>books.some(b=>b.format===f))
  const categories = [['all','全部'],['reading','在读']]
  if(kinds.length>1) categories.push(...kinds.map(f=>[f,formats[f]]))
  for(const [id,label] of categories){
    const button = node('button','filter',label)
    button.dataset.kind = id
    if(id==='all') button.append(node('span','count',books.length))
    button.onclick = () => { filter = id; render() }
    filters.append(button)
  }
  const bookView = (book,inList) => {
    const volume = makeBook(book)
    const ribbon = node('span','ribbon')
    ribbon.hidden = !hasProgress(book)
    volume.querySelector('.book').append(ribbon)
    volume.onclick = async () => {
      await openBook(book)
      // The reader removes itself on close. Listen there, keeping the shelf and focus intact.
      document.querySelector('dialog.cr-reader[open]')?.addEventListener('close',()=>{
        ribbon.hidden = !hasProgress(book)
        if(filter==='reading' && ribbon.hidden){
          const position = scroll.scrollTop
          render()
          scroll.scrollTop = position
          filters.querySelector('[aria-pressed="true"]').focus({preventScroll:true})
        }
      },{once:true,signal})
    }
    if(inList){
      const row = node('button','record')
      const thumbnail = node('span','thumb')
      thumbnail.classList.add('volume')
      thumbnail.append(...volume.childNodes)
      const info = node('span','details')
      info.append(node('strong','name',book.title),node('span','author',book.author || book.subtitle || ''))
      row.append(thumbnail,info,node('span','format',formats[book.format]),glyph(book.format==='link'?ArrowUpRight:ChevronRight))
      row.onclick = volume.onclick
      return row
    }
    const slot = node('div','slot')
    const label = node('span','label',book.title)
    label.setAttribute('aria-hidden','true')
    volume.append(label)
    slot.append(volume)
    return slot
  }
  function render(){
    const list = layout==='index'
    clear.hidden = !input.value
    view.replaceChildren(glyph(list?LibraryBig:List),list?'书架':'目录')
    view.setAttribute('aria-label',list?'切换至书架':'切换至目录')
    for(const button of filters.children){
      button.setAttribute('aria-pressed',String(button.dataset.kind===filter))
    }
    const query = input.value.trim().toLocaleLowerCase()
    const items = books.filter(book => {
      if(filter==='reading' ? !hasProgress(book) : filter!=='all' && filter!==book.format) return false
      return !query || [book.title,book.author,book.subtitle].join(' ').toLocaleLowerCase().includes(query)
    })
    const fragment = document.createDocumentFragment()
    if(!items.length){
      const empty = node('div','empty')
      empty.append(glyph(BookOpen),node('p','',!books.length?'书架暂时空着':filter==='reading'&&!query?'翻过几页书，就能在这里接着读。':'没有找到匹配的书籍'))
      if(books.length){
        const reset = node('button','reset','查看全部书籍')
        reset.onclick = () => { filter='all'; input.value=''; render(); filters.firstChild.focus() }
        empty.append(reset)
      }
      fragment.append(empty)
    }else if(list){
      const index = node('div','index')
      for(const book of items) index.append(bookView(book,true))
      fragment.append(index)
    }else{
      for(let i=0;i<items.length;i+=columns){
        const row = node('div','row')
        const shelf = node('div','furniture')
        shelf.setAttribute('aria-hidden','true')
        shelf.append(node('div','wall'),node('div','board'))
        row.append(shelf)
        for(const book of items.slice(i,i+columns)) row.append(bookView(book,false))
        fragment.append(row)
      }
    }
    scroll.style.setProperty('--vl-columns',columns)
    stages.replaceChildren(fragment)
    find('status').textContent = '共 '+items.length+' 本书'
    scroll.scrollTop = 0
  }
  view.onclick = () => {layout=layout==='shelf'?'index':'shelf'; render()}
  input.oninput = render
  input.onkeydown = e => {
    if(e.key==='Enter'&&!e.isComposing) stages.querySelector('button')?.click()
  }
  clear.onclick = () => {input.value=''; render(); input.focus()}
  scroll.onscroll = () => head.classList.toggle('vl-pinned',scroll.scrollTop>8)
  window.addEventListener('resize',()=>{
    const n = shelfCount(books.length)
    if(n!==columns){columns=n; render()}
  },{signal})

  function dispose(){
    lifecycle.abort()
    room.close()
    room.remove()
    current = null
    origin?.focus({preventScroll:true})
  }
  function finish(){
    if(closing) return
    closing = true
    room.classList.add('vl-leaving')
    arrival?.cancel()
    const motion = traverse(room,true)
    if(motion) motion.finished.then(dispose,dispose)
    else dispose()
  }
  function leave(){
    if(history.state?.inCrousLibrary) history.back()
    else finish()
  }
  room.oncancel = event => {event.preventDefault();leave()}
  back.onclick = leave
  room.onkeydown = e => {
    if((e.metaKey || e.ctrlKey)&&e.key.toLowerCase()==='k'){ e.preventDefault();input.focus() }
  }
  const mark = () => {
    try { history.pushState({inCrousLibrary:true},'',location.href) }
    catch { /* Some embedded readers restrict history. The return button still works. */ }
  }
  window.addEventListener('popstate',()=>{
    const open = document.querySelector('dialog.cr-reader[open], #panel[open]')
    if(open){
      // Let a browser back gesture dismiss the top book before leaving the room.
      open.querySelector('.cr-back, .close')?.click()
      mark()
    }else finish()
  },{signal})
  render()
  document.body.append(room)
  room.showModal()
  const homeBook = document.querySelector('#volumes .volume')
  if(homeBook){
    const match = [...stages.querySelectorAll('.volume')].find(el=>bookKey(el)===bookKey(homeBook))
    const row = match?.closest('.vl-row')
    if(row && row.getBoundingClientRect().bottom > innerHeight) scroll.scrollTop = row.offsetTop
  }
  mark()
  const arrival = traverse(room,false)
  arrival?.finished.then(arrival.cancel,()=>{})
}
