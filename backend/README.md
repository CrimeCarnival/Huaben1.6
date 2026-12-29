# 绘可内容后台

公开目录、图文、设置和上传文件由站长管理。本机书库继续使用浏览器数据库，不会自动同步到公开书架。

## 启动和部署

使用 Node 22.14 或更新版本。在仓库根目录运行 `npm ci`，将下表所需变量写入本机 `.env`，再运行 `npm run dev`。本机服务监听 `http://127.0.0.1:4173`，仅提供构建后的 `dist/` 和 `/api/`。源码有改动时重新构建。本机内容保存在 `.crous-data/`，这个目录不应对外公开。

| 变量 | 用途 |
| --- | --- |
| `ADMIN_PASSWORD` | 初始管理密码和会话密钥，至少 16 个字符，建议随机生成。后台改密后仍需保留该变量。未设置时管理接口关闭，访客可读已发布内容 |
| `IMGBED_TOKEN` | 可选。图床的 API Token，仅授予 `upload` 权限。未设置时图片与书籍一起存放在本站 |
| `PORT`、`DATA_DIR` | 仅本机使用。修改端口或指定独立的测试数据目录，禁止放进 `dist/` |

生产部署需使用完整源码构建，确保 Netlify Functions 能访问上述服务端变量。单独上传静态网页无法运行后台。不要把密码或令牌写入源码、前端构建变量、运行日志或公开仓库。使用独立的预览口令，在预览环境留空正式图床令牌。

