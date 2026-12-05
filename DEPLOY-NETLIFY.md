# 部署到 Netlify：unknown 音乐搜索

这套站是「纯静态前端 + 一个 Netlify Function」。没有构建步骤，`netlify.toml` 里已经把发布目录、函数目录、esbuild 打包器、Node 版本都写好了，你只要把项目交上去就能出站。

```
music-site/
├─ netlify.toml                 ← 发布配置（publish=public、functions、NODE_VERSION=24、/api/* → 函数 的 redirect）
├─ lib/
│  ├─ upstream.mjs              ← 四个音源的接口封装，函数会 import 它
│  └─ visits.mjs                ← 总访问计数（Netlify 上用 Netlify Blobs，本地用 data/visits.json）
├─ netlify/
│  └─ functions/
│     └─ api.mjs                ← /api/* 全部由它处理
├─ public/                      ← 发布目录
│  ├─ index.html
│  ├─ styles.css                ← 基础样式
│  ├─ apple-music.css           ← Apple Music 风圆角播放器 / 歌词辉光 / 时间提示
│  ├─ ui-moments.css            ← UI Moments 动效层样式
│  ├─ ui-moments.js             ← UI Moments 动效层逻辑（潮汐进度 / 墨滴 / 叶片翻页 / 纸飞机 / 下载环 / 爆发 / 节拍 loader）
│  ├─ app.js                    ← 主逻辑
│  ├─ motion.js                 ← 交互动效层（弹簧 / 里程表 / 涟漪 / 长按）
│  ├─ favicon.svg
│  └─ fonts/unknown.ttf
├─ server.js                    ← 本地用的 Node 服务器（部署到 Netlify 时不需要）
└─ package.json
```

音源顺序：**酷我（默认）→ QQ → 网易云 → 24bit**。

---

## 〇、先决条件：装 Node.js

Netlify CLI 靠 Node 跑。你的电脑上如果还没有 Node：

1. 打开 https://nodejs.org/zh-cn ，下载 **LTS（22.x 或 24.x）** 的 Windows 安装包
2. 一路「下一步」装完（会自动把 `node`、`npm` 加进 PATH）
3. 重开一个终端验证：

```powershell
node -v     # 应显示 v22.x 或 v24.x
npm -v
```

> 装好后 `npm` 第一次用可能慢，是它在联网拉包，属正常。

---

## 一、先本地跑一遍（强烈建议）

```bash
cd music-site
npm install            # 线上只用到 @netlify/blobs；ffmpeg 和 puppeteer 在 devDependencies，Netlify 构建会跳过
npm start              # 打开 http://127.0.0.1:5178
```

本地这份是「带服务端转码」的版本，下载 M4A/FLAC 转 MP3 会走本机 ffmpeg，速度快。Netlify 上没有 ffmpeg，转码改在前端用 ffmpeg.wasm 做，见第七节。

---

## 二、部署方式 A：Netlify CLI（不用 Git，最快）

```bash
npm i -g netlify-cli   # 全局装 CLI
netlify login          # 浏览器弹出，注册/登录 Netlify 账号并授权
cd music-site
netlify init           # 关联站点
netlify deploy --build --prod
```

`netlify init` 会问几个问题，照下面选：

| 问题 | 怎么选 |
| --- | --- |
| Create a new site / connect to an existing site | **Create & configure a new site** |
| Team | 选你的团队（个人号就一个） |
| Build command | **直接留空**（netlify.toml 里已有，回车确认即可） |
| Publish directory | **直接留空**（同上，读 netlify.toml） |

`--build` 让 CLI 在本地跑一次构建（其实就是装 `@netlify/blobs` 并用 esbuild 打包函数），`--prod` 直接发到生产域名。

部署完终端会打印两个地址：

```
✔ Finished uploading...
Production URL: https://<随机名>.netlify.app
```

打开 Production URL，能看到 unknown 首页 + 30 首推荐就成了。

---

## 三、部署方式 B：Git 连接（长期维护推荐）

以后 push 一次就自动重新部署，适合持续改。

> 这一节只给命令骨架。**装 Git、注册 GitHub、配 token/SSH、推送报错对照表、Netlify 授权选仓库、日常更新与回滚**的逐步教程见 **[DEPLOY-GITHUB.md](DEPLOY-GITHUB.md)**。

