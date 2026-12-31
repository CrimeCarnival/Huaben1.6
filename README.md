# 绘可小屋 · Crous

个人主页、公开书架、创作工具和绘可后台。项目适配 [Huaben1.6](https://github.com/CrimeCarnival/Huaben1.6) 的 Git 工作流和 [crous.top](https://crous.top/) 当前使用的 Netlify 托管。

## 交付与上线

1. 从当前工作区提交源码，或将 `release/Huaben1.6-Crous.zip` **解压到仓库根目录**。根目录应直接看到 `index.html`、`site/`、`netlify.toml`、`netlify/functions/`、`backend/`、`package.json`、`package-lock.json` 和 `scripts/`。如果使用网页上传，请保留目录结构。上传 ZIP 文件本身无法启动站点。
2. 进入现有 Netlify 项目，核对绑定的 GitHub 仓库与生产分支。仓库本地分支是 `main`。推荐先从预览分支构建，避免直接更新线上首页。默认从根目录安装 npm 依赖，包括开发依赖，使用 Node 22.16.0、构建命令 `npm run build`、发布目录 `dist` 和函数目录 `netlify/functions`。这些已经写进 `netlify.toml`。请清除旧项目中与之冲突的手动配置。无需另开域名。
3. 在 Netlify 站点的 production 环境设置密钥 `ADMIN_PASSWORD`，至少 16 个字符，建议随机生成。留空时仍可看主页，后台写入关闭。可选的 `IMGBED_TOKEN` 只需要上传权限。优先限定为 Functions。若套餐不能单选，确认生产构建脚本和依赖可信，排除网页后处理，并避免将密钥注入前端资源。预览使用独立的密码，勿注入生产图床令牌。更改变量后重新部署。密码、令牌与本机 `.env` 都不应上传 GitHub。
4. 在部署预览确认主页、`/api/content`、`/admin/`、`/library.html` 和三个工具。添加一条测试书目，发布、另开匿名窗口阅读，再撤回。预览部署使用独立存储，预览记录不会自动进入正式站点。合并到绑定的生产分支后，再用正式后台维护内容。
5. 切换前记录上次成功部署的编号。保留原始书籍、图片和笔记。若需回退，在 Netlify 重新发布上次正常版本，并核对书目。恢复网页无法恢复已删除的内容。详见[站长审查与验收清单](docs/站长审查.md)。

站点通过 [Netlify Functions](https://docs.netlify.com/build/functions/api/) 提供接口，已发布数据存放在 [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) 的站点级存储中。请保留原站点。静态托管和单独拖放 `dist/` 不会部署后台。

## 内容管理

- 使用本机或生产站的 `ADMIN_PASSWORD` 初次登录。进入「小屋设置 → 修改管理密码」或打开[线上改密页](https://crous.top/admin/#change-password)，验证当前密码后即可更新。请在密码管理器保存新密码。所有设备会退出登录，本机与线上分别生效，新的密码不会写回环境变量。详见[后台说明](backend/README.md#修改管理密码)。
- 进入 `/admin/` 登录。书架管理可上传标准 EPUB、PDF，选择文件后自动识别书名、作者和封面。缺少书名时取文件名，PDF 使用首页作为封面。已在图床上传的书可选择「添加链接」，粘贴该图床的 `/file/` 直链，自动识别后核对并发布。仅在图床上传不会自动发布到小屋。也可以手动选择自定义封面或粘贴 HTTPS 直链。每本书上限 128 MiB，图片上限 4 MiB。本站书籍分片传输，读者打开时需下载完整文件。普通网页链接请选“访问网页”。外部电子书直链需要源站允许跨域读取。
- 图文资料支持 Markdown、封面、正文插图、分类、草稿和下架。已发布随手记可复制链接。**发布即公开**。图片可粘贴[图床面板](https://cloudflare-imgbed-a5u.pages.dev/dashboard)内的图片直链。未配置图床令牌时，选文件后书籍和图片保存在本站。启用上传令牌后，默认发送到图床，上传前可切换为本站。图床上的草稿附件也能通过直链访问。下架不会删除外部文件。
- 小屋设置中可以修改五款桌面项目的 HTTPS 下载链接，并用 BV 号或 B 站标准视频链接更换 IPControl 的备用片源。首页默认提供 6 本原创短篇与 3 篇示例图文，可一键隐藏。示例与封面、项目配图为此次新建的展示素材，未读取个人藏书或相册。
- 公开页面不显示后台链接。打开[音乐管理](https://crous.top/admin/#music)可上传 Suno 导出的 MP3 或 WAV、试听、编辑歌名和封面、排序或下架。点击「保存歌单」后，访客刷新首页即可看到更新。无需重新部署。
- 首次使用时，歌单包含《今日阳光正好》和《风停了半拍》。这两首歌与原始封面随站发布，从歌单移除只会取消首页展示。新上传的音乐及配图由后台单独管理。进入首页时自动播放第一首已发布的曲目。若浏览器拦截有声播放，首次点击页面时重试。手动暂停后不再自动恢复，全部下架后播放器隐藏。
- 六本演示短篇在封面上显示中文书名和英文副标题。上传的书籍按封面原始比例排版，保留完整书封，书名另在图书馆标签和搜索结果里显示。后台读取 EPUB 时，如果白底书名页内的小图与开篇书封匹配，会优先使用独立书封。缺图时使用小屋图案。
- 首页头图沿用暮色、夜景两张插画。山脊、湖岸、木屋和近景只产生水平视差，取景大小保持不变。按需加载 WebGL 2 场景，缺少 WebGL 2 时使用 CSS 分层动效。系统开启减少动态效果时保持静止。
- 手机默认开启倾斜感应，水平视差随屏幕宽度增强，最高为桌面的 5 倍。需要授权时，仅在首次点按头图的非控件区域时申请一次。感应以当前握持角度为基准，忽略约 2° 以内的晃动，横竖屏切换后重新校准。倾斜数据只在当前页面使用，离开头图时暂停监听。未授权或无法获取感应时仍可横划头图。
- 公开书架采用 CSS 三维书本、纸张和木板，支持鼠标抽书、触屏切换和书名搜索。点击「全部书籍」，书封会从首页移到林间图书馆的木架上。支持按书名、作者、格式和在读进度筛选、切换目录及返回。翻页采用 StPageFlip，电脑双页、窄屏单页。键盘左右翻页，点击目录或输入页码跳转。EPUB 会安全重排正文和常见书内插图，不执行书中脚本，原版式、外部图片和受限内容可能无法显示。PDF 逐页渲染。原有划线和笔记请在本地书库使用。
- 本地书库保留 `SomniaLibrary_v34`、`SomniaPrefs_v34` 以及原库名设置。同一浏览器、同一来源下可访问旧数据。浏览器内导出的索引不包含书籍原件。新后台不会自动读取本地书籍。
- 目录备份导出书目、图文、歌单、设置和附件清单。请单独留存文件原件。[后台说明](backend/README.md)列出接口、存储、登录限制和清理规则。

## 项目整合

| 项目 | 在小屋中的使用方式 |
| --- | --- |
| Crous Library Pro · Huaben1.6 | `/library.html` 保留本机阅读、笔记、书签和创作工具。旧版说明归档在 [v3.4](docs/原书库-v3.4.md)，现行功能与限制以本页为准 |
| CrousIMG | 依照原仓库的像素工坊改造。独立页面 `/projects/image/` 支持预设尺寸、边距、旋转、裁切与批量导出 ZIP |
| HuaBen | 根据原有画本着色器整理。独立页面 `/projects/script/` 支持角色识别、合并、手动标色和富文本复制 |
| SongDown | `/projects/audio/` 是本地轻量版，支持浏览器能解码的未加密音频转 PCM WAV 与试听。没有打包桌面客户端或原服务器环境 |
| 《未读》 | 直接打开现有的公开试玩页面，素材与代码保持独立 |
| IPControl | 首页下载按钮进入 `/work/ipcontrol/#downloads`。v1.0.11 提供 Windows x64、Mac Apple 芯片和 Intel 三种 ZIP，可查看各包的 SHA-256 与[配对指南](https://github.com/CrimeCarnival/IPControl) |
| SFXhome | `/work/sfxhome/` 可试听三段合成音效和查看波形。Windows x64 1.2.0 和 macOS 通用版 0.3.2 |
| RemoteControl | `/work/remote-control/` 提供网页触控板模拟区。局域网原型，未附客户端 |
| LOL 冷却助手 | `/work/league-cooldown/` 可调整急速并换算冷却时间。Windows 分发版 2.2 |
| YSMpro | `/work/ysmpro/` 按配音角色提取示例台词。GitHub 发行版为 Windows x64 2.3，本地旧分发包为 2.1 |
| 涓滴成海 · 风沙纪元 | `/work/fengsha/` 展示游戏原画与动画预告，页脚可返回绘可小屋或回到顶部 |

每款产品都有独立的 `/work/` 页面。图床仅在管理后台使用。IPControl 默认使用本站视频，手动切换或本站视频加载失败时才加载 [B 站播放器](https://www.bilibili.com/video/BV1Jc2uz4Eiw/)。设置里填写其他 BV 号可以替换备用片源，清空时恢复默认。

### 源码与下载

项目详情页在介绍区提供 GitHub 源码入口。仓库名维护在 `site/projects.js`，仅填写确认公开且对应的项目。RemoteControl 和 LOL 冷却助手没有对应仓库。公开可读的源码按各仓库许可使用。

构建时，`scripts/web-downloads.mjs` 将四款网页工具分别打成离线 ZIP，包含运行所需的本地资源、依赖与许可。完整解压后用新版 Chrome 或 Edge 打开 `index.html`。离线书库和线上书库的浏览器数据互相独立。请保留原书与笔记备份。

源码包和 `release/独立分发包.zip` 分开交付。后者包含三个原件和 SHA-256 清单。安装包未运行。LOL 客户端内部分说明仍写着 2.1，YSMpro 附带第三方浏览器扩展。公开分发前请核对版本说明、第三方许可、联系方式及安装安全。

- 在本机使用时，将分发包解压到项目根目录，保留 `installers/`，再构建。构建会核对允许的文件名、大小和 SHA-256，只复制匹配的原件到 `dist/downloads/`。未提供文件时跳过对应下载。
- Git 部署时，安装包不进入源码仓库。IPControl、SFXhome 和 YSMpro 默认使用已发布的 GitHub Releases。LOL 冷却助手仅保留本地包，不上传。RemoteControl 尚无安装包。
- 在「后台 → 小屋设置 → 项目下载」填写 HTTPS 地址可以覆盖默认下载，并隐藏旧包的校验值。清空后依次使用随站安装包、预设的 GitHub 发行版。两者都没有时会提示暂无安装包。IPControl 和 SFXhome 的后台链接只更换 Windows 版本，macOS 由详情页单独提供。
- 升级版本时，同步修改 `scripts/installers.mjs`、`site/projects.js` 和 `scripts/e2e.mjs` 中的版本资料，确认链接对应同一版本。运行 `node scripts/installers.mjs` 重新打包分发附件。

## 本机运行和测试

需要 Node.js 22.14 或更新的兼容版本。执行 `npm ci`，在本机 `.env` 中设置独立的 `ADMIN_PASSWORD` 后执行 `npm run dev`。打开 [本机主页](http://127.0.0.1:4173/) 或 [本机后台](http://127.0.0.1:4173/admin/)。本地数据默认在 `.crous-data/`，不会带到生产。修改前端后重新执行构建，再刷新浏览器。请通过服务预览，直接双击源码 HTML 不会启动接口或加载构建文件。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 构建并检查页面入口和依赖资源 |
| `npm test` | 本地后端自动化测试 |
| `node backend/smoke.mjs` | 在本机运行 Netlify Blobs 模拟器与 HTTP 验收 |
| `npm run test:browser` | 使用已安装的 Chrome 和临时数据验证管理、发布、阅读、分享与小屏操作 |
| `npm run package` | 重新构建，并按白名单生成源码 ZIP，排除本机密钥、数据、缓存和依赖目录 |

## 设计与维护

项目级 [Codex 自定义角色](https://developers.openai.com/codex/subagents/) 在 `.codex/agents/`。可要求 `visual_designer` 复核页面与动效，或让 `webmaster` 复核上线和数据安全。角色说明分别在 [视觉设计师](agents/visual-designer.md)与[站长](agents/webmaster.md)。

昼夜插画、书封和项目配图随站点提供。标题字形使用 Ma Shan Zheng 与 Noto Serif SC 的子集。构建时将字体与主要前端依赖的许可复制到 `dist/licenses/`。
