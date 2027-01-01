const $=s=>document.querySelector(s)
const slug=document.body.dataset.slug
const defaultBvid='BV1Jc2uz4Eiw'
function choose(selector,update){
  const buttons=[...$(selector).querySelectorAll('button')]
  buttons.forEach((button,i)=>button.onclick=()=>{
    for(const other of buttons) other.setAttribute('aria-pressed',String(button===other))
    update(i,button.textContent)
  })
  buttons[0].click()
}

async function publishing(){
  const link=$('#download[data-configurable]')
  if(!link)return
  let settings={}
  try{
    const res=await fetch('/api/content',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    if(res.ok)settings=await res.json()
  }catch{ /* Keep the static download and video defaults when offline. */ }
  const {projectLinks={},ipControlUrl}=settings
  const download=slug==='ipcontrol'?ipControlUrl:projectLinks[slug]
  if(/^https:\/\//.test(download)){
    link.href=download
    link.removeAttribute('download')
    link.target='_blank'
    link.rel='noopener noreferrer'
    link.hidden=false
    $('#try').className='jump'
    for(const info of document.querySelectorAll('#checksum, #availability, #download .package-size, [data-windows-info]'))info.hidden=true
  }
  if(slug==='ipcontrol')film(projectLinks.bilibili||defaultBvid)
}
function film(bvid){
  const video=$('#film'),container=$('#b-player'),status=$('#film-status')
  const hasBili=/^BV[0-9A-Za-z]{10}$/.test(bvid)
  let external=false
  function switchTo(bili,at=0,autoplay=false){
    external=bili
    status.textContent=''
    $('#bili').setAttribute('aria-pressed',String(bili))
    $('#local').setAttribute('aria-pressed',String(!bili))
    video.hidden=bili
    container.hidden=!bili
    container.replaceChildren()
    if(bili){
      video.pause()
      const frame=document.createElement('iframe')
      frame.title='B 站 · IPControl 宣传片'
      frame.src='https://player.bilibili.com/player.html?bvid='+bvid+'&page=1&high_quality=1&danmaku=0&autoplay='+Number(autoplay)+'&t='+at
      frame.allowFullscreen=true
      frame.allow='fullscreen; picture-in-picture; autoplay'
      frame.loading='lazy'
      frame.referrerPolicy='strict-origin'
      container.append(frame)
    }else{
      if(video.error)video.load()
      if(autoplay){
        video.currentTime=at
        video.play().catch(()=>{})
      }
    }
  }
  if(hasBili){
    $('#sources').hidden=false
    $('#watch').href='https://www.bilibili.com/video/'+bvid+'/'
    $('#bili').onclick=()=>{if(!external)switchTo(true)}
    $('#local').onclick=()=>{if(external||video.error)switchTo(false)}
    video.onerror=()=>{
      if(external||video.error?.code===MediaError.MEDIA_ERR_ABORTED)return
      switchTo(true,Math.floor(video.currentTime))
      status.textContent='本站视频暂时无法播放，已切换到 B 站。点「本站播放」可重试。'
    }
    // A visitor may have started playback before the settings request completed.
    if(video.error)video.onerror()
  }
  document.querySelectorAll('[data-jump]').forEach(el=>el.onclick=()=>switchTo(external,+el.dataset.jump,true))
}
if(slug==='ipcontrol')film('')
publishing()

function trackpad(){
  const pad=$('.track'),cursor=$('.track svg'),label=$('output')
  let x=32,y=48,last,tap=0
  function move(dx,dy){
    x=Math.max(1,Math.min(93,x+dx))
    y=Math.max(1,Math.min(87,y+dy))
    cursor.style.left=x+'%'
    cursor.style.top=y+'%'
    label.textContent=Math.round(x)+'% × '+Math.round(y)+'%'
  }
  function select(){
    label.textContent='已选中位置'
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      cursor.animate([{transform:'scale(.6)'},{transform:'scale(1)'}],{duration:300})
  }
  pad.onpointerdown=e=>{
    pad.setPointerCapture(e.pointerId)
    last={x:e.clientX,y:e.clientY,moved:0}
  }
  pad.onpointermove=e=>{
    if(!last)return
    const dx=e.clientX-last.x,dy=e.clientY-last.y
    move(dx*130/pad.clientWidth,dy*130/pad.clientHeight)
    last={x:e.clientX,y:e.clientY,moved:last.moved+Math.hypot(dx,dy)}
  }
  pad.onpointerup=()=>{
    const now=performance.now()
    if(last&&last.moved<8){
      if(tap&&now-tap<420){select();tap=0}else tap=now
    }
    last=null
  }
  pad.onpointercancel=()=>last=null
  pad.onkeydown=e=>{
    const dir={ArrowLeft:[-4,0],ArrowRight:[4,0],ArrowDown:[0,4],ArrowUp:[0,-4]}[e.key]
    if(dir){e.preventDefault();move(...dir)}
    if(e.key==='Enter')select()
  }
}

switch(slug){
  case 'remote-control':trackpad();break
  case 'league-cooldown':{
    const a=$('#cool'),b=$('#haste')
    a.oninput=b.oninput=()=>{
      a.previousElementSibling.textContent=a.value+' 秒'
      b.previousElementSibling.textContent=b.value
      $('#seconds').firstChild.textContent=(a.value/(1+b.value/100)).toFixed(2)
    }
    break
  }
  case 'ysmpro':choose('#roles',(i,role)=>document.querySelectorAll('.lines p').forEach(p=>p.hidden=i!==0&&p.firstChild.textContent!==role));break
  case 'crousimg':choose('#sizes',i=>{
    const sheet=$('.sheet'),w=i?35:25,h=i?49:35
    const count=Math.floor(152/w)*Math.floor(102/h)
    sheet.style.gridTemplateColumns='repeat('+Math.floor(152/w)+','+(w/152*100)+'%)'
    sheet.style.gridAutoRows=(h/102*100)+'%'
    sheet.replaceChildren(...Array.from({length:count},()=>document.createElement('i')))
    $('output').textContent='横向排列，每张相纸可放 '+count+' 张'
  });break
  case 'huaben':choose('#colors',i=>$('.paper').classList.toggle('cool',!!i));break
  case 'songdown':choose('#channels',i=>{
    const t=$('#length')
    t.oninput=()=>{
      $('.time b').textContent=t.value+' 秒'
      $('#weight').textContent=((t.value*44100*2*(2-i)+44)/1048576).toFixed(2)+' MiB'
    }
    t.oninput()
  });break
  case 'library':choose('#paper',i=>$('.paper').classList.toggle('night',!!i));break
  case 'unread':$('.envelope').onclick=e=>{
    const open=$('.paper').hidden
    $('.paper').hidden=!open
    e.currentTarget.textContent=open?'折起便笺':'✉　拆开便笺'
    e.currentTarget.setAttribute('aria-expanded',String(open))
  }
}

