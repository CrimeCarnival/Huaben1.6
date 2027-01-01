import {field} from './field.js'

const $=s=>document.querySelector(s)
if (location.hash==='#demo') document.getElementById('lab').scrollIntoView()
const audio=$('#audio'),seek=$('#seek'),listen=$('#listen'),film=$('#film'),modal=$('#cinema')
const canvas=$('#wave'),ctx=canvas.getContext('2d')
const peaks=JSON.parse($('#peaks').textContent)
const buttons=[...document.querySelectorAll('#sounds button')]
let samples=peaks.lock,animation=0,active=buttons[0],status=0
const pulse=field($('#field'))

function draw(){
  const w=canvas.width,h=canvas.height
  if(!w||!h)return
  const time=+seek.value,end=+seek.max,fraction=time/end
  $('#time').textContent=time.toFixed(2)+' / '+end.toFixed(2)+' s'
  seek.setAttribute('aria-valuetext',time.toFixed(2)+' 秒')
  ctx.clearRect(0,0,w,h)
  const color=ctx.createLinearGradient(0,0,w,0)
  color.addColorStop(0,'#6ce9ff')
  color.addColorStop(.52,'#638dff')
  color.addColorStop(1,'#ba8bff')
  const stride=w/samples.length
  for (let i=0;i<samples.length;i++){
    const size=Math.max(2,h*samples[i]*.94)
    ctx.fillStyle=i/samples.length<fraction?'#fff':color
    ctx.fillRect(i*stride,(h-size)/2,Math.max(1,stride*.63),size)
  }
  ctx.fillStyle='#fff'
  ctx.fillRect(Math.round((w-2)*fraction),0,2,h)
  pulse(audio.paused||audio.muted?0:samples[Math.floor(fraction*samples.length)]||0)
}
new ResizeObserver(()=>{
  canvas.width=Math.round(canvas.clientWidth*Math.min(2,devicePixelRatio))
  canvas.height=Math.round(canvas.clientHeight*Math.min(2,devicePixelRatio))
  draw()
}).observe(canvas)

function tick(){
  seek.value=audio.currentTime
  draw()
  if(!audio.paused) animation=requestAnimationFrame(tick)
}
function state(){
  listen.classList.toggle('playing',!audio.paused)
  listen.setAttribute('aria-label',audio.paused?'播放':'暂停')
  cancelAnimationFrame(animation)
  tick()
}
audio.onplay=audio.onpause=audio.onended=state
audio.onloadedmetadata=()=>{if (+seek.value>0)audio.currentTime=+seek.value}
seek.oninput=()=>{
  audio.currentTime=+seek.value
  draw()
}
async function play(){
  const request=++status
  $('#notice').textContent=''
  if(+seek.value>=+seek.max) audio.currentTime=0
  try{await audio.play()}catch(err){
    if(request===status&&err.name!=='AbortError')$('#notice').textContent='暂时无法试听，请重新点击播放。'
  }
}
listen.onclick=()=>audio.paused?play():audio.pause()
for(const button of buttons){
  button.onclick=()=>{
    if(active!==button){
      audio.pause()
      active.setAttribute('aria-pressed','false')
      active=button
      active.setAttribute('aria-pressed','true')
      const {clip,duration}=active.dataset
      seek.value=0
      seek.max=duration
      samples=peaks[clip]
      audio.src='./'+clip+(buttons.indexOf(active)<3?'.mp3':'.wav')
      draw()
    }
    audio.currentTime=0
    play()
  }
}
$('#loop').onclick=()=>$('#loop').setAttribute('aria-pressed',String(audio.loop=!audio.loop))
$('#mute').onclick=()=>{
  audio.muted=!audio.muted
  $('#mute').setAttribute('aria-pressed',String(audio.muted))
  $('#mute').title=audio.muted?'恢复声音':'静音'
  $('#mute').setAttribute('aria-label',$('#mute').title)
}
window.addEventListener('keydown',e=>{
  if(e.code!=='Space'||e.repeat||modal.open||e.target.closest('button,a,input,summary,video')||e.altKey||e.ctrlKey||e.metaKey)return
  const box=$('#lab').getBoundingClientRect()
  if(box.bottom<0||box.top>innerHeight)return
  e.preventDefault()
  listen.click()
})
$('#watch-film').onclick=e=>{
  if(!modal.showModal||e.metaKey||e.ctrlKey||e.shiftKey)return
  e.preventDefault()
  audio.pause()
  modal.showModal()
  film.play().catch(()=>{}) // Native controls remain available on restricted devices.
}
$('#close').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target===modal)modal.close()}
modal.onclose=()=>film.pause()
window.addEventListener('pagehide',()=>{audio.pause();film.pause()})

const steps=document.querySelectorAll('.steps button')
for(const button of steps){
  button.onclick=()=>{
    for(const other of steps)other.setAttribute('aria-pressed',String(button===other))
    const screen=$('#screen')
    screen.src='./'+button.dataset.image+'.png'
    screen.alt=button.querySelector('strong').textContent+' · SFXhome Mac 版'
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
      screen.animate([{opacity:.55,transform:'translateY(7px)'},{opacity:1,transform:'translateY(0)'}],{duration:270})
  }
}