```bash
cd music-site
git init
git add .
git commit -m "unknown music search"
git branch -M main
git remote add origin https://github.com/<你的用户名>/unknown-music.git
git push -u origin main
```

> `.gitignore` 已排掉 `node_modules/`、`.netlify/`、`data/visits.json`、`shot-*.png`（验收脚本跑出来的截图）、`.ui-moments-ref/`、`debug-*.mjs`、`verify-report.json`、`verify-shots/`。`verify-*.mjs` 这几个自检脚本会一起进仓库，不影响构建。字体 `public/fonts/unknown.ttf` 约 15MB，在 Git 单文件 100MB 限制内，正常提交。

然后：

1. 打开 https://app.netlify.com/start
2. **Import an existing project** → **GitHub** → 授权 → 选刚推的仓库
3. 构建设置会自动读 `netlify.toml`，确认成下面这样：

| 字段 | 值 |
| --- | --- |
| Build command | `echo "no build step: pure static + functions"` |
| Publish directory | `public` |
| Functions directory | `netlify/functions` |
| Node version | 24（`netlify.toml` 里 `NODE_VERSION = "24"` 已写） |

4. 点 **Deploy site**，等 20~40 秒。第一次会装函数依赖并用 esbuild 打包 `api.mjs`。

---

## 四、验证部署成功

三个地址依次打开，返回 JSON 就算通了：

```
https://<你的站>.netlify.app/api/health
https://<你的站>.netlify.app/api/sources
https://<你的站>.netlify.app/api/search?key=晴天&pn=1&source=kuwo
```

`/api/health` 在 Netlify 上会返回：

```json
{ "ok": true, "engine": "netlify", "transcode": "none", "sources": [ { "key": "kuwo", ... }, ... ] }
```

`transcode: "none"` 是正常的——前端读到这个值之后，下载时的 MP3 转换会自动切到浏览器端 ffmpeg.wasm。

再测一下访问计数（每调一次数字 +1，首页标题下方同步）：

```bash
curl -X POST https://<你的站>.netlify.app/api/visits
# 期望：{"ok":true,"total":N,"storage":"netlify-blobs"}
```

`storage` 是 `netlify-blobs` 就说明计数写进了 Netlify 的对象存储，多实例共享同一个数；如果显示 `memory`，说明 Blobs 写入失败退回了进程内计数（刷新会丢，但不影响页面使用，见第八节）。

### 打开 `/api/health` 出现 Netlify 的「Page not found」页面

这是 Netlify **平台级** 404（不是本项目的 JSON 错误），意思是这个路径压根没被路由到。按下面顺序排查：

| 检查 | 怎么看 | 结论 |
| --- | --- | --- |
| 首页能打开吗 | 访问 `https://<你的站>.netlify.app/` | 首页正常、只有 `/api/*` 404 → **路由问题**（下面 1、2）；首页也 404 → **发布目录问题**（下面 3） |
| 1. `netlify.toml` 里有没有 `/api/*` 的 redirect | 仓库里 `netlify.toml` 应有：<br>`[[redirects]]`<br>`from = "/api/*"`<br>`to = "/.netlify/functions/api/:splat"`<br>`status = 200` | Netlify 只会把**函数名本身**暴露成干净 URL（`/api`），`/api/health`、`/api/search` 这类子路径**不会自动进函数**，必须有这条 redirect。缺了就平台 404 |
| 2. 函数到底部署了没 | 站点 → **Site configuration → Functions**，或 **Deploys → 某次部署 → Functions** 标签，应列出 `api` | 列表是空的 → 当初用了「拖拽 public 文件夹」部署（不带函数），或 `functions` 目录填错。必须用 Git 连接或 CLI 重新部署 |
| 3. 发布目录对不对 | **Site configuration → Build & deployment → Publish directory** 必须是 `public` | 填成仓库根 → 首页 404（因为 `index.html` 在 `public/` 里） |

改完 `netlify.toml` 后：Git 路线 `git push` 触发重新构建；CLI 路线 `netlify deploy --build --prod`。**redirect 规则只在重新部署后生效**，光改本地文件不会更新线上。

