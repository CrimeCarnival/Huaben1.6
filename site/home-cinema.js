import './home-cinema.css'

// Load only the requested film. A visitor's manual radio pause survives the dialog.
export function setupFilm(watch,src,poster) {
  const dialog = document.getElementById(watch.getAttribute('aria-controls'))
  const film = dialog.querySelector('video')
  const radio = document.querySelector('#radio audio')
  let resumeMusic = false
  const play = () => film.play().catch(()=>{}) // Native controls stay available.
  watch.onclick = () => {
    if (!dialog.showModal) return location.assign(src)
    resumeMusic = !radio.paused && !radio.ended
    radio.pause()
    if (!film.src || film.error) {
      film.poster = poster
      film.src = src
    }
    dialog.showModal()
    play()
  }
  for (const chapter of dialog.querySelectorAll('[data-at]')) {
    chapter.onclick = () => {
      film.currentTime = Number(chapter.dataset.at)
      play()
    }
  }
  dialog.querySelector('button[autofocus]').onclick = () => dialog.close()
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
}
