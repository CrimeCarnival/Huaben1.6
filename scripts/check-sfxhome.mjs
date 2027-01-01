// Run after npm run build. An optional https://crous.top argument checks the public page.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {server} from '../backend/dev.mjs'
import {localStore} from '../backend/local-store.mjs'

const live=process.argv[2]
if(live && live!=='https://crous.top')throw Error('Expected https://crous.top or no argument')
const dir=await mkdtemp(join(tmpdir(),'sfxhome-page-'))
console.log('Screenshots:',dir)
let browser,app

async function check(page,base,width) {
  const errors=[]
  const files=new Set()
  page.on('pageerror',error=>errors.push(error.message))
  page.on('response',r=>{
    const path=new URL(r.url()).pathname
    if(path.endsWith('.mp3') && r.ok())files.add(path.split('/').pop())
  })
  page.setDefaultTimeout(15000)
  const res=await page.goto(base+'/work/sfxhome/',{timeout:35000})
  assert(res?.ok(),'SFXhome page did not load')
  await page.waitForSelector('#watch-film')
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({path:join(dir,width+'.png')})
  await page.screenshot({path:join(dir,width+'-full.png'),fullPage:true})
  const layout=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
  assert.equal(layout[0],layout[1],'Horizontal overflow at '+width)
  for(const selector of ['#download','a[href*="mac-v0.3.2"]','a.repo']){
    const a=page.locator(selector).first()
    assert(await a.isVisible(),'Missing link '+selector)
    assert.match(await a.getAttribute('href'),/^(https:\/\/|\/downloads\/)/)
  }
  assert.equal(await page.locator('a.repo').first().getAttribute('href'),'https://github.com/CrimeCarnival/SFXhome')

  await page.click('#watch-film')
  const film=page.locator('dialog#cinema[open] video#film')
  await film.waitFor({state:'visible'})
  await page.waitForFunction(()=>{
    const v=document.getElementById('film')
    return !v.paused && v.currentTime>.05 && Number.isFinite(v.duration)
  })
  const video=await film.evaluate(v=>[new URL(v.currentSrc).pathname,v.duration,v.videoWidth,v.videoHeight])
  assert.equal(video[0],'/work/sfxhome/trailer.mp4')
  assert(Math.abs(video[1]-27)<.1,'Wrong trailer length')
  assert.deepEqual(video.slice(2),[1920,1080])
  await film.evaluate(v=>{v.currentTime=25})
  await page.waitForFunction(()=>{
    const v=document.getElementById('film')
    return v.currentTime>=25 && !v.seeking && v.readyState>=2
  })
  await page.screenshot({path:join(dir,width+'-film.png')})
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.getElementById('cinema').open && document.getElementById('film').paused)

  const listen=page.locator('#listen')
  const seek=page.locator('#seek')
  assert.equal(await seek.getAttribute('type'),'range')
  const tracks=page.locator('#sounds button')
  assert(await tracks.count()>=3)
  for(let index=0;index<6;index++){
    await tracks.nth(index).click()
    // A sample may play on selection or wait for the play button.
    const isPlaying=await page.evaluate(()=>[...document.querySelectorAll('audio')].some(a=>!a.paused))
    if(!isPlaying)await listen.click()
    await page.waitForFunction(()=>[...document.querySelectorAll('audio')].some(a=>!a.paused && a.currentTime>0) && Number(document.getElementById('seek').value)>0)
    await listen.click()
    await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.paused))
    await seek.press('Home')
    await page.waitForFunction(()=>Number(document.getElementById('seek').value)===0)
    await seek.press('ArrowRight')
    await page.waitForFunction(()=>Number(document.getElementById('seek').value)>0)
    await seek.press('Home')
  }
  for(const name of ['lock.mp3','charge.mp3','ignite.mp3'])assert(files.has(name),'Unverified media '+name)
  for (const button of ['#mute','#loop']) {
    await page.click(button)
    assert.equal(await page.getAttribute(button,'aria-pressed'),'true')
    await page.click(button)
    assert.equal(await page.getAttribute(button,'aria-pressed'),'false')
  }
  for (const scene of ['audition','select','find']) {
    await page.click('[data-image="'+scene+'"]')
    const screen=page.locator('#screen')
    await screen.scrollIntoViewIfNeeded()
    await screen.evaluate(img=>img.decode())
    assert((await screen.getAttribute('src')).endsWith(scene+'.png'))
  }
  for(const w of [320,768,1024]){
    await page.setViewportSize({width:w,height:800})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+w)
  }
  assert.deepEqual(errors,[])
  console.log('OK',width,'px',video,Array.from(files))
}

try{
  let base=live
  if(!base){
    app=server({env:{store:localStore(join(dir,'data'))}})
    app.listen(0,'127.0.0.1')
    await once(app,'listening')
    base='http://127.0.0.1:'+app.address().port
  }
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',chromiumSandbox:true})
  for(const [width,height] of [[1440,900],[390,844]]){
    const mobile=width<500
    const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile})
    await check(page,base,width)
    await page.close()
  }
}finally{
  await browser?.close()
  app?.close()
}
