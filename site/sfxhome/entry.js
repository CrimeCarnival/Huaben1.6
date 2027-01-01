import {ignite} from './peaks.json'
import {setupFilm} from '../home-cinema.js'
import './entry.css'

// The catalog filters move the same card in and out of the grid.
export const sfxEntry = document.querySelector('#sfxhome')
const watch = sfxEntry.querySelector('.sfx-watch')
const base = sfxEntry.querySelector('.launch').href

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

setupFilm(watch,base+'trailer.mp4',base+'poster.webp')