验证是否修好，两条都应返回 JSON：

```
https://<你的站>.netlify.app/api          ← 干净 URL，直接命中函数
https://<你的站>.netlify.app/api/health   ← 走 /api/* redirect
```

---

## 五、三种部署方式对照

| 方式 | 命令 | 能不能带函数 | 适合 |
| --- | --- | --- | --- |
| Netlify CLI | 见第二节 | 能 | 不想用 Git、本机没有 Git、要预览环境 |
| Git 连接 | 见第三节 + [DEPLOY-GITHUB.md](DEPLOY-GITHUB.md) | 能 | 长期维护，push 即部署 |
| 拖拽 `public/` 到 Netlify Drop | 网页拖文件夹 | **不能** | 只有静态页，接口会全 404 |

拖拽方式没有函数，`/api/*` 一律 404，页面会停在骨架屏。要接口就必须走前两种。

---

## 六、绑自己的域名

1. 站点页 → **Domain management** → **Add a domain**
2. 填你的域名，Netlify 给一条 `CNAME` 记录（如 `unknown-music.netlify.app`）
3. 到域名商加 DNS：
   - 根域 `@` → `A 75.2.60.5`
   - `www` → `CNAME <站点名>.netlify.app`
4. 等生效（几分钟到几小时），Netlify 自动签 Let's Encrypt 证书

---

## 七、Netlify 上的限制与对策

| 限制 | 具体数值 | 影响 | 对策 |
| --- | --- | --- | --- |
| 函数执行时长 | 同步 10 秒，流式响应最长 26 秒（免费/Pro 同） | 140MB 的母带 FLAC 下载会被掐断 | 母带档在面板里提示「建议本地部署下载」；或改成 96kHz 档（84MB） |
| 函数内存 | 1024MB | 大文件转发占内存 | 已用流式转发，不整包读入内存 |
| 函数体积 | esbuild 打包后 < 50MB | 无影响（本函数约 30KB） | — |
| 带宽 | 免费 100GB/月 | 音频是直连 CDN（`iot202.music.126.net` 等），不消耗你站点带宽 | 音频流走 `/api/stream` 代理会耗带宽，代码里已尽量直连 |
| 冷启动 | 约 300~800ms | 第一次搜索稍慢 | 无感 |
| 没有 ffmpeg | — | 服务端不能转码 | 前端 ffmpeg.wasm（见下） |

### 关于「音频是直连还是代理」

- `/api/song` 只返回**直链**，前端 `<audio src>` 直接指向上游 CDN → 不吃你 Netlify 带宽。
- 但有些 CDN 带 Referer 校验，直连会 403，这时前端自动退回 `/api/stream?u=...` 让函数代理（走 Range 透传，支持拖动进度条）。代理时才算你的带宽。

---

## 八、总访问计数是怎么存的

首页 unknown 标题下方的「总访问次数」由 `POST /api/visits` 提供，存储按环境自动选：

| 环境 | 存储 | 行为 |
| --- | --- | --- |
| Netlify（Git 或 CLI 部署） | **Netlify Blobs**（store 名 `unknown-music`，键 `visits`） | 跨实例、跨部署持久；**不需要任何环境变量或手动开通**，同区域自动可用 |
| 本地 `node server.js` | `data/visits.json` 文件 | 已被 `.gitignore` 排掉，不会提交 |
| Blobs 写入失败时 | 进程内内存计数 | 返回 `storage:"memory"`，刷新会重置，页面照常显示 |

如果你把站点克隆/迁移到别的 Netlify 区域，Blobs 会跟着站点走，计数不会丢。

---

## 九、下载转 MP3 的两条路

| 环境 | 判定依据 | 谁在转 | 表现 |
| --- | --- | --- | --- |
| 本地 `node server.js` | `/api/health` 返回 `transcode:"server"` | 服务器 ffmpeg | 点下载直接拿到 `xxx.mp3`，响应头 `x-transcode: m4a->mp3@320k` |
| Netlify | `transcode:"none"` | 浏览器 ffmpeg.wasm | 先弹「首次转码要下载 30MB 解码核心」，转完再触发保存 |

前端转码细节（`public/app.js` 里 `clientTranscode()`）：