函数入口是 `netlify/functions/api.mjs`，通过 [Netlify Functions 路由与部署信息](https://docs.netlify.com/build/functions/api/) 接收 `/api/*`。已发布版本使用 [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) 的站点级 `crous-v1`，跨版本保留数据。未发布的预览使用该部署独立的存储，测试记录不会自动成为正式内容。代码回滚不能恢复删除的书目。

## 修改管理密码

首次登录使用此环境配置的 `ADMIN_PASSWORD`。打开「小屋设置 → 修改管理密码」，或直接访问本站的 `/admin/#change-password`。输入当前密码，再将新密码输入两次。新密码须为 16–128 个字符，不能带首尾空白，也不能和当前密码相同。请用密码管理器保管。提交成功后全部会话失效，需要用新密码重新登录，书籍和图文不变。

本机和生产站分别维护账号，修改一端不影响另一端。新密码只在账号记录中保存随机盐及 scrypt 校验值，参数采用 [OWASP 密码存储建议](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt)。改密不会写回 `.env` 或 Netlify 环境变量，目录备份也不含账号。已有新密码时，改动环境变量可以撤销会话，但不会重置密码。重新部署时保留原站点与存储。不要回滚到只检查环境变量的旧认证版本，否则可能恢复旧密码登录。

## 音乐管理

打开 `/admin/#music`，可批量添加 Suno 导出的 MP3 或 WAV，单曲上限 128 MiB，曲目上限为 200 首，含草稿。浏览器读取 ID3 歌名与内嵌封面，也支持 WAV 的 INFO 名称。没有歌名时使用文件名，没有封面时使用小屋图标。可直接编辑歌名、更换封面、试听，用上下箭头或拖动序号调整播放顺序。自选封面支持 JPG、PNG、WEBP、GIF 和 AVIF，最大 4 MiB。

保存歌单才会上传和同步。浏览器上传前移除常见 ID3、INFO 等附加标签，不重新编码音频，不改动本机原件。请保留源文件。音频和音乐封面使用本站存储，访客只能读取已发布记录引用的上传文件。两首随站发布的内置曲目及其原封面仍为静态公开文件。下架后首页不再列出，已取得文件的访客仍可保留副本。

在另一窗口修改过歌单时，后台会拒绝覆盖新版本。重新载入会放弃当前窗口尚未保存的变动。未保存或取消的分片不公开，失去引用满 24 小时可在「小屋设置」清理。

## 图片与书籍

- 在「书架管理 → 添加书籍」选择文件。浏览器会自动读取 EPUB 的书名、作者与内嵌封面，或 PDF 的文档属性与第一页。没有书名时使用文件名。可直接修改识别结果，手填资料会保留。确认无误后发布或保存草稿。
- 已在[图床后台](https://cloudflare-imgbed-a5u.pages.dev/dashboard)上传的书，选择「添加链接」，粘贴以 `https://cloudflare-imgbed-a5u.pages.dev/file/` 开头的书籍直链。浏览器下载文件识别书籍信息，只会新增上传识别出的封面。也可填写其他 HTTPS 直链并手动补齐资料。外站禁止跨域读取时请改为「访问网页」或上传文件。
- 设置 `IMGBED_TOKEN` 后，后台默认通过 [CloudFlare ImgBed 上传 API](https://cfbed.sanyue.de/api/upload.html) 将书籍与图片发送到固定的 `https://cloudflare-imgbed-a5u.pages.dev/upload`。超过 2 MiB 的书使用图床分片接口。图床未确认成功时书籍保存在本站，后台会显示提示。超过两片的图床书籍在本站的临时分片仍需在 24 小时后通过后台清理。图床版本或存储渠道不支持分片时可改用图床直链。
- **选中文件后即上传，图床文件在草稿、下架状态也可通过直链访问。** 需保密的书籍和封面请在选文件前取消勾选「将新上传的书籍和封面存到图床」。这不会迁移已有文件。删除草稿、在小屋下架或清理文件均不会删除图床原件。请在图床管理面板单独删除，也请检查曾中断上传的文件。
- 支持标准 EPUB、PDF，每个文件至多 128 MiB。图片可用 JPG、PNG、WEBP、GIF、AVIF，最多 4 MiB。服务端检查类型和文件头，无法保证书籍可正常排版或文件完整无害。只应上传来源可靠、允许展示的文件。
- 本站文件只有在被已发布的记录引用时才对访客可读。删除或替换后，如果没有任何草稿或已发布记录引用，文件会进入 24 小时保留期。到期后管理员可手动清理，未完成的上传也适用此规则。清理按批处理，直到 `remaining` 为 0。

## 接口参考

登录后使用同源 Cookie，HTTPS 下设置 `Secure`，并限制为 `HttpOnly`、`SameSite=Strict` 和 `Path=/api`。有效期为 8 小时。退出登录或修改服务端密码可使会话失效。单一来源地址在 15 分钟内连续失败 8 次后会暂时限流。写操作必须带正确的 `Origin`。除上传分片外，提交对象使用 `application/json`。错误按 HTTP 状态和 `{error}` 返回。

| 路径与方法 | 内容 |
| --- | --- |
| `GET /api/content` | 公开的 `books`、`posts`、按播放顺序排列的 `music`、`ipControlUrl`、`projectLinks`、`showSamples` |
| `POST /api/login`、`POST /api/logout` | 登录使用 `{password}`，退出发送空对象 |
| `PUT /api/password` | 登录后提交 `{currentPassword, newPassword, confirmPassword}`。验证当前密码与登录共享错误次数限制，成功后撤销所有会话并清除当前 Cookie |
| `GET /api/admin` | 包含草稿的目录、歌单和 `musicRevision`、展示设置（含 `projectLinks`）和图床开关 `imgbed` |
| `PUT /api/music` | 提交 `{revision, music}`，使用 `GET /api/admin` 返回的 `musicRevision` 作为 revision。每项包含 `title`、`url`、`cover`、`published`，编辑时保留 `id`，新歌省略。按数组顺序整体保存，空数组清空歌单。版本冲突返回 409 |
| `PUT /api/settings` | 可分别更新 `ipControlUrl`、`showSamples` 和 `projectLinks`。后者中的 `sfxhome`、`remote-control`、`league-cooldown`、`ysmpro` 接受 HTTPS 下载链接，`bilibili` 接受 BV 号或标准视频地址并归一化为 BV 号。空字符串清除单个链接 |
| `POST /api/books`、`POST /api/posts` | 新增记录。通用字段为 `title`、`cover`、`published`。书目另有 `url`、`format`、`author`、`description`。图文另有 `category`、`content` |
| `PUT`、`DELETE /api/books/:id` 或 `/api/posts/:id` | 局部编辑或删除记录。未明确发布的新记录默认是草稿 |
| `POST /api/upload` | 查询参数 `name`、`part`、`total`。首片可指定 `storage=site` 仅存本站。以 2 MiB 顺序切分原始二进制，末片可小于 2 MiB。首片从 0 开始，后续片增加首片返回的 `id`，最后返回 `url` 和可选的图床失败提示 `warning` |
| `GET /api/files/:id.ext` | 查询 `?meta=1` 得到 `size`、`type` 和 `total`，按 `?part=0` 至 `total - 1` 请求各片。单次完整响应限制为 4 MiB。音频支持单一 HTTP Range 请求，每次最多返回 4 MiB |
| `GET /api/backup` | 下载含草稿、歌单、展示设置（含项目链接）与本站文件清单的 JSON。原件需另外保存 |
| `POST /api/cleanup` | 清理超过保留期的无引用文件。此操作会永久删除本站文件 |

目录 JSON 上限为 4 MiB，不包括实际书籍、音频和图片数据。并发修改目录使用版本条件写入。编辑同一条记录时，后提交的字段会覆盖先提交的同名字段。图文保存为文本，在前端渲染时仍需过滤 HTML。

## 测试

- `node --test backend/api.test.mjs` 使用临时本地文件，覆盖登录、限流、草稿与发布、文件分片、清理、设置、图床模拟和并发写入。
- `node backend/smoke.mjs` 短时启动本机 HTTP 服务和 Netlify Blobs 模拟器，使用随机测试口令核对分片内容。不会访问正式站点和图床。
