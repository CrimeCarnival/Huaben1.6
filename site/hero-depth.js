const clamp = value => Math.min(1,Math.max(-1,value))

// Device coordinates follow the phone, even with the screen in landscape.
function setupTilt(hero,move,release){
  const sensor=window.DeviceOrientationEvent
  if(!window.isSecureContext || !sensor || !navigator.maxTouchPoints) return null
  let allowed=typeof sensor.requestPermission!=='function'
  let visible=false,baseline=null,rotation,last=0

  function reset(){
    baseline=null
    last=0
    release('tilt')
  }
  function sample(event){
    const angle=((screen.orientation?.angle ?? window.orientation ?? 0)+360)%360
    const value=angle===90 || angle===270 ? event.beta : event.gamma
    if(!Number.isFinite(value)) return
    if(baseline===null || angle!==rotation){
      reset()
      rotation=angle
      baseline=value
      return
    }
    // Ignore hand tremor around the starting grip. Quantize tiny sensor noise
    // so a motionless phone does not keep redrawing the scene.
    const sign=angle===180 || angle===270 ? -1 : 1
    const degrees=sign*((value-baseline+540)%360-180)
    const offset=Math.sign(degrees)*clamp(Math.max(0,Math.abs(degrees)-2)/16)
    if(offset===last || (offset && Math.abs(offset-last)<.015)) return
    last=offset
    if(offset) move(offset,'tilt')
    else release('tilt')
  }
  function sync(active){
    visible=active
    window.removeEventListener('deviceorientation',sample)
    reset()
    if(visible && allowed) window.addEventListener('deviceorientation',sample,{passive:true})
  }
  async function request(event){
    if(!visible || !event.isTrusted || event.target.closest('a,button,#radio')) return
    // A control click must not consume the first tap on the scenery. Remove
    // before awaiting permission so a denial or double tap cannot prompt again.
    hero.removeEventListener('click',request)
    try{
      allowed=await sensor.requestPermission()==='granted'
      if(allowed) sync(visible)
    }catch{
      // Touch panning remains available when the browser blocks motion data.
    }
  }
  if(!allowed) hero.addEventListener('click',request)
  return {sync,get active(){return baseline!==null}}
}

