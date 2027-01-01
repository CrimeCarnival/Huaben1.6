import {cp, readFile, writeFile} from 'node:fs/promises'

export const sfxAssets = ['trailer.mp4','poster.webp','lock.mp3','charge.mp3','ignite.mp3',
  'peaks.json','find.png','audition.png','select.png','studio.css','studio.js','field.js','symbol.svg']

export async function buildSfxHome(p, next, file, dir) {
  const repo = 'https://github.com/CrimeCarnival/' + p.repo
  const ext = 'target="_blank" rel="noopener noreferrer"'
  const windows = file.url.startsWith('/') ? 'download' : ext
  const mac = repo + '/releases/download/mac-v0.3.2/SFXhome-macOS-0.3.2-universal.zip'
  const peaks = JSON.parse(await readFile('site/sfxhome/peaks.json','utf8'))
  const clips = [
    ['lock','机械锁定',1.1], ['charge','能量蓄积',2.8], ['ignite','引擎点火',4],
    ['wind','林间风',3], ['knock','木门轻叩',3], ['rain','小雨',3]
  ]
  for(const [index,[name]] of clips.slice(3).entries()){
    const {pcm,values}=texture(index)
    await writeFile(dir+name+'.wav',pcm)
    peaks[name]=values
  }
  const steps = [
    ['find','跨目录找声音','把录音硬盘和项目文件夹加入同一个索引。用关键词缩小范围，在本地标签库里还可以组合标签搜索。'],
    ['audition','边听边切换','按空格试听，用上下键快速换一条。对照波形听起伏，支持 WAV、MP3、FLAC 和 AIFF 等格式。'],
    ['select','只取需要的几秒','在 Mac 版的大波形上拖选，微调入点和出点，存成独立的 WAV。原始录音留在原处。']
  ]
  await Promise.all(sfxAssets.map(name => cp('site/sfxhome/'+name,dir+name)))
  const page = await readFile('site/sfxhome/page.html','utf8')
  const pieces = {
    WINDOWS: 'href="'+file.url+'" '+windows, MAC: mac, EXTERNAL: ext, REPO: repo,
    VERSION: file.version, SIZE: file.size, HASH: file.sha256, NEXT: next.detail, NEXTNAME: next.title,
    CLIPS: clips.map(([id,name,d],i) =>
      '<button type="button" data-clip="'+id+'" data-duration="'+d+'" aria-pressed="'+(i===0)+'">'+name+'</button>').join(''),
    PEAKS: JSON.stringify(peaks),
    STEPS: steps.map(([id,title,body],i) =>
      '<button type="button" data-image="'+id+'" aria-pressed="'+(i===0)+'"><span>0'+(i+1)+'</span><strong>'+title+'</strong><p>'+body+'</p></button>').join('')
  }
  await writeFile(dir+'index.html',page.replace(/\{\{([A-Z]+)\}\}/g,(_,k)=>pieces[k]))
}

// Keep the original three cabin textures alongside the film clips. Generate PCM and
// its matching preview once at build time, so all six clips share native controls.
function texture(index) {
  const rate=24000, samples=new Float32Array(3*rate)
  let slow=0,tail=0,seed=5813+index
  function noise01(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }
  for(let k=0;k<samples.length;k++){
    const t=k/rate, noise=noise01()*2-1
    slow=.949*slow+.051*noise
    tail=noise01()<.002?noise01():tail*.971
    const elapsed=t-.25-Math.floor((t-.25)/.78)*.78
    const s=index===0?slow*(.65+.45*Math.sin(t*5)):
      index===1?Math.exp(-23*elapsed)*(.36*Math.sin(elapsed*1100)+.22*noise):
      noise*(.04+.23*tail)
    samples[k]=s*Math.min(1,t*20,(3-t)*20)
  }
  const pcm=Buffer.alloc(44+samples.length*2)
  pcm.write('RIFF')
  pcm.writeUInt32LE(pcm.length-8,4)
  pcm.write('WAVEfmt ',8)
  pcm.writeUInt32LE(16,16)
  pcm.writeUInt16LE(1,20)
  pcm.writeUInt16LE(1,22)
  pcm.writeUInt32LE(rate,24)
  pcm.writeUInt32LE(rate*2,28)
  pcm.writeUInt16LE(2,32)
  pcm.writeUInt16LE(16,34)
  pcm.write('data',36)
  pcm.writeUInt32LE(pcm.length-44,40)
  const envelope=Array(144).fill(0)
  samples.forEach((v,k)=>{
    pcm.writeInt16LE(Math.round(v*32767),44+k*2)
    const i=Math.floor(k*144/samples.length)
    envelope[i]=Math.max(envelope[i],Math.abs(v))
  })
  const max=Math.max(...envelope)
  return {pcm,values:envelope.map(v=>Number((v/max).toFixed(5)))}
}
