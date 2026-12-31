import {cp,mkdir,writeFile} from 'node:fs/promises'
import {projects} from '../site/projects.js'

// Static copy stays available if the optional settings service is offline.
const pages={
  ipcontrol:{
    tone:'#9ed5f6', shade:'#152e46', line:'一套键鼠，两台电脑。',
    demo:'看一段跨屏操作', note:'功能动画演示。两台电脑需使用兼容版本，在同一可信局域网配对并开启相应控制权限。',
    points:[['跨过屏幕边缘','按桌面上的实际位置排列两块屏幕。光标从 Windows 滑到 iMac，继续用原来的键盘输入。'],['双指浏览照片','妙控板连接 Mac，双指纵向滑动可翻看 Windows 相册。启用轻点与双指辅助点按后，还可以打开右键菜单。'],['把日落带回来','选中照片，拖回另一台设备。跨屏传输需要两端均开启相应权限。']],
    widget:`<div class="player">
      <video id="film" controls playsinline preload="none" poster="/assets/ipcontrol.jpg" src="/assets/ipcontrol.mp4" aria-label="IPControl 功能动画"></video>
      <div id="b-player" hidden></div>
      </div>
      <div id="sources" class="choices" role="group" aria-label="选择视频来源" hidden><button id="local" aria-pressed="true">本站播放</button><button id="bili" aria-pressed="false">B 站播放</button><a id="watch" target="_blank" rel="noreferrer">去 B 站观看 ↗</a></div>
      <div id="film-status" role="status"></div>
      <div class="chapters"><button data-jump="4">00:04　跨屏打字</button><button data-jump="12">00:12　妙控板</button><button data-jump="20">00:20　拖动照片</button></div>`
  },
  sfxhome:{
    tone:'#ffd085', shade:'#352418', line:'听见你在找的那一秒。',
    demo:'试试波形试听', note:'点选音效，再点击波形定位。这里用浏览器合成三段短音效，安装包中的素材由你自己导入。',
    points:[['多目录入库','分别添加录音硬盘和项目文件夹。把不同位置的素材放进同一份索引。'],['先看，再听','通过波形找到开头的瞬态或安静的尾音。支持 WAV、MP3、FLAC 和 AIFF 等格式。'],['留下选中的声音','给同类音效加标签，把常用片段放入收藏。标签可导出成 JSON，保留原始声音文件。']],
    widget:`<div class="choices" id="sounds"><button aria-pressed="true">林间风</button><button aria-pressed="false">木门轻叩</button><button aria-pressed="false">小雨</button></div>
      <div class="signal"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="3" step=".01" value="0" aria-label="调整试听位置"></div><div class="playstrip"><button id="listen">▶　试听</button><output>0.00 / 3.00 s</output></div>`
  },
  'remote-control':{
    tone:'#a8def8',shade:'#142f39',line:'手里的手机，桌上的鼠标。',
    demo:'在触控板上试一试',note:'滑动或用方向键移动光标，双击或按回车选中位置。演示仅在网页中运行，不会连接设备。',
    points:[['手势操作','把 iPhone 当作触控板。单指滑动移动光标，双击模拟鼠标左键。'],['输入和快捷键','用手机键盘输入文字，发送常用短语，调节音量或切换窗口。'],['在家里使用','原型支持 macOS 和 Windows 电脑端。现阶段缺少配对和传输加密，仅适用于可信局域网。']],
    widget:`<div class="track" tabindex="0" role="group" aria-label="触控板模拟区"><svg viewBox="0 0 24 28" aria-hidden="true"><path d="M2 2 L21 17 L12 17 L7 25 Z" fill="currentColor" stroke="#162433" stroke-width="1.8"/></svg><output aria-live="polite">在此滑动</output></div>`
  },
  'league-cooldown':{
    tone:'#f4c77b',shade:'#192a46',line:'从急速，算到下一秒。',
    demo:'冷却时间换算',note:'调整基础冷却与技能急速。此处只演示通用换算，特殊机制以游戏内数据为准。',
    points:[['分清两队','红蓝双方各保留五个位置，分别记录队员的技能急速。'],['逐项换算','按 Q、W、E、R 记录基础冷却。实际冷却 = 基础冷却 ÷ (1 + 技能急速 ÷ 100)。'],['闪现提醒','手动记录使用时间，查看下一次可用时机。本工具为独立作品，分发包内部分说明仍标为 2.1。']],
    widget:`<div class="timer"><output id="seconds" aria-live="polite">8.00<small> 秒</small></output><div><label>基础冷却 <b>12 秒</b><input type="range" min="1" max="180" value="12" id="cool"></label><label>技能急速 <b>50</b><input type="range" min="0" max="200" value="50" id="haste"></label></div></div>`
  },
  ysmpro:{
    tone:'#f0bcd5',shade:'#3b1b32',line:'把每句台词，送到话筒前。',
    demo:'按角色提取台词',note:'用原创片段模拟选角和提取。示例不会访问你的真实剧本。',
    points:[['从剧本开始','在获准使用的剧本页面扫描文本，识别配音角色。'],['只留自己的词','用可移动、可收起的面板选择角色，核对台词，再发送到 Windows 桌面端。'],['安装前留意','剧本输送机需要用户脚本与浏览器扩展。请从官方扩展商店安装 Tampermonkey，导入脚本前先核对来源和权限。']],
    widget:`<div class="choices" id="roles"><button aria-pressed="true">全部</button><button aria-pressed="false">小满</button><button aria-pressed="false">阿川</button></div><div class="lines"><p><b>小满</b>山那边的灯，亮了。</p><p><b>阿川</b>那是回家的路。</p><p><b>小满</b>等等我，带上这本书。</p></div>`
  },
  crousimg:{
    tone:'#ffd596',shade:'#40291e',line:'一张相纸，排得刚刚好。',
    demo:'六寸相纸排版',note:'示例按 152 × 102 mm 的相纸计算，不含裁切间隔。实际印刷前可在工坊调整边距和分辨率。',
    points:[['定好尺寸','选择照片预设，或按实际要求填写宽和高。'],['调整构图','检查每一张照片的裁切和旋转，再按纸张、边距与 DPI 排版。'],['批量带走','导出 ZIP，在本机解压后检查输出文件。']],
    widget:`<div class="choices" id="sizes"><button aria-pressed="true">25 × 35 mm</button><button aria-pressed="false">35 × 49 mm</button></div><div class="sheet"></div><output></output>`
  },
  huaben:{
    tone:'#f7c7a3',shade:'#38282a',line:'每个角色，有自己的颜色。',
    demo:'看一页分色画本',note:'切换角色的标记颜色。进入工具后，还能合并角色别名和复制带颜色的正文。',
    points:[['读入台词','粘贴剧本，检查自动提取的角色列表。'],['统一称呼','让同一角色的不同称呼使用同一种颜色，正文保留原来的用词。'],['带着颜色排练','调整标色，再把处理好的画本复制到支持富文本的编辑器。']],
    widget:`<div class="choices" id="colors"><button aria-pressed="true">暖色标记</button><button aria-pressed="false">冷色标记</button></div><div class="paper"><p>旁白　天黑了，湖边亮起一盏灯。</p><p><mark>小满　有人在等我们吗？</mark></p><p><mark>阿川　去看看就知道了。</mark></p></div>`
  },
  songdown:{
    tone:'#83e3d6',shade:'#103d3d',line:'给一段声音，换个格式。',
    demo:'估算 WAV 文件大小',note:'按 16 位 PCM、44.1 kHz 与 44 字节文件头估算。实际导出大小取决于采样率和声道数。',
    points:[['本机选择','选择浏览器可以解码的未加密音频。'],['检查波形','查看转换后的音频，在时间轴定位，播放试听。'],['保存 WAV','下载 PCM WAV 文件，保留原始素材继续创作。']],
    widget:`<div class="choices" id="channels"><button aria-pressed="true">双声道</button><button aria-pressed="false">单声道</button></div><label class="time">音频时长 <b>60 秒</b><input id="length" type="range" min="1" max="600" value="60"></label><output id="weight"></output>`
  },
  library:{
    tone:'#dac79c',shade:'#2f382a',line:'把书房，留在这台设备上。',
    demo:'一页书的样子',note:'试试不同的照明与纸色。进入本地书库后，书籍与批注保存在当前浏览器，请另外保留原件。',
    points:[['收藏书籍','导入自己的电子书，按个人习惯整理书库。'],['接着读','翻到上一次停下来的地方，记下书签或批注。'],['分开保存','这里的文件留在浏览器里，不会自动加入首页的公开书架。']],
    widget:`<div class="choices" id="paper"><button aria-pressed="true">米白纸</button><button aria-pressed="false">松林夜</button></div><div class="paper"><b>湖畔小记</b><p>傍晚，树的影子慢慢爬进书里。合上这一页的时候，远山恰好收起了最后一点阳光。</p></div>`
  },
  unread:{
    tone:'#e4bcae',shade:'#321e23',line:'有一条消息，等你打开。',
    demo:'留在桌上的便笺',note:'这是小屋为试玩入口写的引子。点击在线试玩，在新窗口进入《未读》。',
    points:[['从留言开始','慢一点，听听话语间的停顿。'],['再看一眼','把旧照片里的细节，和你听到的声音放在一起。'],['自己的节奏','独立试玩页会在新窗口打开，小屋仍留在这里。']],
    widget:`<button class="envelope" aria-expanded="false">✉　拆开便笺</button><div class="paper" hidden>照片背面有一行字。<br>“等你回来的时候，再一起听一遍。”</div>`
  }
}


