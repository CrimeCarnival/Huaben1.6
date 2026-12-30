const clamp = value => Math.min(1,Math.max(-1,value))

export function setupHero(hero) {
  const scene = hero.querySelector('.landscape')
  const lights = hero.querySelector('#lights')
  const heading = hero.querySelector('h1')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const planes = [...scene.children]
  const stars = [0,1,2].map(() => lights.appendChild(document.createElement('span')))
  for(let i=0;i<33;i++){
    const dot=stars[i%3].appendChild(document.createElement('i'))
    const size=1+Math.random()*1.3+i%3*.42
    dot.style.cssText='left:'+Math.random()*100+'%;top:'+(50+50*Math.random())+'%;width:'+size+'px;height:'+size+'px;animation-delay:-'+Math.random()*9+'s'
  }

  let view,started=false,frame=0,time=0,inside=false
  let x=0,y=0,toX=0,toY=0,amount=0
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
      if(still.matches || !inside){started=false;return}
      view=valley(scene,schedule,fallback)
      view?.load(night)
    }).catch(fallback)
  }
  function render(){
    const shown=view?.draw(x,y,amount,mix)
    const distance=Math.min(1,hero.clientWidth/1200)
    const shift=(z)=>amount ? 'translate3d('+(-x*z*distance)+'px,'+(-y*z*.42)+'px,0)' : ''
    lights.style.transform=shift(23)
    stars[0].style.transform=shift(-18)
    stars[2].style.transform=shift(23)
    heading.style.transform=amount ? shift(6)+' perspective(1200px) rotateY('+(-x*1.6)+'deg) rotateX('+(y*1.2)+'deg)' : ''
    // Non-WebGL devices still get a shallow camera move under the fixed controls.
    const flat=shown||!amount ? '' : shift(10)+' scale('+(1+.036*amount)+')'
    for(const layer of planes) layer.style.transform=flat
  }
  function update(now){
    frame=0
    const dt=time ? Math.min(60,now-time) : 16
    time=now
    const ease=1-Math.exp(-dt/(inside ? 95 : 145))
    const approach=(v,t)=>Math.abs(t-v)<.001 ? t : v+(t-v)*ease
    x=approach(x,toX)
    y=approach(y,toY)
    amount=approach(amount,Number(inside))
    if(!amount) mix=Number(night)
    const blending=view?.ready(night) && mix!==Number(night)
    if(blending) mix=night ? Math.min(1,mix+dt/900) : Math.max(0,mix-dt/900)
    render()
    if(x!==toX || y!==toY || amount!==Number(inside) || (amount && blending)) schedule()
    else time=0
  }
  function leave(){
    inside=false
    toX=toY=0
    if(amount) schedule()
  }
  function stop(){
    leave()
    cancelAnimationFrame(frame)
    frame=time=x=y=amount=0
    mix=Number(night)
    render()
  }
  function look(event){
    if(still.matches||!event.isPrimary||document.hidden) return
    if(event.pointerType==='touch' && event.target.closest('a,button,#radio')) return
    const box=hero.getBoundingClientRect()
    toX=clamp((event.clientX-box.left)*2/box.width-1)
    toY=clamp((event.clientY-box.top)*2/box.height-1)
    inside=true
    init()
    schedule()
  }
  hero.addEventListener('pointermove',look,{passive:true})
  hero.addEventListener('pointerleave',leave)
  hero.addEventListener('pointercancel',leave)
  hero.addEventListener('pointerup',e=>{if(e.pointerType!=='mouse')leave()})
  window.addEventListener('blur',leave)
  window.addEventListener('pagehide',stop)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  still.addEventListener('change',()=>{if(still.matches)stop()})
  if('IntersectionObserver' in window){
    new IntersectionObserver(([entry])=>{
      lights.hidden=!entry.isIntersecting
      if(!entry.isIntersecting) stop()
    }).observe(hero)
  }
  new ResizeObserver(()=>{
    if(!view) return
    view.resize()
    schedule()
  }).observe(hero)
  return dark=>{
    night=dark
    if(!amount) mix=Number(dark)
    view?.load(night)
    if(amount) schedule()
  }
}
