import {ipControlVersion} from './projects.js'
import {setupFilm} from './home-cinema.js'
import './ipcontrol-entry.css'

export const ipEntry = document.getElementById('ipcontrol')
const download = ipEntry.querySelector('.download')
download.querySelector('span').textContent = 'v'+ipControlVersion
download.setAttribute('aria-label','下载 IPControl v'+ipControlVersion+'，选择 Windows 或 Mac 版本')
setupFilm(ipEntry.querySelector('.ip-watch'),'/assets/ipcontrol.mp4','/assets/ipcontrol.jpg')

// The desk and overlay share a 1000 × 562.5 coordinate space. Only the sample
// photo follows the visitor. No files, system cursors or other devices are read.
const pad = ipEntry.querySelector('.ip-demo')
const pointer = pad.querySelector('.ip-hand')
const trail = pad.querySelector('.ip-route')
const route = trail.querySelectorAll('path')
const start = trail.querySelector('circle')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let frame = 0, used = false, origin = 275, x = 693, y = 222, previewTimer
function preview() {
  clearTimeout(previewTimer)
  pad.toggleAttribute('data-dropped',true)
  previewTimer=setTimeout(()=>pad.removeAttribute('data-dropped'),1800)
}
function place(px,py) {
  x=px
  y=py
  const mac=x>=508
  const os=mac?'mac':'windows'
  if (pad.dataset.active!==os) {
    pad.dataset.active=os
    pad.setAttribute('aria-valuenow',mac?'1':'0')
    pad.setAttribute('aria-valuetext',mac?'macOS':'Windows')
  }
  pointer.style.left=x/10+'%'
  pointer.style.top=y/5.625+'%'
  const dx=x-origin
  const curve='M'+origin+' 232 C'+(origin+dx*.42)+' 88 '+(x-dx*.35)+' 311 '+x+' '+y
  for (const path of route) path.setAttribute('d',curve)
  start.setAttribute('cx',origin)
  start.setAttribute('cy',232)
  trail.style.opacity=Math.min(1,Math.abs(dx)/200)
}
function cross(toMac,openPhoto=false) {
  cancelAnimationFrame(frame)
  const from=x, level=y, to=toMac?693:305
  origin=toMac?275:737
  if(reduced.matches || Math.abs(from-to)<20){
    place(to,222)
    if(openPhoto)preview()
    return
  }
  const begin=performance.now()
  function move(time) {
    const t=Math.max(0,Math.min(1,(time-begin)/(used?460:1250)))
    const f=t*t*(3-2*t)
    place(from+(to-from)*f,level+(222-level)*f-35*Math.sin(f*Math.PI*2))
    if(t<1) frame=requestAnimationFrame(move)
    else if(openPhoto)preview()
  }
  frame=requestAnimationFrame(move)
}
function follow(e) {
  if (!e.isPrimary) return
  used=true
  cancelAnimationFrame(frame)
  const box=pad.getBoundingClientRect()
  const nextX=(e.clientX-box.left)*1000/box.width
  const nextY=(e.clientY-box.top)*562.5/box.height
  if((nextX>=508)!==(x>=508))pad.removeAttribute('data-dropped')
  pad.style.cursor=nextY>317||nextY<85?'ew-resize':'none'
  place(Math.max(110,Math.min(880,nextX)),Math.max(160,Math.min(275,nextY)))
}
pad.onpointerenter=()=>{ if(used)origin=x<508?275:737 }
pad.onpointerdown=e=>{
  if(!e.isPrimary || e.button!==0)return
  pad.removeAttribute('data-dropped')
  pad.setPointerCapture(e.pointerId)
  follow(e)
  pad.dataset.dragging=pad.dataset.active
  origin=x<508?275:737
}
pad.onpointerup=e=>{
  if(!e.isPrimary || !pad.dataset.dragging)return
  if(pad.dataset.dragging!==pad.dataset.active)preview()
  delete pad.dataset.dragging
}
pad.onpointercancel=pad.onlostpointercapture=()=>{delete pad.dataset.dragging}
pad.onpointermove=follow
pad.onpointerleave=()=>{ if(used)cross(x>=508) }
pad.onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End','Enter',' '].includes(e.key))return
  e.preventDefault()
  if (e.repeat)return
  used=true
  pad.removeAttribute('data-dropped')
  const transfer=e.key==='Enter'||e.key===' '
  cross(transfer?x<508:['ArrowRight','ArrowUp','End'].includes(e.key),transfer)
}
place(x,y)
if(!reduced.matches && 'IntersectionObserver' in window){
  const appear=new IntersectionObserver(([entry])=>{
    if(entry.intersectionRatio<.6)return
    appear.disconnect()
    if (used || reduced.matches)return
    place(275,232)
    cross(true)
  },{threshold:.6})
  appear.observe(pad)
}
