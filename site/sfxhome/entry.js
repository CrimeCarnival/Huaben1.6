import {ignite} from './peaks.json'
import './entry.css'

// The catalog filters move the same card in and out of the grid.
export const sfxEntry = document.querySelector('#sfxhome')
const watch = sfxEntry.querySelector('.sfx-watch')
const dialog = document.getElementById('sfx-cinema')
const film = dialog.querySelector('video')
const radio = document.querySelector('#radio audio')
const base = sfxEntry.querySelector('.launch').href
let resumeMusic = false

// Mirror the attack of the engine sound around the play control.
const bars = ignite.slice(0,72).flatMap((peak,i)=>{
  const height = Math.round(46 * peak)
  const bar = x => 'M'+x+' '+(50-height)+'v'+(2*height)
  return [bar(286-i*4),bar(290+i*4)]
})
const signal = watch.querySelector('.sfx-signal')
signal.querySelector('path').setAttribute('d',bars.join(''))
watch.onpointermove = e => {
  if (e.pointerType !== 'mouse') return
  const box = signal.getBoundingClientRect()
  signal.style.setProperty('--beam',(e.clientX-box.left)+'px')
}

watch.onclick = () => {
  if (!dialog.showModal) return location.assign(base+'trailer.mp4')
  resumeMusic = !radio.paused && !radio.ended
  radio.pause()
  if (!film.src) {
    film.poster = base+'poster.webp'
    film.src = base+'trailer.mp4'
  }
  dialog.showModal()
  film.play().catch(()=>{}) // The native play control is still available.
}
dialog.querySelector('button').onclick = () => dialog.close()
dialog.onclick = e => { if(e.target===dialog) dialog.close() }
dialog.onclose = () => {
  film.pause()
  if (resumeMusic) radio.play().catch(()=>{})
  resumeMusic = false
}
window.addEventListener('pagehide',()=>{
  resumeMusic = false
  film.pause()
  if (dialog.open) dialog.close()
})
