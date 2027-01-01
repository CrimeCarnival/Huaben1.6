// Public presentation data only. Private repositories never become link targets.
export const ipControlVersion = '1.0.11'
export const projects = [
  {slug:'fengsha',name:'风沙纪元',title:'涓滴成海',art:'fengsha',group:'story',platform:'游戏 · 动画',
    desc:'树的正南，三十步。为什么偏偏是这里？',keywords:'《涓滴成海-风沙纪元》 涓滴成海 · 风沙纪元 涓滴成海·风沙纪元 涓滴成海风沙纪元 风痕'},
  {slug:'ipcontrol', name:'IPControl',title:'跨屏控制', art:6,platform:'Windows + macOS',repo:'IPControl',version:ipControlVersion,
    desc:'一套键鼠，在 Windows 和 Mac 之间切换。用妙控板双指滑动，翻看 Windows 上的照片，再把选中的照片拖回 Mac。'},
  {slug:'sfxhome',name:'SFXhome',title:'音效管理',art:7,platform:'Windows x64 + macOS',repo:'SFXhome',
    desc:'把散落在硬盘里的音效收进同一个工作台。看波形、听片段，给常用素材加上标签。',keywords:'音效管理 试听与下载 让想象，发声 三种声音，一艘飞船 概念片 宣传片 Agent'},
  {slug:'remote-control',name:'RemoteControl',title:'远程鼠标',art:8,platform:'iPhone · 局域网原型',
    desc:'让 iPhone 变成一块无线触控板。坐在沙发上，也能移动电脑光标、输入文字或调整音量。'},
  {slug:'league-cooldown',name:'LeagueCooldown',title:'LOL 冷却助手',art:9,platform:'Windows · 分发版 v2.2',
    desc:'为红蓝双方分别记录技能急速，查看各个技能的冷却时间，记下下一次闪现的时机。'},
  {slug:'ysmpro',name:'YSMpro',title:'剧本输送机',art:10,platform:'Windows x64',repo:'YSMpro',
    desc:'按配音角色整理有声剧本，把选中的角色台词从网页送到桌面端，方便分角色录音。'},
  {slug:'huaben',name:'HuaBen',title:'有声书画本',desc:'识别剧本角色，合并别名，给每个人的台词标上不同颜色。',url:'/projects/script/',action:'开始着色',repo:'HuaBen',art:1,platform:'网页工具 · 配音'},
  {slug:'songdown',name:'SongDown',title:'音频工作台',desc:'浏览器里试听本地音频，把常见的开放音频格式转换为 WAV。',url:'/projects/audio/',action:'转换音频',repo:'SongDown',art:4,platform:'网页工具 · 声音'},
  {slug:'crousimg',name:'CrousIMG', title:'像素工坊', desc:'批量调整相片大小，按纸张、边距和 DPI 排版，打包导出。', url:'/projects/image/',action:'打开工坊',repo:'CrousIMG',art:0,platform:'网页工具 · 摄影'},
  {slug:'library',name:'Crous Library Pro',title:'本地书库',desc:'留在这台设备上的书房。导入书籍、记录批注，整理自己的阅读进度。',url:'/library.html',action:'进入书库',repo:'Huaben1.6',art:3,platform:'网页工具 · 阅读'},
  {slug:'unread',name:'UNREAD',title:'未读',desc:'从一条留言开始，在旧照片和语音中，拼出一个关于家人的故事。',url:'https://unread-arg-crimecarnival.netlify.app/',action:'在线试玩',repo:'unread-arg',art:2,platform:'互动叙事 · 试玩'}
].map(p=>({...p,detail:'/work/'+p.slug+'/',group:p.group ?? (p.art>=6?'desktop':p.art===2?'story':'web')}))
