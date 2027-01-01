// Run after npm run build, optionally passing https://crous.top for a read-only public check.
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
const dir=await mkdtemp(join(tmpdir(),'ip-entry-'))
console.log('Screenshots:',dir)

async function check(width,height){
  const phone=width<500
  const page=await browser.newPage({viewport:{width,height},isMobile:phone,hasTouch:phone})
  const errors=[], trailer='/assets/ipcontrol.mp4', detail='/work/ipcontrol/'
  let requests=0
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(new URL(r.url()).pathname===trailer)requests++})
  const card=page.locator('#works #ipcontrol.work-6'), demo=card.locator('.ip-demo')
  const modal=page.locator('dialog#ip-cinema'), radio=page.locator('#radio audio')
  const shot=(el,name)=>el.screenshot({path:join(dir,name+'.png')})
  assert((await page.goto(base+'/#ipcontrol',{waitUntil:'domcontentloaded'})).ok())
  await page.waitForSelector('[data-search="books"]:enabled, #notice:not([hidden])')
  assert.equal(await card.locator('.launch').getAttribute('href'),detail)
  assert.equal(await card.locator('.download').getAttribute('href'),detail+'#downloads')
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForFunction(()=>{
    const box=document.querySelector('#ipcontrol').getBoundingClientRect()
    return box.top>=0 && box.bottom<=innerHeight
  },null,{timeout:8000})
  await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await card.evaluate(el=>Promise.all([...el.querySelectorAll('img')].map(img=>img.decode())))
  await page.waitForFunction(()=>!document.documentElement.classList.contains('defer-photos'))
  await page.waitForFunction(()=>document.querySelector('.ip-demo').dataset.active==='mac' &&
    parseFloat(document.querySelector('.ip-hand').style.left)>69.2)
  await page.waitForFunction(()=>document.querySelector('.ip-demo .ip-mac').getAnimations().length===0)
  assert(await demo.locator('.ip-hand svg path').evaluate(p=>p.getBBox().width<=34),'Arrow path escaped the cursor')
  await shot(page,width+'-context')
  await shot(card,width)

  const active=os=>card.locator('.ip-demo[data-active="'+os+'"]').waitFor({timeout:3000})
  const box=await demo.boundingBox()
  for(const [os,x] of [['windows',.24],['mac',.76]]){
    const position={x:x*box.width,y:.46*box.height}
    if(phone)await demo.tap({position})
    else await demo.hover({position})
    await active(os)
  }
  await demo.focus()
  await page.keyboard.press('ArrowLeft')
  await active('windows')
  await page.keyboard.press('ArrowRight')
  await active('mac')
  const across=card.locator('.ip-demo[data-dropped][data-active="windows"]')
  const checkDrop=async()=>{
    await across.waitFor({timeout:1400})
    await across.locator('.ip-preview').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
    await shot(card,width+'-drop')
  }
  const at=(x,y)=>({x:box.x+box.width*x,y:box.y+box.height*y})
  if(phone){
    const cdp=await page.context().newCDPSession(page)
    const swipe=async (dx,dy)=>{
      const dispatch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points})
      await dispatch('touchStart',[at(.69,.42)])
      for(let i=1;i<=8;i++)await dispatch('touchMove',[at(.69+i*dx/8,.42+i*dy/8)])
      await dispatch('touchEnd',[])
    }
    await swipe(-.43,0)
    await checkDrop()
    const scroll=await page.evaluate(()=>scrollY)
    await swipe(0,-.55)
    await page.waitForFunction(y=>scrollY>y+15,scroll,{timeout:2400})
    await cdp.detach()
  }else{
    await page.mouse.move(at(.69,.41).x,at(.69,.41).y)
    await page.mouse.down()
    await page.mouse.move(at(.26,.43).x,at(.26,.43).y,{steps:12})
    await page.mouse.up()
    await checkDrop()
  }

  const hasMusic=await page.locator('#sound').isVisible()
  if(hasMusic && await radio.evaluate(a=>a.paused))await page.click('#sound')
  assert.equal(requests,0,'Unexpected preload of IPControl film')
  for(const first of [true,false]){
    if(!first){
      if(hasMusic)await page.click('#sound')
      await page.click('[data-group="web"]')
      assert.equal(await card.count(),0)
      await page.click('[data-group="desktop"]')
    }
    if(hasMusic)assert.equal(await radio.evaluate(a=>!a.paused),first)
    await card.locator('button.ip-watch').click()
    await page.waitForFunction(()=>{
      const v=document.querySelector('#ip-cinema[open] video')
      return v && !v.paused && v.currentTime>0 && v.videoWidth>0
    })
    assert(requests>0)
    assert.equal(await modal.locator('video').evaluate(v=>new URL(v.currentSrc).pathname),trailer)
    assert(await radio.evaluate(a=>a.paused),'Radio and trailer are playing together')
    if(first){
      for (const time of [4,12,20]) {
        await modal.locator('button[data-at="'+time+'"]').click()
        await page.waitForFunction(t=>{
          const v=document.querySelector('#ip-cinema video')
          return !v.paused && !v.seeking && v.currentTime>=t && v.currentTime<t+5 && v.readyState>=2
        },time)
      }
      await shot(page,width+'-film')
      await modal.locator('[aria-label="关闭影片"]').click()
    }else await page.keyboard.press('Escape')
    await page.waitForFunction(()=>!document.querySelector('#ip-cinema[open]') &&
      document.querySelector('#ip-cinema video').paused)
    if(hasMusic)await page.waitForFunction(playing=>document.querySelector('#radio audio').paused!==playing,first)
  }
  await page.click('#theme')
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const w of phone?[width,320]:[width,768,1024]){
    await page.setViewportSize({width:w,height})
    assert(await card.evaluate(el=>{
      const box=el.getBoundingClientRect()
      return document.documentElement.scrollWidth<=innerWidth && [...el.querySelectorAll('a,button,.ip-demo')].every(control=>{
        const r=control.getBoundingClientRect()
        return r.width>0 && r.height>0 && r.left>=box.left-1 && r.right<=box.right+1
      })
    }),'Layout overflow at '+w)
    if(w!==width)await shot(card,w+'-night')
  }
  await card.locator(phone?'.download':'.launch').click()
  await page.waitForURL(base+detail+(phone?'#downloads':''))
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
