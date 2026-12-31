// Repeatable acceptance test. All content lives in a temporary directory.
import {checkMusic} from './music-check.mjs'
import {chromium} from 'playwright-core'
import {server} from '../backend/dev.mjs'
import {localStore} from '../backend/local-store.mjs'
import {projects} from '../site/projects.js'
import {samples} from '../site/samples.js'
import {tracks} from '../site/tracks.js'
import {mkdtemp,rm,readFile,stat,mkdir,writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import {jsPDF} from 'jspdf'

const dir=await mkdtemp(join(tmpdir(),'cabin-acceptance-'))
const password=randomBytes(24).toString('hex')
const app=server({env:{store:localStore(dir),password}})
let browser
const promo='BV1Qm4y1P7Rf'
const ipControlUrl='https://example.org/cabin.zip'
const installers={
  sfxhome:'SFXhome-v1.2.0-20260714-Setup.exe',
  'league-cooldown':'LeagueCooldown-v2.2.zip',
  ysmpro:'YSMpro.zip'
}
const ipControlBase='https://github.com/CrimeCarnival/IPControl/releases/download/v1.0.11/IPControl-1.0.11-'
const ipControlPackages=['win-x64','macos-arm64','macos-x64'].map(id=>ipControlBase+id+'.zip')
const published={
  ipcontrol:ipControlPackages[0],
  sfxhome:'https://github.com/CrimeCarnival/SFXhome/releases/download/win-v1.2.0/'+installers.sfxhome,
  ysmpro:'https://github.com/CrimeCarnival/YSMpro/releases/download/v2.3/YSMpro_v2.3.zip'
}

async function checkOfflineTool(page,slug){
  const [saved]=await Promise.all([page.waitForEvent('download'),page.click('#download')])
  const bytes=await readFile(await saved.path())
  assert.equal(await page.textContent('#checksum code'),createHash('sha256').update(bytes).digest('hex'))
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true})
  const folder=join(dir,slug)
  for(const file of Object.values(zip.files)){
    if(file.dir)continue
    const dest=join(folder,file.name)
    await mkdir(dirname(dest),{recursive:true})
    await writeFile(dest,await file.async('nodebuffer'))
  }
  const offline=await browser.newPage({offline:true})
  const errors=[]
  offline.on('pageerror',error=>errors.push(error.message))
  offline.on('requestfailed',request=>errors.push(request.url().slice(0,120)))
  await offline.goto(pathToFileURL(join(folder,'index.html')).href)
  if(slug==='huaben'){
    await offline.click('#example')
    await offline.click('#auto')
    assert.match(await offline.innerText('#output'),/小满/)
  }else if(slug==='songdown'){
    assert(await offline.evaluate(()=>document.querySelector('#wave').width>0 && typeof document.querySelector('#choose').onclick==='function'))
  }else if(slug==='crousimg'){
    await offline.waitForSelector('#presets button')
    assert(await offline.evaluate(()=>typeof JSZip==='function'))
  }else if(slug==='library'){
    assert.equal(await offline.evaluate(async()=>{
      const pdf=await loadPdf(new Uint8Array(new window.jspdf.jsPDF().output('arraybuffer')))
      return pdf.numPages
    }),1)
  }
  assert.deepEqual(errors,[])
  await offline.close()
}
// File names are deliberately unrelated to the titles in the books.
const pdfInfo={title:'Paper Lanterns',author:'Cabin Press'}
const epubInfo={title:'湖畔来信',author:'小屋编辑部'}

