import { defaultMusic } from './tracks.js'
import './radio.css'

// Only older catalogs omit music. An empty playlist is an intentional choice.
export function setupRadio(radio, music = defaultMusic) {
  const tracks = Array.isArray(music) ? music.filter(t => t?.published && t.url) : []
  if (!tracks.length) return
  const get = selector => radio.querySelector(selector)
  const audio = get('audio'), button = get('#sound'), next = get('#radio-next')
  const strip = get('.radio-track'), name = get('#song'), art = get('img')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const placeholder = '/assets/logo.svg'
  art.onerror = () => { if (art.getAttribute('src') !== placeholder) art.src = placeholder }
  next.hidden = tracks.length === 1
  audio.loop = next.hidden
  const gauge = get('.radio-lines'), compact = tracks.length > 8
  gauge.classList.toggle('compact',compact)
  const lines = Array.from({length:compact ? 1 : tracks.length}, () => gauge.appendChild(document.createElement('i')))
  for (const [i, height] of [5,9,15,8,12,19,10,6,12,7,4].entries()) {
    const bar = get('.wave').appendChild(document.createElement('i'))
    bar.style.height = height + 'px'
    bar.style.animationDelay = -i * .27 + 's'
  }

  let index = 0, attempt = 0, waitingForGesture = false
  function state() {
    const playing = !audio.paused && !audio.error
    button.setAttribute('aria-pressed', String(playing))
    button.setAttribute('aria-label', (playing ? '暂停' : '播放') + tracks[index].title)
  }
  function display() {
    const track = tracks[index]
    art.src = track.cover || placeholder
    name.textContent = track.title
    if (compact) lines[0].style.left = 80 * index / (tracks.length - 1) + '%'
    else lines.forEach((line, i) => line.classList.toggle('selected', i === index))
    next.setAttribute('aria-label', '下一首，' + tracks[(index + 1) % tracks.length].title)
    state()
  }
  function failed() {
    name.textContent = '暂时无法播放'
    state()
  }
  function stopWaiting() {
    waitingForGesture = false
    document.removeEventListener('click', resumeOnGesture, true)
    document.removeEventListener('keydown', resumeOnGesture, true)
  }
  function resumeOnGesture(event) {
    // The player handles its own clicks, swipes and key presses exactly once.
    if (!event.isTrusted || radio.contains(event.target) || event.target.closest?.('[data-exclusive-media]')) return
    if (event.type === 'keydown' && (event.repeat || event.metaKey || event.ctrlKey || event.altKey ||
        !['Enter',' '].includes(event.key))) return
    play()
  }
  function waitForGesture() {
    waitingForGesture = true
    document.addEventListener('click', resumeOnGesture, true)
    document.addEventListener('keydown', resumeOnGesture, true)
  }
  async function play(onEntry = false) {
    stopWaiting()
    const id = ++attempt
    name.textContent = tracks[index].title
    if (!audio.hasAttribute('src') || audio.error) audio.src = tracks[index].url
    try {
      await audio.play()
    } catch (error) {
      if (id !== attempt || error.name === 'AbortError') return
      if (error.name !== 'NotAllowedError') return failed()
      state()
      if (onEntry) {
        // Retry synchronously on the first real interaction, before a hero
        // tap can open a system permission prompt.
        waitForGesture()
      }
    }
  }
  function change(direction, resume = waitingForGesture || !audio.paused) {
    if (tracks.length < 2) return
    attempt++
    index = (index + direction + tracks.length) % tracks.length
    if (audio.hasAttribute('src')) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    display()
    if (!reduced.matches) {
      strip.animate([{transform:'translateX(' + (direction * 26) + 'px)',opacity:.25},
        {transform:'none',opacity:1}], {duration:250,easing:'ease-out'})
    }
    if (resume) play()
  }
  audio.onplay = () => { stopWaiting(); state() }
  audio.onpause = state
  audio.onerror = () => { if (audio.error && audio.hasAttribute('src')) failed() }
  audio.onended = () => change(1, true)
  button.onclick = () => {
    if (audio.paused || audio.error) return play()
    attempt++
    stopWaiting()
    audio.pause()
  }
  next.onclick = () => change(1)
  radio.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    change(event.key === 'ArrowRight' ? 1 : -1)
  }

  // Capture on the original button so taps still click it. Leave vertical scroll to the browser.
  let gesture, dragged = false
  radio.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    const target = e.target.closest('button')
    if (!target) return
    target.setPointerCapture(e.pointerId)
    gesture = {id:e.pointerId, x:e.clientX, y:e.clientY}
    dragged = false
  }
  radio.onpointermove = e => {
    if (gesture?.id !== e.pointerId) return
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y
    if (Math.abs(dx) > Math.max(7, Math.abs(dy))) dragged = true
    if (dragged && tracks.length > 1 && !reduced.matches) strip.style.transform = 'translateX(' + Math.max(-36,Math.min(36,dx * .55)) + 'px)'
  }
  radio.onpointerup = radio.onpointercancel = radio.onlostpointercapture = e => {
    if (gesture?.id !== e.pointerId) return
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y
    gesture = null
    strip.style.transform = ''
    if (e.type === 'pointerup' && Math.abs(dx) > Math.max(30, Math.abs(dy))) {
      dragged = true
      change(dx < 0 ? 1 : -1)
    }
  }
  radio.addEventListener('click', e => {
    if (dragged && e.detail) e.stopPropagation()
    dragged = false
  }, true)
  display()
  radio.hidden = false
  // The catalog can arrive after a visitor has already started a film.
  if (document.querySelector('dialog[data-exclusive-media][open]')) waitForGesture()
  else play(true)
}
