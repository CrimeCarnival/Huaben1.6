# 绘可小屋 · SFXhome

首页的 SFXhome 和 [IPControl](IPControl.md) 共用 `site/home-cinema.js` 与 `site/home-cinema.css`，两部影片各自按需加载。调整播放器时需分别验证两个入口。

[首页入口](https://crous.top/#sfxhome) 位于「我的项目」，在「全部」和「桌面应用」里可见。「试听与下载」进入产品页，点飞船引擎则留在首页观看概念片。播放时小屋音乐暂停，关闭后只恢复先前正在播放的音乐。首页按需加载视频，波形取自引擎点火片段。入口结构在 `index.html`，样式和交互在 `site/sfxhome/entry.css` 和 `entry.js`。用 `node scripts/check-sfx-entry.mjs` 验收本地构建，追加 `https://crous.top` 验收正式站。

[产品页](https://crous.top/work/sfxhome/) 保持原路径。首屏「观看概念片」打开本站的 27 秒横版影片，带 Crous.top 片尾。对话式 Agent 打标属于概念演示。视频不自动播放，关闭窗口会暂停。影片可[单独打开](https://crous.top/work/sfxhome/trailer.mp4)。

试听区有六条声音。点名称试听，拖波形定位，可循环、静音。影片前的三条飞船声音取自本次制作的演示声库。林间风、木门轻叩和小雨沿用原合成方式，构建时生成 WAV 和波形。动态线条随鼠标和音效起伏，系统设置减少动态效果时显示静帧。三个 Mac 功能按钮切换到对应的原生窗口截图。

- 源文件在 `site/sfxhome/`，独立页面由 `scripts/sfxhome.mjs` 构建。替换影片时同步更新时长、封面和测试。新增媒体要进入同一文件中的发布清单。
- Windows 下载继续读取小屋设置。自定义下载生效时隐藏默认版本和校验值。Mac 保持原有 GitHub Release。站点不含个人音效库和开发用工程文件。
- 构建用 `npm run build`。安装 Chrome 后用 `node scripts/check-sfxhome.mjs` 测试本地站点，或用 `node scripts/check-sfxhome.mjs https://crous.top` 验收公开页面。脚本只读取线上公开内容，不写入后台。