async function epub(page){
  // A converter-generated title page and the original cover it contains.
  const [wrapper,art]=await page.evaluate(()=>{
    const sheet=document.createElement('canvas')
    sheet.width=320;sheet.height=410
    const ctx=sheet.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,320,410)
    const book=document.createElement('canvas')
    book.width=90;book.height=135
    const ink=book.getContext('2d')
    ink.fillStyle='#b26536';ink.fillRect(0,0,90,135)
    ink.fillStyle='#303920';ink.fillRect(60,6,7,80)
    ctx.drawImage(book,115,20)
    ctx.fillStyle='#222';ctx.fillRect(100,180,120,10)
    return [sheet,book].map(c=>c.toDataURL('image/png').split(',')[1])
  })
  const zip=new JSZip()
  zip.file('mimetype','application/epub+zip',{compression:'STORE'})
  zip.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file('cover.png',wrapper,{base64:true})
  zip.file('print.png',art,{base64:true})
  zip.file('front.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="print.png"/></body></html>')
  const pages=[1,2,3,4]
  zip.file('book.opf',`<package version="3.0" xmlns="http://www.idpf.org/2007/opf">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title>${epubInfo.title}</dc:title><dc:creator>${epubInfo.author}</dc:creator>
    </metadata>
    <manifest><item id="art" href="cover.png" media-type="image/png" properties="cover-image"/>
    <item id="front" href="front.xhtml" media-type="application/xhtml+xml"/>
    <item id="print" href="print.png" media-type="image/png"/>
    ${pages.map(n=>'<item id="c'+n+'" href="'+n+'.xhtml" media-type="application/xhtml+xml"/>').join('')}</manifest>
    <spine>${pages.map(n=>'<itemref idref="c'+n+'"/>').join('')}</spine><guide><reference type="cover" href="front.xhtml"/></guide></package>`)
  for(const n of pages)zip.file(n+'.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>章节 '+n+'</h1><p>书页测试</p><script>window.unexpected=true</script></body></html>')
  return zip.generateAsync({type:'nodebuffer'})
}
function pdf(){
  const file=new jsPDF()
  file.setProperties(pdfInfo)
  for(let n=0;n<4;n++){
    if(n) file.addPage()
    file.text('Page '+(n+1),10,40)
  }
  return Buffer.from(file.output('arraybuffer'))
}

async function checkWidths(page,route){
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:850})
    await page.evaluate(()=>document.fonts.ready)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+' overflows at '+width)
  }
}

async function checkCovers(page,selector,count,sample=false){
  const images=page.locator(selector)
  assert.equal(await images.count(),count)
  for(const image of await images.all()){
    assert(await image.evaluate(async (img,sample)=>{
      await img.decode()
      // Decoding may finish before the load listener has adjusted the book's geometry.
      if(!img.classList.contains('art')&&!img.closest('.book').style.getPropertyValue('--cover-ratio')){
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      }
      const cover=img.closest('.cover')
      const ratio=img.naturalWidth/img.naturalHeight
      const intact=sample || (getComputedStyle(img).objectFit==='contain'
        && Math.abs(cover.clientWidth - cover.clientHeight*ratio) <= 1 + ratio)
      return img.naturalWidth>0 && (sample || !cover.textContent.trim()) && intact
        && img.clientWidth>=cover.clientWidth && img.clientHeight>=cover.clientHeight
    },sample),selector+' must fill the book and leave uploaded covers unlabelled')
  }
}

async function checkSampleCovers(page,shelf){
  await checkCovers(page,shelf+' .cover img.art',samples.length,true)
  for(const {id,title,subtitle} of samples){
    const copy=page.locator(shelf+' .volume[data-book-id="'+id+'"] .cover .sample-copy')
    assert.equal(await copy.locator('b.sample-title:visible').textContent(),title)
    assert.equal(await copy.locator('small.sample-subtitle:visible').textContent(),subtitle)
  }
}

async function horizontalOffset(page,sign=0){
  const result=await page.evaluate(async direction=>{
    const read=()=>{
      const transform=getComputedStyle(document.querySelector('#lights')).transform
      return transform==='none' ? 0 : new DOMMatrixReadOnly(transform).m41
    }
    let previous=read()
    const end=performance.now()+7000
    while(performance.now()<end){
      await new Promise(resolve=>requestAnimationFrame(resolve))
      const x=read()
      if(x===previous && Math.abs(x)>.1 && (!direction || Math.sign(x)===direction))return x
      previous=x
    }
    throw Error('No stable displacement in the expected direction')
  },sign)
  const horizontal=await page.locator('#lights,#lights>span,.landscape>*,.hero h1').evaluateAll(nodes=>
    nodes.every(node=>{
      const transform=getComputedStyle(node).transform
      if(transform==='none')return true
      const matrix=new DOMMatrix(transform)
      matrix.m41=0
      return matrix.isIdentity
    }))
  assert(horizontal,'only horizontal translation is allowed in the hero')
  return result
}