- 用的是单线程版 `@ffmpeg/core@0.12.6`，**不需要**配 COOP/COEP 响应头，Netlify 默认配置就能跑。
- 核心从 unpkg 拉，首次 25~30MB，之后进 HTTP 缓存。
- 体积闸门 `FF_LIMIT = 48MB`：源文件超过这个值就提示「太大，建议按原格式下载」，不会把浏览器拖死。这个闸门只在浏览器转码时生效；本机 Node 版有 ffmpeg，母带 140MB 也照转。
- 目标码率跟着源的档位走：LQ 128k、MQ 160k、HQ 320k、SQ 320k，母带/高解析 320k。
- 下载面板里同时挂了 [freeconvert 在线 MP3 转换器](https://www.freeconvert.com/zh-CN/mp3-converter) 的外链，大文件可以直接跳过去转。

如果你希望 Netlify 上也能服务端转码，只有一个办法：把函数换成自带 ffmpeg 二进制的方式，Netlify Functions 的 Lambda 层不支持这个，得换 Vercel（`@ffmpeg-installer` 可打包进 serverless）或自己的 VPS。

---

## 十、常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 页面出来但列表一直骨架屏 | `/api/*` 404，多半是拖拽部署或 publish 目录填错 | 确认 `publish = "public"`，且用 Git 或 CLI 部署 |
| `/api/health` 显示 Netlify「Page not found」 | 缺 `/api/*` → `/.netlify/functions/api/:splat` 的 redirect（Netlify 不会自动把子路径转给函数） | `netlify.toml` 里补上这段（仓库已带），重新部署；详见第四节 |
| 函数日志 `Cannot find module '../lib/upstream.mjs'` | 函数目录外 import 没被 esbuild 收进去 | `netlify.toml` 里保持 `node_bundler = "esbuild"`，重新部署 |
| 搜索 502 | 上游接口抖动 / 被限频 | 代码里有 90 秒 TTL 缓存和重试，刷新一次即可 |
| 播放到一半 403 | 直链签名过期（CDN 地址带 `auth_key`） | 前端会自动带 `fresh=1` 重取一次，无需手动 |
| 下载按钮没反应 | 浏览器拦截了自动下载 | 允许本站弹窗/下载 |
| 字体没生效 | ttf 没跟上去或体积大加载慢 | 确认 `public/fonts/unknown.ttf` 存在，首次 15MB 需要几秒 |
| 访问计数一直是 1 / 刷新重置 | Blobs 写入失败退回内存计数 | 看 `/api/visits` 返回的 `storage` 字段；确认部署方式带函数（CLI 或 Git），重新部署 |
| 母带播放失败后自己换了首歌 | 24bit 部分曲子没公开直链，前端回退到酷我同曲 | 正常行为，toast 会说明 |
| 母带档按钮写着「长按下载 · 141MB」 | 超过 80MB 的档位改成长按确认，防误点触发百兆下载 | 按住 800ms，底部进度环走满才开始 |
| 24bit 列表没有封面 | 那个源的 `cover` 是黑胶占位图，前端直接不画 | 点播后会自动借酷我的真封面补上 |

---

## 十一、一键部署检查清单

- [ ] 本机已装 Node.js LTS（`node -v` 有输出）
- [ ] `public/fonts/unknown.ttf` 已提交（15MB，Git 允许单文件 < 100MB）
- [ ] `netlify.toml` 字段正确：`publish = "public"`、`functions = "netlify/functions"`、`node_bundler = "esbuild"`、`NODE_VERSION = "24"`
- [ ] `netlify.toml` 里有 `[[redirects]] from = "/api/*" → to = "/.netlify/functions/api/:splat" status = 200`（缺了 `/api/*` 全是平台 404）
- [ ] `lib/upstream.mjs`、`lib/visits.mjs` 与 `netlify/functions/api.mjs` 都在仓库里
- [ ] `public/` 下包含 `apple-music.css`、`ui-moments.css`、`ui-moments.js`
- [ ] 部署后 `/api/health` 能返回 JSON，`sources` 顺序为 kuwo/qq/netease/bit24
- [ ] `POST /api/visits` 返回 `storage:"netlify-blobs"`
- [ ] 手机上打开，底部播放条贴底、点封面能进歌词页
