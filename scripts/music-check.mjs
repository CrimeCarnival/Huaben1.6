// Use only the bundled music and the temporary server created by e2e.mjs.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

function syncSize(n){
  return Buffer.from([n>>>21,n>>>14&127,n>>>7&127,n&127])
}
function frame(key,bytes){
  return Buffer.concat([Buffer.from(key),syncSize(bytes.length),Buffer.alloc(2),bytes])
}
async function taggedFile(){
  const cover=await readFile('site/assets/music/daylight.jpg')
  const body=Buffer.concat([
    frame('TIT2',Buffer.from('\x03测试乐曲')),
    frame('APIC',Buffer.concat([Buffer.from('\x03image/jpeg\x00\x03\x00'),cover])),
    frame('TXXX',Buffer.from('\x03private-note\0not-for-publishing'))
  ])
  const plain=await readFile('site/assets/music/daylight.mp3')
  return {plain,buffer:Buffer.concat([Buffer.from('ID3\x04\0\0'),syncSize(body.length),body,plain])}
}

export async function checkMusic(admin,guest,base,checkWidths){
  await admin.goto(base+'/admin/#music')
  const rows=admin.locator('#music-list .track-row')
  await rows.first().waitFor()
  assert.equal(await rows.count(),2)
  await checkWidths(admin,'/admin/#music')
  await admin.setViewportSize({width:1280,height:900})
  const {plain,buffer}=await taggedFile()
  await admin.setInputFiles('#music-file',[
    {name:'file.mp3',mimeType:'audio/mpeg',buffer},
    {name:'无标签音乐.mp3',mimeType:'audio/mpeg',buffer:await readFile('site/assets/music/half-beat.mp3')}
  ])
  await rows.nth(3).waitFor()
  const third=rows.nth(2)
  assert.equal(await third.locator('.track-title').inputValue(),'测试乐曲')
  assert.equal(await rows.last().locator('.track-title').inputValue(),'无标签音乐')
  assert.equal(await third.locator('.track-art img').evaluate(async el=>{await el.decode();return el.naturalWidth}),360)
  await third.locator('.track-title').fill('测试新歌名')
  await third.locator('.track-file').setInputFiles('site/assets/sunset.webp')
  await admin.waitForFunction(()=>document.querySelectorAll('.track-art img')[2].naturalWidth>1000)
  await rows.last().locator('[type=checkbox]').uncheck()
  await third.locator('.track-up').click()
  await rows.nth(1).locator('.track-up').click()
  assert.equal(await rows.first().locator('.track-title').inputValue(),'测试新歌名')
  const save=async()=>{
    const pending=admin.waitForResponse(r=>r.url()===base+'/api/music'&&r.request().method()==='PUT')
    await admin.click('#music-save')
    assert.equal((await pending).status(),200)
    await admin.waitForFunction(()=>!document.querySelector('#music-workspace').inert)
  }
  await save()
  await admin.reload()
  await rows.first().waitFor()
  assert.equal(await rows.count(),4)
  assert.equal(await rows.first().locator('.track-title').inputValue(),'测试新歌名')
  const {music}=await (await admin.request.get(base+'/api/admin')).json()
  assert.equal(music.at(-1).published,false)
  assert.equal((await guest.request.get(base+music.at(-1).url)).status(),404)
  const live=await(await guest.request.get(base+'/api/content')).json()
  assert.deepEqual(live.music.map(m=>m.title),['测试新歌名','今日阳光正好','风停了半拍'])
  assert.deepEqual(await(await guest.request.get(base+live.music[0].cover)).body(),await readFile('site/assets/sunset.webp'))
  const song=base+live.music[0].url
  const part=await guest.request.get(song,{headers:{Range:'bytes=0-31'}})
  assert.deepEqual(await part.body(),plain.subarray(0,32))
  await guest.goto(base)
  await guest.waitForSelector('#radio:visible')
  assert.equal(await guest.innerText('#song'),'测试新歌名')
  const player=guest.locator('#radio audio')
  assert.equal(await player.getAttribute('src'),live.music[0].url)
  if(await player.evaluate(el=>el.paused))await guest.click('#sound')
  await guest.waitForFunction(()=>document.querySelector('#radio audio').currentTime>.05)
  await guest.locator('#radio audio').evaluate(el=>el.currentTime=300)
  await guest.waitForFunction(()=>document.querySelector('#radio audio').currentTime>300.1)
  await guest.click('#sound')
  for(const toggle of await admin.locator('#music-list input[type=checkbox]').all())await toggle.uncheck()
  await save()
  await guest.reload()
  await guest.waitForSelector('#volumes .volume')
  assert(await guest.locator('#radio').isHidden())
}
