# 绘可小屋 · SFXhome

[产品页](https://crous.top/work/sfxhome/) 保持原路径。首屏「观看概念片」打开本站的 27 秒横版影片，带 Crous.top 片尾。对话式 Agent 打标属于概念演示。视频不自动播放，关闭窗口会暂停。影片可[单独打开](https://crous.top/work/sfxhome/trailer.mp4)。

试听区有六条声音。点名称试听，拖波形定位，可循环、静音。影片前的三条飞船声音取自本次制作的演示声库。林间风、木门轻叩和小雨沿用原合成方式，构建时生成 WAV 和波形。动态线条随鼠标和音效起伏，系统设置减少动态效果时显示静帧。三个 Mac 功能按钮切换到对应的原生窗口截图。

- 源文件在 `site/sfxhome/`，独立页面由 `scripts/sfxhome.mjs` 构建。替换影片时同步更新时长、封面和测试。新增媒体要进入同一文件中的发布清单。
- Windows 下载继续读取小屋设置。自定义下载生效时隐藏默认版本和校验值。Mac 保持原有 GitHub Release。站点不含个人音效库和开发用工程文件。
- 构建用 `npm run build`。安装 Chrome 后用 `node scripts/check-sfxhome.mjs` 测试本地站点，或用 `node scripts/check-sfxhome.mjs https://crous.top` 验收公开页面。脚本只读取线上公开内容，不写入后台。