export function setupHero(hero) {
  const scene = hero.querySelector('.landscape')
  const lights = hero.querySelector('#lights')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const planes = [...scene.children]
  const stars = [0,1,2].map(() => lights.appendChild(document.createElement('span')))
  for(let i=0;i<33;i++){
    const dot=stars[i%3].appendChild(document.createElement('i'))
    const size=1+Math.random()*1.3+i%3*.42
    dot.style.cssText='left:'+Math.random()*100+'%;top:'+(50+50*Math.random())+'%;width:'+size+'px;height:'+size+'px;animation-delay:-'+Math.random()*9+'s'
  }

  let view,started=false,frame=0,time=0,source=null
  let x=0,toX=0,amount=0,distance=1,margin=0,travel=1
  let night=document.documentElement.classList.contains('dark')
  let mix=Number(night)
  const schedule=()=>{
    if(!frame && !still.matches && !document.hidden) frame=requestAnimationFrame(update)
  }
  function fallback(){
    view=null
    scene.querySelector('canvas')?.remove()
    schedule()
  }
  function init(){
    if(started) return
    started=true
    // Defer GPU resources until the visitor interacts with the landscape.
    import('./valley.js').then(({valley})=>{
      if(still.matches || !source){started=false;return}
      view=valley(scene,schedule,fallback)
      view?.load(night)
      schedule()
    }).catch(fallback)
  }
  function resize(){
    const {width,height}=scene.getBoundingClientRect()
    const style=getComputedStyle(planes[0])
    const artWidth=height*parseFloat(style.getPropertyValue('--art-height'))/100*1962/801
    const anchor=parseFloat(style.backgroundPositionX)/100
    // Fallback panning uses only the existing crop; never enlarge the image.
    margin=Math.max(0,(artWidth-width)*Math.min(anchor,1-anchor)-1)
    // A phone shows a narrow crop. Give it more depth, with a cap on the
    // absolute travel on tablets and landscape screens. Keep the lens fixed.
    travel=matchMedia('(pointer:coarse)').matches ? Math.max(1,Math.min(5,1900/width)) : 1
    distance=Math.min(1,width/1200)*travel
    view?.resize()
    if(amount) schedule()
  }
  function render(){
    view?.draw(x,amount,mix,travel)
    const shift=px=>x && px ? 'translate3d('+(-x*px)+'px,0,0)' : ''
    lights.style.transform=shift(15*distance)
    stars[0].style.transform=shift(-12*distance)
    stars[2].style.transform=shift(12*distance)
    const flat=view===null ? shift(Math.min(margin,7*distance)) : ''
    for(const layer of planes) layer.style.transform=flat
  }
  function update(now){
    frame=0
    // Easing starts when the texture is ready, even on a slow connection.
    if(view!==null && !view?.ready(night) && !view?.ready(!night)) return
    const dt=time ? Math.min(60,now-time) : 16
    time=now
    const ease=1-Math.exp(-dt/(source==='pointer' ? 130 : 175))
    const approach=(v,t)=>Math.abs(t-v)<.001 ? t : v+(t-v)*ease
    x=approach(x,toX)
    const target=source ? 1 : 0
    amount=approach(amount,target)
    if(!amount) mix=Number(night)
    const blending=view?.ready(night) && mix!==Number(night)
    if(blending) mix=night ? Math.min(1,mix+dt/900) : Math.max(0,mix-dt/900)
    render()
    if(x!==toX || amount!==target || (amount && blending)) schedule()
    else time=0
  }
  function leave(input){
    if(input!==source) return
    source=null
    toX=0
    if(amount) schedule()
  }
  function stop(){
    source=null
    cancelAnimationFrame(frame)
    frame=time=x=toX=amount=0
    mix=Number(night)
    render()
  }
  function look(offset,input){
    if(still.matches || document.hidden || lights.hidden) return
    source=input
    toX=clamp(offset)
    init()
    schedule()
  }

  const tilt=setupTilt(hero,look,leave)
  let touchStart=null
  hero.addEventListener('pointerdown',event=>{
    if(event.isPrimary && event.pointerType==='touch'){
      touchStart=event.target.closest('a,button,#radio') ? null : event.clientX
    }
  },{passive:true})
  hero.addEventListener('pointermove',event=>{
    if(!event.isPrimary) return
    const box=hero.getBoundingClientRect()
    if(event.pointerType==='touch'){
      if(tilt?.active || touchStart===null) return
      const dx=event.clientX-touchStart
      if(Math.abs(dx)>5) look(dx*2/box.width,'pointer')
    }else look((event.clientX-box.left)*2/box.width-1,'pointer')
  },{passive:true})
  const release=()=>{touchStart=null;leave('pointer')}
  hero.addEventListener('pointerleave',release)
  hero.addEventListener('pointercancel',release)
  hero.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')release()})
  window.addEventListener('blur',release)
  function sync(){
    const active=!still.matches && !document.hidden && !lights.hidden
    if(!active) stop()
    tilt?.sync(active)
  }
  window.addEventListener('pagehide',()=>{stop();tilt?.sync(false)})
  window.addEventListener('pageshow',e=>{if(e.persisted)sync()})
  document.addEventListener('visibilitychange',sync)
  still.addEventListener('change',sync)
  if('IntersectionObserver' in window){
    new IntersectionObserver(([entry])=>{
      if(lights.hidden===!entry.isIntersecting) return
      lights.hidden=!entry.isIntersecting
      sync()
    }).observe(hero)
  }
  resize()
  new ResizeObserver(resize).observe(hero)
  sync()
  return dark=>{
    night=dark
    if(!amount) mix=Number(dark)
    view?.load(night)
    if(amount) schedule()
  }
}