function poster(p){
  const app=p.art>6
  const n=app?p.art-7:p.art
  return `<div class="still" style="--src:url('/assets/${app?'apps':'works'}.webp');--sy:${app?'202':'302'}%;--hx:${(n%2)*100}%;--hy:${Math.floor(n/2)*(app?100:50)}%" aria-hidden="true"></div>`
}
const external='target="_blank" rel="noopener noreferrer"'
const downloadIcon=`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>`

function ipControlActions(repo,files){
  const packages=[
    ['Windows','x64',files.windows],
    ['Mac','Apple 芯片',files.apple],
    ['Mac','Intel',files.intel]
  ]
  return `<div id="downloads" role="group" aria-labelledby="download-title">
    <div class="download-head">
      <strong id="download-title">下载软件</strong>
      <a class="repo" href="${repo}" ${external}>安装与配对指南 <span aria-hidden="true">↗</span></a>
    </div>
    <div class="packages">
      ${packages.map(([os,cpu,file],i)=>`<a ${i===0?'id="download" data-configurable':''} href="${file.url}" aria-label="下载 IPControl ${os} ${cpu}" ${external}>
        <strong>${downloadIcon}${os}</strong>
        <span>${cpu}<span class="package-size"> · ${file.size}</span></span>
      </a>`).join('')}
    </div>
    <div class="download-links">
      <a class="jump" id="try" href="#demo">观看宣传片 ↓</a>
      <details>
        <summary>安装提示与 SHA-256</summary>
        <div class="package-info">
          分别在两台电脑上下载对应的 ZIP，完整解压后打开应用。Mac 可在「关于本机」查看芯片类型。
          <span data-windows-info>Windows 版未签名。</span>Mac 版使用临时签名，未经 Apple 公证。系统可能阻止启动。
          ${packages.map(([os,cpu,file],i)=>`<div ${i===0?'id="checksum"':''}>${os} ${cpu} · ${file.size}<code>${file.sha256}</code></div>`).join('')}
          <a href="${repo}-Dev" ${external}>查看开发源码 ↗</a>
        </div>
      </details>
    </div>
  </div>`
}