async function checkTilt(page){
  await page.locator('#volumes .volume').first().waitFor()
  assert.equal(await page.locator('#tilt').count(),0)
  const tilt=gamma=>page.evaluate(async angle=>{
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:0,beta:30,gamma:angle}))
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  },gamma)
  const still=()=>page.locator('#lights').evaluate(el=>!el.style.transform || new DOMMatrixReadOnly(el.style.transform).isIdentity)
  await tilt(8)
  await tilt(8.1)
  assert(await still(),'initial grip and small sensor fluctuations must keep the composition still')
  await tilt(-16)
  const left=await horizontalOffset(page)
  assert(Math.abs(left)>18,'phone parallax should be more pronounced than desktop')
  await tilt(32)
  await horizontalOffset(page,-Math.sign(left))
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForFunction(()=>!document.querySelector('#lights').style.transform)
  await tilt(-25)
  await tilt(25)
  assert(await still(),'reduced motion must disable tilt')
}

async function checkHero(page){
  await page.evaluate(()=>document.fonts.ready)
  const hero=await page.locator('#home').boundingBox()
  const move=(x,y=.4)=>page.mouse.move(hero.x+x*hero.width,hero.y+hero.height*y)
  const controls=()=>page.locator('#navigation,.hero .action,#theme').evaluateAll(nodes=>
    nodes.map(node=>node.getBoundingClientRect().toJSON()))
  const fixed=await controls()

  // Reduced motion is the initial preference of this browser context.
  await move(.9)
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await page.locator('#lights').evaluate(el=>el.style.transform),'')

  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
  await move(.1)
  const left=await horizontalOffset(page)
  await move(.9)
  const right=await horizontalOffset(page,-Math.sign(left))
  await move(.9,.8)
  assert.equal(await horizontalOffset(page),right,'vertical movement must not change the view')
  assert.deepEqual(await controls(),fixed,'moving scenery must not move the main links')
  await page.click('#theme')
  assert(await page.locator('html.dark').count())
  await page.mouse.move(hero.x+hero.width/2,hero.y+hero.height+12)
  await page.waitForFunction(()=>!document.querySelector('#lights').style.transform)
  await page.click('.hero .action[href="#books"]')
  await page.waitForURL('**/#books')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.click('#navigation a[href="#home"]')
  await page.waitForURL('**/#home')
}

async function checkLocalFilm(page){
  assert(await page.isVisible('#film'))
  assert.equal(await page.getAttribute('#local','aria-pressed'),'true')
  assert.equal(await page.locator('#b-player iframe').count(),0)
}

async function checkPlayer(page) {
  const audio=page.locator('#radio audio')
  const title=page.locator('#song')
  assert.equal(await title.innerText(),tracks[0].title)
  assert.equal(await audio.getAttribute('src'),'/assets/music/'+tracks[0].file+'.mp3')
  await page.click('#radio-next')
  assert.equal(await title.innerText(),tracks[1].title)
  await page.waitForFunction(()=>document.querySelector('#radio audio').currentTime>0)
  assert.equal(await audio.getAttribute('src'),'/assets/music/'+tracks[1].file+'.mp3')
  const {x,y}=await page.locator('#sound').boundingBox()
  await page.mouse.move(x+115,y+22)
  await page.mouse.down()
  await page.mouse.move(x+20,y+22,{steps:6})
  await page.mouse.up()
  assert.equal(await title.innerText(),tracks[0].title)
  assert.equal(await audio.getAttribute('src'),'/assets/music/'+tracks[0].file+'.mp3')
  await page.waitForFunction(()=>document.querySelector('#radio audio').currentTime>0)
  await page.click('#sound')
  await page.click('#home h1')
  assert(await audio.evaluate(el=>el.paused),'later clicks should respect a manual pause')
  await page.focus('#sound')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await title.innerText(),tracks[1].title)
  assert(await audio.evaluate(el=>el.paused))
}

