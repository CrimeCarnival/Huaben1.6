# 绘可小屋 · IPControl

[首页双屏演示](https://crous.top/#ipcontrol) 保留在「我的项目」的「全部」和「桌面应用」中。点标题打开[产品详情](https://crous.top/work/ipcontrol/)，点下载可[选择对应的系统版本](https://crous.top/work/ipcontrol/#downloads)。版本号沿用 `site/projects.js` 的 `ipControlVersion`。

- 鼠标、触摸或左右方向键可切换模拟控制的屏幕。按住示例照片跨屏拖动后松开，目标屏幕会短暂展开日落照片。聚焦双屏后按空格或回车也能演示跨屏传图。网页不访问访客的文件或设备。系统启用减少动态效果时，跳过入场运动。
- 「播放宣传片」在首页打开本站 [32 秒影片](https://crous.top/assets/ipcontrol.mp4)，可跳转到第 4 秒跨屏打字、第 12 秒妙控板和第 20 秒拖动照片。影片按点击加载，关闭后只恢复原本在播放的音乐。产品详情页保留备用片源和下载设置。
- 入口在 `index.html` 和 `site/ipcontrol-entry.js`、`site/ipcontrol-entry.css`。双屏和日落分别由 IPControl 白棚版工程的双屏场景和日落函数渲染。网页只需静态素材 `site/assets/ip-desk.jpg` 和 `site/assets/ip-dusk.jpg`。更换背景时需检查光标位置及两屏分界。
- 首页播放器与 SFXhome 共用 `site/home-cinema.js` 和 `site/home-cinema.css`。构建后用 `node scripts/check-ip-entry.mjs` 和 `node scripts/check-sfx-entry.mjs` 验证本地站点。向脚本追加 `https://crous.top` 可只读验收正式站。