function actions(p,file){
  const repo=p.repo && 'https://github.com/CrimeCarnival/'+p.repo
  if(p.slug==='ipcontrol')return ipControlActions(repo,file)
  const web=p.group==='web'
  const sfx=p.slug==='sfxhome'
  const target=file ? `href="${file.url}" ${file.url.startsWith('/')?'download':external}` : 'hidden'
  const info=file && [web?'离线版 ZIP':sfx?'Windows x64':'Windows',file.version,file.size].filter(Boolean).join(' · ')
  return `<div class="actions">
    ${p.url?`<a class="button" href="${p.url}" ${p.url.startsWith('/')?'':external}>${p.action} ↗</a>`:''}
    ${p.group==='story'?'':`<a id="download" class="button${web?' outline':''}" ${web?'':'data-configurable'} ${target}>${downloadIcon}下载软件${sfx?' · Windows':''}</a>`}
    ${sfx?`<a class="button outline" href="${repo}/releases/download/mac-v0.3.2/SFXhome-macOS-0.3.2-universal.zip" aria-label="下载软件 · macOS v0.3.2" ${external}>${downloadIcon}macOS<span class="version">· v0.3.2</span></a>`:''}
    <div class="links">
      <a class="${p.url||file?'jump':'button'}" id="try" href="#demo">体验示例 ↓</a>
      ${repo?`<a class="repo" href="${repo}" ${external}>GitHub 源码 <span aria-hidden="true">↗</span></a>`:''}
    </div>
  </div>
  ${file?`<details id="checksum"><summary>${info} · SHA-256</summary><code>${file.sha256}</code></details>`:''}
  ${!file&&p.group==='desktop'?'<div id="availability">暂未提供安装包</div>':''}`
}