try{
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const base='http://127.0.0.1:'+app.address().port
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',chromiumSandbox:true})
  const failures=[]
  const csp=[...(await readFile('netlify.toml','utf8')).matchAll(/Content-Security-Policy = "([^"]+)"/g)]
  async function page(options={}){
    const p=await browser.newPage({reducedMotion:'reduce',...options})
    p.setDefaultTimeout(10000)
    p.on('pageerror',err=>failures.push(err.message))
    p.on('response',r=>{
      if(r.status()>=400&&!(r.url().endsWith('/api/admin')&&r.status()===401))failures.push(r.status()+' '+r.url())
    })
    await p.route('**/*',async route=>{
      const req=route.request(),url=req.url()
      if(!url.startsWith(base+'/'))return route.abort()
      if(req.resourceType()!=='document')return route.continue()
      const response=await route.fetch()
      return route.fulfill({response,headers:{...response.headers(),'content-security-policy':csp[Number(url.includes('/admin/'))][1],'referrer-policy':'no-referrer'}})
    })
    return p
  }
  const admin=await page(),guest=await page()
  await guest.goto(base)
  await guest.locator('.volume').first().waitFor()
  assert.equal(await guest.locator('.volume').count(),6)
  await checkSampleCovers(guest,'#volumes')
  assert.equal(await guest.locator('a[href*="/admin"],a[href*="/dashboard"]').count(),0)
  await checkPlayer(guest)
  assert.equal(await guest.locator('#about p').innerText(),'我是绘可，开了一家影像馆。日常拍照、做设计，也喜欢把工作里重复的小事做成趁手的工具。')
  assert.equal(await guest.locator('.hero .place').count(),0)
  assert.match(await guest.locator('#clock').innerText(),/^\d{2}:\d{2}$/)
  assert.equal(await guest.locator('.work').count(),11)
  assert.equal(await guest.locator('#works a[href*="github.com"]').count(),0)
  assert.doesNotMatch(await guest.locator('#projects').innerHTML(),/图床|imgbed|image[- ]?bed/i)
  for(const [group,count] of Object.entries({desktop:5,web:4,story:2,all:11})){
    const button=guest.locator('[data-group="'+group+'"]')
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'),'true')
    assert.equal(await guest.locator('.work').count(),count)
    const links=await guest.locator('.work .launch').evaluateAll(as=>as.map(a=>a.getAttribute('href')))
    assert.deepEqual(links,projects.filter(p=>group==='all'||group===p.group).map(p=>p.detail))
  }
  for(const p of projects){
    const card=guest.locator('.work-'+p.art)
    assert.equal(await card.locator('.launch').getAttribute('href'),p.detail)
    assert.equal(p.detail,'/work/'+p.slug+'/')
    if(p.slug==='ipcontrol'){
      await card.locator('.download').click()
      await guest.waitForURL(base+p.detail+'#downloads')
      assert(await guest.locator('#downloads').isVisible())
      await guest.goto(base)
    }else if(p.url) assert.equal(await card.locator('.source').getAttribute('href'),p.url)
    else assert.equal(await card.locator('a').count(),1)
    await card.locator('.launch').click()
    await guest.waitForURL(base+p.detail)
    if(p.slug==='fengsha'){
      assert.match(await guest.title(),/涓滴成海.*风沙纪元/)
      assert.equal(await guest.locator('h1 img').getAttribute('alt'),p.title+' · '+p.name)
      assert.equal(await guest.locator('button[data-pv]').count(),3)
      assert.deepEqual(await guest.locator('footer a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),
        ['https://crous.top/#projects','#home'])
    }else assert.equal(await guest.locator('h1').innerText(),p.name)
    if(p.url) assert.equal(await guest.getAttribute('.actions .button','href'),p.url)
    const repo=guest.locator('a.repo')
    if(p.repo){
      assert.equal(await repo.getAttribute('href'),'https://github.com/CrimeCarnival/'+p.repo)
      assert.equal(await repo.getAttribute('target'),'_blank')
      assert.match(await repo.getAttribute('rel'),/noopener/)
      assert(await repo.isVisible())
    }else assert.equal(await repo.count(),0)
    if(p.slug==='sfxhome')assert(await guest.locator('a[href*="/mac-v0.3.2/"]').isVisible())
    if(p.slug==='ipcontrol'){
      await guest.locator('#watch[href]').waitFor()
      assert.match(await guest.innerText('.edition'),/v1\.0\.11/)
      assert.equal(await guest.locator('#availability').count(),0)
      assert.deepEqual(await guest.locator('.packages a:visible').evaluateAll(as=>as.map(a=>a.href)),ipControlPackages)
      await guest.click('.download-links summary')
      assert.equal(await guest.locator('.package-info code:visible').count(),3)
      await checkWidths(guest,p.detail)
      await guest.click('.download-links summary')
      assert.equal(await guest.getAttribute('#watch','href'),'https://www.bilibili.com/video/BV1Jc2uz4Eiw/')
      await checkLocalFilm(guest)
      await guest.click('#bili')
      assert.match(await guest.getAttribute('#b-player iframe','src'),/^https:\/\/player\.bilibili\.com\/player\.html\?bvid=BV1Jc2uz4Eiw&/)
      await guest.click('#local')
      await checkLocalFilm(guest)
      const src=await guest.getAttribute('video#film[controls]','src')
      assert.equal(src,'/assets/ipcontrol.mp4')
      const clip=await guest.request.get(base+src,{headers:{Range:'bytes=0-31'}})
      assert.equal(clip.status(),206)
      assert.equal(clip.headers()['content-type'],'video/mp4')
      assert.equal((await clip.body()).length,32)
    }
    await checkWidths(guest,p.detail)
    const name=installers[p.slug]
    const bundle=name && await stat('installers/'+name).catch(error=>{
      if(error.code!=='ENOENT') throw error
    })
    const download=guest.locator('#download')
    const available=Boolean(bundle||published[p.slug]||p.group==='web')
    assert.equal(await download.isVisible(),available,p.slug+' software download')
    if(available)assert.match(await guest.textContent(p.slug==='ipcontrol'?'#download-title':'#download'),/下载软件/)
    if(p.group==='web')await checkOfflineTool(guest,p.slug)
    else if(!bundle&&published[p.slug])assert.equal(await download.getAttribute('href'),published[p.slug])
    else if(!available&&p.group==='desktop')assert(await guest.locator('#availability').isVisible())
    if(bundle){
      const href=await download.getAttribute('href')
      assert.equal(href,'/downloads/'+name)
      const head=await guest.request.head(base+href)
      assert.equal(head.status(),200)
      assert.equal(Number(head.headers()['content-length']),bundle.size)
      assert.equal(head.headers()['content-disposition'],'attachment')
    }
    await guest.setViewportSize({width:1280,height:720})
    await guest.goto(base)
  }
  await guest.locator('#volumes .volume').first().waitFor()
  await checkHero(guest)
  await guest.click('[data-search="all"]')
  await guest.fill('.browse input','山居')
  await guest.click('.result')
  await guest.locator('.cr-next:enabled').waitFor()
  await guest.keyboard.press('ArrowRight')
  await guest.waitForFunction(()=>document.querySelector('.cr-go').value==='3')
  await guest.keyboard.press('Escape')
  await guest.locator('.cr-reader').waitFor({state:'detached'})

  // Exercise an actual shared-book transition, then repeat with reduced motion and touch.
  await guest.emulateMedia({reducedMotion:'no-preference'})
  const libraryButton='[data-search="books"]'
  await guest.click(libraryButton)
  await guest.locator('.vl-room[open] .vl-panorama.vl-ready').waitFor()
  assert.equal(await guest.locator('.vl-slot').count(),6)
  await checkSampleCovers(guest,'.vl-slot')
  await guest.waitForFunction(()=>document.querySelector('.vl-slot').getAnimations().every(a=>
    a.effect.getTiming().iterations===Infinity || a.playState==='finished'))
  await guest.click('.vl-filter[data-kind=reading]')
  assert.equal(await guest.locator('.vl-slot').count(),1)
  await guest.click('.vl-slot .volume')
  await guest.waitForFunction(()=>document.querySelector('.cr-go')?.value==='3')
  await guest.goBack()
  await guest.locator('.cr-reader').waitFor({state:'detached'})
  await guest.locator('.vl-room[open] .vl-ribbon').waitFor()
  await guest.goBack()
  await guest.locator('.vl-room').waitFor({state:'detached'})
  assert(await guest.locator(libraryButton).evaluate(el=>el===document.activeElement))
  await guest.emulateMedia({reducedMotion:'reduce'})

  const phoneOptions={viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'no-preference'}
  // Exercise both permission models independently of the host Chrome version.
  for(const permission of ['granted','denied']){
    const gated=await page(phoneOptions)
    await gated.addInitScript(permission=>{
      window.tiltRequests=[]
      Object.defineProperty(DeviceOrientationEvent,'requestPermission',{value:async()=>{
        window.tiltRequests.push(navigator.userActivation.isActive)
        return permission
      }})
      const play=HTMLMediaElement.prototype.play
      window.playAttempts=0
      HTMLMediaElement.prototype.play=function(){
        if(++window.playAttempts===1)return Promise.reject(new DOMException('Gesture required','NotAllowedError'))
        return play.call(this)
      }
    },permission)
    await gated.goto(base)
    await gated.locator('#radio:visible').waitFor()
    assert.equal(await gated.evaluate(()=>window.playAttempts),1)
    assert.equal(await gated.innerText('#song'),tracks[0].title)
    if(permission==='denied')await gated.tap('#theme')
    assert.deepEqual(await gated.evaluate(()=>window.tiltRequests),[])
    await gated.touchscreen.tap(114,204)
    await gated.waitForFunction(()=>document.querySelector('#radio audio').currentTime>0)
    await gated.tap('#sound')
    await gated.touchscreen.tap(114,204)
    assert.deepEqual(await gated.evaluate(()=>window.tiltRequests),[true])
    assert.equal(await gated.evaluate(()=>window.playAttempts),2)
    assert(await gated.locator('audio').evaluate(el=>el.paused))
    if(permission==='granted')await checkTilt(gated)
    await gated.close()
  }

  const mobile=await page(phoneOptions)
  await mobile.addInitScript(()=>{
    localStorage.setItem('crous-tilt','off')
    Object.defineProperty(DeviceOrientationEvent,'requestPermission',{value:undefined})
  })
  await mobile.goto(base)
  await checkTilt(mobile)
  await mobile.tap(libraryButton)
  await mobile.locator('.vl-slot').first().waitFor()
  assert.equal(await mobile.locator('.vl-slot').count(),6)
  for(const width of [390,320]){
    await mobile.setViewportSize({width,height:844})
    assert(await mobile.locator('.vl-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),'Library overflows at '+width)
  }
  await mobile.tap('.vl-view')
  await mobile.fill('.vl-search input','浮光')
  assert.equal(await mobile.locator('.vl-record').count(),1)
  await mobile.tap('.vl-record')
  await mobile.locator('.cr-next:enabled').waitFor()
  await mobile.tap('.cr-next')
  await mobile.waitForFunction(()=>document.querySelector('.cr-go').value==='2')
  await mobile.tap('.cr-back')
  await mobile.locator('.vl-record .vl-ribbon').waitFor()
  assert.equal(await mobile.inputValue('.vl-search input'),'浮光')
  await mobile.tap('.vl-clear')
  assert.equal(await mobile.locator('.vl-record').count(),6)
  await mobile.tap('.vl-back')
  await mobile.locator('.vl-room').waitFor({state:'detached'})
  await mobile.close()

  await admin.goto(base+'/admin/')
  await admin.fill('#password',password)
  await admin.click('#login button[type=submit]')
  await admin.locator('#studio:visible').waitFor()
  await checkMusic(admin,guest,base,checkWidths)
  await admin.click('[data-nav=settings]')
  await admin.fill('[name=ipControlUrl]',ipControlUrl)
  await admin.fill('[name=sfxhome]','https://example.org/sound.exe')
  await admin.fill('[name=bilibili]',promo)
  await admin.uncheck('[name=showSamples]')
  await admin.click('#preferences button[type=submit]')
  await admin.getByText('设置已保存',{exact:true}).waitFor()
  await guest.goto(base+'/work/sfxhome/')
  await guest.locator('#download[href="https://example.org/sound.exe"]').waitFor()
  assert(await guest.locator('#checksum').isHidden())
  assert.equal(await guest.getAttribute('#download','download'),null)
  assert(await guest.locator('a[href*="/mac-v0.3.2/"]').isVisible())
  await guest.goto(base)
  await admin.click('[data-nav=books]')
  async function add(name,buffer,mimeType,metadata){
    await admin.click('#add')
    await admin.setInputFiles('#book-file',{name,buffer,mimeType})
    await admin.locator('#file-text',{hasText:name}).waitFor()
    await admin.waitForFunction(()=>document.querySelector('#cover').value.startsWith('/api/files/') && document.querySelector('#preview-image').naturalWidth>0)
    assert.equal(await admin.inputValue('#edit-form [name=title]'),metadata.title)
    assert.equal(await admin.inputValue('#edit-form [name=author]'),metadata.author)
    if(metadata===epubInfo)assert.deepEqual(await admin.locator('#preview-image').evaluate(img=>[img.naturalWidth,img.naturalHeight]),[90,135])
    await admin.click('#publish')
    await admin.locator('#collection').waitFor()
  }
  await add('纸页.pdf',pdf(),'application/pdf',pdfInfo)
  await add('书信.epub',await epub(admin),'application/epub+zip',epubInfo)
  await admin.click('#add')
  await admin.fill('input[name=title]','外部阅读')
  await admin.click('[data-source=link]')
  await admin.fill('input[name=url]','https://example.org/read')
  await admin.click('#publish')
  await admin.locator('#collection').waitFor()
  await admin.click('[data-nav=posts]')
  await admin.click('#add')
  await admin.fill('input[name=title]','图文验收')
  await admin.fill('#content','**测试正文**<script>window.unexpected=true</script>')
  await admin.setInputFiles('#inline-file','site/assets/sunset.webp')
  await admin.waitForFunction(()=>document.querySelector('#content').value.includes('/api/files/'))
  await admin.click('#draft')
  await admin.locator('#collection').waitFor()
  await guest.reload({waitUntil:'networkidle'})
  assert.equal(await guest.locator('.volume').count(),3)
  await checkCovers(guest,'#volumes .cover img',2)
  assert.equal(await guest.locator('#volumes .cover.fallback').textContent(),'')
  assert.equal(await guest.locator('#volumes .volume:has(.fallback)').getAttribute('aria-label'),'打开《外部阅读》')
  assert.equal(await guest.locator('.entry').count(),0)
  await guest.click(libraryButton)
  for(const [format,info] of [['pdf',pdfInfo],['epub',epubInfo]]){
    await guest.click('.vl-filter[data-kind="'+format+'"]')
    assert.equal(await guest.locator('.vl-slot').count(),1)
    assert.equal(await guest.getAttribute('.vl-slot .volume','title'),info.title+' · '+info.author)
    await checkCovers(guest,'.vl-slot .cover img',1)
  }
  await guest.keyboard.press('Escape')
  await guest.locator('.vl-room').waitFor({state:'detached'})
  await guest.click('.work-6 .launch')
  await guest.waitForURL(base+'/work/ipcontrol/')
  await guest.locator('#download[href="'+ipControlUrl+'"]').waitFor()
  await guest.click('.download-links summary')
  assert(await guest.locator('#checksum').isHidden())
  assert.equal(await guest.locator('.package-info code:visible').count(),2)
  assert.deepEqual(await guest.locator('.packages a').evaluateAll(as=>as.map(a=>a.href)),[ipControlUrl,...ipControlPackages.slice(1)])
  assert.equal(await guest.getAttribute('#download','href'),ipControlUrl)
  await guest.locator('#watch[href]').waitFor()
  assert.equal((await guest.getAttribute('#watch','href')).replace(/\/$/,''),'https://www.bilibili.com/video/'+promo)
  await checkLocalFilm(guest)
  await guest.goto(base)
  admin.on('dialog',d=>d.accept())
  await admin.click('.toggle')
  await admin.locator('.status.live').first().waitFor()
  await guest.reload()
  await guest.click('.entry')
  await guest.locator('.post article strong').waitFor()
  await guest.locator('.post img').scrollIntoViewIfNeeded()
  await guest.waitForFunction(()=>document.querySelector('.post img').naturalWidth>0)
  assert.equal(await guest.locator('.post script').count(),0)
  assert.match(guest.url(),/#note\//)
  await guest.reload()
  await guest.locator('.post article strong').waitFor()
  await guest.click('#panel .close')
  await guest.waitForURL('**/#notes')
  await guest.click('.volume[title^="外部阅读"]')
  assert.equal(await guest.getAttribute('#panel .pill','href'),'https://example.org/read')
  await guest.keyboard.press('Escape')
  for(const [name,selector] of [[epubInfo.title,'.cr-flow'],[pdfInfo.title,'.cr-plate img']]){
    await guest.click('.volume[title^="'+name+'"]')
    await guest.locator(selector).first().waitFor()
    await guest.click('.cr-next')
    await guest.waitForFunction(()=>document.querySelector('.cr-go').value==='3')
    await guest.click('.cr-back')
    assert.equal(await guest.evaluate(()=>window.unexpected),undefined)
  }
  for(const route of ['/','/projects/image/','/projects/script/','/projects/audio/','/library.html']){
    await guest.goto(base+route)
    await checkWidths(guest,route)
  }
  await guest.route('**/api/content',r=>r.abort(),{times:1})
  await guest.goto(base)
  await guest.locator('#notice button').waitFor()
  assert.equal(await guest.locator('.volume').count(),0)
  assert(await guest.isDisabled(libraryButton))
  await guest.click('#notice button')
  await guest.locator('.volume').first().waitFor()
  assert(await guest.isEnabled(libraryButton))
  assert.equal(await guest.locator('.volume').count(),3)

  // Two independent sessions. Nothing in this test touches a real admin password.
  const phone=await page({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await phone.goto(base+'/admin/#change-password')
  await phone.fill('#password',password)
  await phone.click('#login button[type=submit]')
  await phone.locator('#current-password:visible').waitFor()
  assert(await phone.locator('#current-password').evaluate(el=>el===document.activeElement))
  await checkWidths(phone,'/admin/#change-password')
  await phone.setViewportSize({width:390,height:844})
  const nextPassword=randomBytes(25).toString('hex')
  const submitPassword='#change-password button[type=submit]'
  await phone.fill('#current-password',password)
  await phone.fill('#new-password',nextPassword)
  await phone.fill('#confirm-password',nextPassword+'0')
  await phone.click(submitPassword)
  await phone.locator('#password-error:visible').waitFor()
  await phone.fill('#confirm-password',nextPassword)
  await phone.click(submitPassword)
  await phone.locator('#password-success:visible').waitFor()
  assert(await phone.locator('#change-password .secret input').evaluateAll(fields=>
    fields.every(input=>!input.value&&input.type==='password')))
  assert.equal((await admin.request.get(base+'/api/admin')).status(),401)
  assert.equal((await phone.request.get(base+'/api/admin')).status(),401)
  assert.equal((await phone.request.post(base+'/api/login',{headers:{Origin:base},data:{password}})).status(),401)
  await phone.fill('#password',nextPassword)
  await phone.click('#login button[type=submit]')
  await phone.locator('#studio:visible').waitFor()
  await phone.click('[data-nav=settings]')
  await phone.click('#password-jump')
  assert(await phone.locator('#current-password').evaluate(el=>el===document.activeElement))
  assert.equal(await phone.inputValue('[name=ipControlUrl]'),ipControlUrl)
  await phone.close()
  assert.deepEqual(failures,[])
  console.log('Chrome acceptance passed, using isolated administrator and guest sessions.')
}finally{
  await browser?.close()
  app.close()
  await rm(dir,{force:true,recursive:true})
}
