// After npm run build, run locally or pass https://crous.top to check the public homepage.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {server} from '../backend/dev.mjs'
import {localStore} from '../backend/local-store.mjs'

let base=process.argv[2], browser, app
if(base && base!=='https://crous.top')throw Error('Expected https://crous.top or no argument')
const dir=await mkdtemp(join(tmpdir(),'sfx-entry-'))
console.log('Screenshots:',dir)

async function check(width,height){
  const phone=width<500
  const page=await browser.newPage({viewport:{width,height},isMobile:phone,hasTouch:phone})
  const errors=[], trailer='/work/sfxhome/trailer.mp4'
  let requests=0
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(new URL(r.url()).pathname===trailer)requests++})
  const card=page.locator('#works .work-7#sfxhome')
  const launch=card.locator('.launch'), watch=card.locator('button.sfx-watch')
  const modal=page.locator('dialog#sfx-cinema'), radio=page.locator('#radio audio')
  assert((await page.goto(base+'/#sfxhome',{waitUntil:'domcontentloaded'})).ok())
  await page.waitForSelector('[data-search="books"]:enabled, #notice:not([hidden])')
  assert.equal(await launch.getAttribute('href'),'/work/sfxhome/')
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForFunction(()=>{
    const box=document.querySelector('#sfxhome').getBoundingClientRect()
    return box.top>=0 && box.bottom<=innerHeight
  },null,{timeout:6500})
  await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await card.evaluate(el=>Promise.all([...el.querySelectorAll('img')].map(img=>img.decode())))
  await page.waitForFunction(()=>!document.documentElement.classList.contains('defer-photos'))
  await page.screenshot({path:join(dir,width+'-context.png')})
  await card.screenshot({path:join(dir,width+'.png')})

  const hasMusic=await page.locator('#sound').isVisible()
  if(hasMusic && await radio.evaluate(a=>a.paused))await page.click('#sound')
  if(hasMusic)await page.waitForFunction(()=>!document.querySelector('#radio audio').paused)
  assert.equal(requests,0,'Homepage fetched the film before opening the player')
  for(const first of [true,false]){
    if(!first){
      if(hasMusic)await page.click('#sound')
      await page.click('[data-group="web"]')
      assert.equal(await card.count(),0)
      await page.click('[data-group="desktop"]')
    }
    await watch.click()
    await page.waitForFunction(()=>{
      const v=document.querySelector('dialog#sfx-cinema[open] video')
      return v && !v.paused && v.currentTime>0 && v.videoWidth>0
    })
    assert(requests>0)
    assert.equal(await modal.locator('video').evaluate(v=>new URL(v.currentSrc).pathname),trailer)
    assert(await radio.evaluate(a=>a.paused),'Radio and trailer are playing together')
    if(first){
      await page.screenshot({path:join(dir,width+'-film.png')})
      await modal.locator('[aria-label="关闭影片"]').click()
    }else await page.keyboard.press('Escape')
    await page.waitForFunction(()=>!document.querySelector('#sfx-cinema[open]') &&
      [...document.querySelectorAll('#sfx-cinema video')].every(v=>v.paused))
    if(hasMusic)await page.waitForFunction(playing=>document.querySelector('#radio audio').paused!==playing,first)
  }
  await page.click('#theme')
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const w of [width,320,768,1024]){
    await page.setViewportSize({width:w,height})
    assert(await card.evaluate(el=>{
      const box=el.getBoundingClientRect()
      return document.documentElement.scrollWidth<=innerWidth && [...el.querySelectorAll('a,button')].every(control=>{
        const r=control.getBoundingClientRect()
        return r.width>0 && r.height>0 && r.left>=box.left-1 && r.right<=box.right+1
      })
    }),'Layout overflow at '+w)
    if(w===768 || w===320)await card.screenshot({path:join(dir,w+'-night.png')})
  }
  await launch.click()
  await page.waitForURL(base+'/work/sfxhome/')
  assert.deepEqual(errors,[])
  console.log('OK',width,'px, radio:',hasMusic?'checked':'not configured')
  await page.close()
}

try{
  if(!base){
    app=server({env:{store:localStore(join(dir,'data'))}})
    app.listen(0,'127.0.0.1')
    await once(app,'listening')
    base='http://127.0.0.1:'+app.address().port
  }
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',chromiumSandbox:true})
  await check(1440,900)
  await check(390,844)
}finally{
  await browser?.close()
  app?.close()
}