function render(p,i,file){
  const {tone,shade,line,demo,note,points,widget}=pages[p.slug]
  const film=p.slug==='ipcontrol'
  const next=projects[(i+1)%projects.length]
  const title=p.name+' · '+p.title+' ｜ 绘可小屋'
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${p.desc}">
  <link rel="canonical" href="https://crous.top${p.detail}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${p.desc}">
  <meta property="og:url" content="https://crous.top${p.detail}">
  <meta property="og:image" content="https://crous.top/assets/${film?'ipcontrol.jpg':'sunset.webp'}">
  <link rel="icon" href="/assets/logo.svg">
  <link rel="stylesheet" href="/detail.css">
  <script type="module" src="/detail.js"></script>
</head>
<body data-slug="${p.slug}" style="--theme:${tone};--shade:${shade}">
  <header>
    <a class="logo" href="/"><img src="/assets/logo.svg" alt="" width="44" height="39">绘可小屋</a>
    <a href="/#projects">←　全部项目</a>
  </header>
  <main>
    <section class="intro">
      <div class="lead">
        <div class="edition">${p.platform}${p.version?' · v'+p.version:''}</div>
        <h1>${p.name}</h1>
        <h2>${p.title}</h2>
        <p>${p.desc}</p>
        ${actions(p,file)}
      </div>
      ${film?`<a href="#demo" class="poster" aria-label="观看 IPControl 宣传片"><img src="/assets/ipcontrol.jpg" alt="一套键鼠，两台电脑"><span>▶　00:32</span></a>`:poster(p)}
    </section>
    <section class="lab ${film?'cinema':''}" id="demo">
      <div class="caption">
        <h2>${demo}</h2><p>${note}</p>
      </div>
      <div class="console">${widget}</div>
    </section>
    <section class="features">
      <h2>${line}</h2>
      <div>${points.map(([label,body],n)=>`<article><small>0${n+1}</small><h3>${label}</h3><p>${body}</p></article>`).join('')}</div>
    </section>
  </main>
  <footer><a href="/#projects">←　全部项目</a><a href="${next.detail}">下一个　${next.title} →</a></footer>
</body>
</html>`
}
export async function buildProjectPages(downloads){
  for(const [i,p] of projects.entries()){
    const dir='dist'+p.detail
    await mkdir(dir,{recursive:true})
    if(p.slug==='fengsha'){
      // Publish only the reviewed site files. Also validate assets referenced from JS.
      const files=['index.html','site.css','site.js','viewfinder.svg',
        'assets/title.png','assets/street.webp','assets/poster.webp','assets/air.m4a',
        'assets/pv-15.mp4','assets/pv-20.mp4',...['01','02','04','06'].map(id=>'assets/art-'+id+'.webp')]
      await mkdir(dir+'assets',{recursive:true})
      for(const file of files) await cp('site/fengsha/'+file,dir+file)
    }else{
      await writeFile(dir+'index.html',render(p,i,downloads[p.slug]))
    }
  }
  return projects.map(p=>p.detail)
}
