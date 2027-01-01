// A continuously deforming torus of sound contours. The player drives its pulse.
export function field(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const TAU = Math.PI*2
  const {sin,cos}=Math
  let timer, x=0, y=0, dx=0, dy=0, power=0, target=0, phase=0, last=0, onscreen=false
  const cinema = document.querySelector('#cinema')
  const stars=Array.from({length:1200},()=>[Math.random()*2-1,Math.random()*2-1,Math.random(),Math.random()*6])
  function render() {
    const w=canvas.width,h=canvas.height,r=Math.min(w*.287,h*.347)
    ctx.setTransform(1,0,0,1,0,0)
    ctx.clearRect(0,0,w,h)
    ctx.translate(w*.49+x*r*.06,h*.49+y*r*.05)
    ctx.scale(r,r)
    ctx.globalCompositeOperation='lighter'
    const t=phase, tw=t*.4, kick=power*.11
    function haze(cx,cy,size,rgb,amount) {
      const g=ctx.createRadialGradient(cx,cy,0,cx,cy,size)
      g.addColorStop(0,'rgba('+rgb+','+amount+')')
      g.addColorStop(.46,'rgba('+rgb+','+(amount*.26)+')')
      g.addColorStop(1,'rgba('+rgb+',0)')
      ctx.fillStyle=g
      ctx.fillRect(cx-size,cy-size,2*size,2*size)
    }
    haze(-.42,-.13,1.16,'15,105,245',.26+kick)
    haze(.42,.26,1.3,'80,52,244',.25+kick)
    for(const [u,v,b,a] of stars) {
      const px=u*2.1+x*.12*b,py=v*1.24+y*.11*b
      const size=.002+.0045*b*b*b
      ctx.fillStyle='rgba(138,191,255,'+((.43+.35*cos(a+t))*b*(1-v*v))+')'
      ctx.fillRect(px,py,size,size)
    }
    // Sweep a bundle of luminous, twisting filaments around a hollow centre.
    ctx.rotate(-.36+x*.055+.06*sin(tw))
    const palette=ctx.createLinearGradient(-.77,-.4,.88,.55)
    for(const [p,c] of [[0,'#00c9ff'],[.24,'#16eaff'],[.44,'#1872ff'],[.64,'#4543ff'],[.85,'#9c50ff'],[1,'#ff88ea']]) palette.addColorStop(p,c)
    ctx.strokeStyle=palette
    const lines=104, sides=280
    for(let k=0;k<lines;k++){
      const f=TAU*k/lines
      const edge=.5+.5*cos(f*3+t*.33)
      ctx.lineWidth=(.00135+.0019*edge)*(k%13===0?1.65:1)
      ctx.globalAlpha=(.18+.43*edge**3+kick)*(k%13===0?1.65:1)
      ctx.beginPath()
      for(let j=0;j<=sides;j++){
        const a=j*TAU/sides,b=3*a+t*.67
        const twist=f+.76*sin(b)+.37*sin(2*a-t*.53)
        const swell=.26+.062*cos(b+1.3)+.042*cos(5*a-t*.45)+kick
        const radius=.711+.071*sin(b)+.04*cos(2*a+t*.24)+swell*cos(twist)
        const z=swell*sin(twist)+.148*cos(2*a+t*.47)
        const px=cos(a)*radius+z*(.34+x*.21)
        const py=sin(a)*radius*.87+z*(.92+.2*y+.12*sin(t*.41))
        if(!j)ctx.moveTo(px,py)
        else ctx.lineTo(px,py)
      }
      ctx.stroke()
    }
    ctx.globalAlpha=1
    ctx.rotate(.36-x*.055-.06*sin(tw))
    // Thin staves stretch out from both sides and fan into a waveform in the opening.
    const beam=ctx.createLinearGradient(-1.75,0,1.74,0)
    for(const [p,c] of [[0,'#13b7ff00'],[.24,'#09c9ff'],[.47,'#6feaff'],[.54,'#bfb8ff'],[.73,'#8854ff'],[1,'#935aff00']])beam.addColorStop(p,c)
    ctx.strokeStyle=beam
    for(let k=-14;k<=14;k++){
      ctx.beginPath()
      const u=k/14
      for(let j=-360;j<=360;j++){
        const p=j/200
        const env=.035+.03*cos(11*p+t)+(.162+kick)*Math.exp(-p*p*16)
        const wave=sin(22*p-t*2+.6*u)+.36*sin(38*p+t*1.75)
        const py=env*wave*u+.035*sin(p*6+t)*u+.01*cos(p*13-t+u)
        if(j===-360)ctx.moveTo(p,py)
        else ctx.lineTo(p,py)
      }
      ctx.globalAlpha=.21+.2*(1-Math.abs(u))
      ctx.lineWidth=.0019
      ctx.stroke()
    }
    ctx.globalAlpha=1
    haze(0,0,.38,'58,108,236',.18+kick)
    ctx.scale(1,.085)
    haze(0,0,.7,'86,155,255',.28+kick)
  }
  function tick(now){
    if(!onscreen||document.hidden||reduce.matches||cinema.open){timer=0;return}
    if(now-last>=(target>0?32:48)){
      phase+=Math.min(80,now-last)*.001
      last=now
      x+=(dx-x)*.09; y+=(dy-y)*.09; power+=(target-power)*.28
      render()
    }
    timer=requestAnimationFrame(tick)
  }
  function resume(){
    if(!timer&&onscreen&&!document.hidden&&!reduce.matches)timer=requestAnimationFrame(tick)
  }
  new ResizeObserver(()=>{
    const pixel=Math.min(1.8,devicePixelRatio,1450/canvas.clientWidth)
    canvas.width=Math.round(canvas.clientWidth*pixel)
    canvas.height=Math.round(canvas.clientHeight*pixel)
    render()
  }).observe(canvas)
  new IntersectionObserver(([e])=>{onscreen=e.isIntersecting;resume()}).observe(canvas)
  cinema.addEventListener('close',resume)
  document.addEventListener('visibilitychange',resume)
  reduce.addEventListener('change',resume)
  window.addEventListener('pointermove',e=>{
    if(!onscreen||reduce.matches||e.pointerType!=='mouse')return
    dx=e.clientX/innerWidth*2-1;dy=e.clientY/innerHeight*2-1
  },{passive:true})
  return p=>{target=p}
}
