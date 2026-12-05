# unknown音乐搜索

黑白 iOS 风格的音乐搜索站。四个音源、在线播放、滚动歌词、下载可选转 MP3。前端纯静态，后端一个 Node 文件（部署到 Netlify 时换成同名 Function）。交互层按 [ui-moments](https://github.com/guanmo-ai/ui-moments) 的动效原型改写：弹簧、里程表、涟漪、磁吸、倾斜、长按、下拉刷新。

---

## 一、跑起来

```bash
cd music-site
npm install
npm start          # http://127.0.0.1:5178
```

`npm install` 会装 `@ffmpeg-installer/win32-x64`（自带 libmp3lame 的 ffmpeg 4.1），M4A/FLAC 转 MP3 就靠它。没有这个二进制时服务端自动降级成「原样转发」，前端会改用浏览器里的 ffmpeg.wasm 转。

部署到 Netlify 的完整步骤见 **[DEPLOY-NETLIFY.md](DEPLOY-NETLIFY.md)**；接入 GitHub 仓库（装 Git、建仓库、认证、push、连 Netlify 自动部署）的逐步教程见 **[DEPLOY-GITHUB.md](DEPLOY-GITHUB.md)**。

---

## 二、四个音源

| 控件 | source | 上游 | 档位 | 歌词 |
| --- | --- | --- | --- | --- |
| 酷我 | `kuwo` | 飞鸟·轻音 `?api=...` | SQ flac / HQ mp3 / MQ ogg / LQ m4a | 有 |
| QQ音乐 | `qq` | 同上 | SQ flac / HQ m4a / MQ m4a / LQ m4a | 有 |
| 网易云 | `netease` | 同上 | 单档 mp3 | 有 |
| 24bit | `bit24` | `www.24bit.net` | 至臻母带 flac 24bit/192kHz、高解析 flac 24bit/96kHz | 部分有 |

- 切源会保留当前关键词自动重搜，播放器停掉、队列清空。
- 24bit 的曲目有一半没公开直链（`/music/a/<id>` 页面里没塞地址），点播时自动去酷我用同名曲顶上，列表里那一条也会换成酷我的 id，不会反复失败。
- 24bit 的 `cover` 字段有一半是网易云的黑胶占位图，列表里直接不画（留渐变底），点播后自动去酷我借一张真封面补到底部栏和播放界面。
- 24bit 的歌词载荷经常张冠李戴（试过「晴天」拿到《人面桃花》的词），所以母带源一律优先用酷我同曲的歌词，取不到才用回它自己的。
- 24bit 的直链是网易云 CDN 的签名地址（带 `auth_key`），会过期，播放失败时前端自动带 `fresh=1` 重取一次并回到原来的播放位置。

---

## 三、界面

- **首页**：四个流动的黑白光斑（36~60s 循环）+ 颗粒 + 暗角，主字用 `PingFang UI SC`（`public/fonts/unknown.ttf`，700 字重映射到 100~900）。
- **列表**：序号 / 封面 / 歌名-歌手 / 专辑 / 时长 / 下载，逐行 18ms stagger 入场；正在播的那行右侧是三根跳动的竖条。
- **底部播放条**：磨砂玻璃，顶部 3px 进度条可点；封面、歌名、上一首/播放/下一首、音质 pill、下载、歌词按钮。
- **播放界面**：点封面或歌词按钮从下往上推入（460ms，`cubic-bezier(.32,.72,0,1)`），背景是同一张封面模糊 + 提饱和 + 压暗，左边大封面和标题，右边滚动歌词，当前行纯白放大 1.035，上下用 mask 渐隐。歌词行可点跳转，手滑期间暂停自动跟随 3 秒。桌面支持右上角关闭，移动端支持下拉手柄收起（下拉时用 `rubberBand` 做带阻尼的跟手，松手按速度判定回弹或关闭）。
- **下载面板**：右下角弹出（靠近点击的按钮，`transform-origin` 对齐），先选音质档位再选「转 MP3 / 保留原格式」，默认选中正在播的那一档；超过 80MB 的档位（母带）按钮变成「长按下载 · 141MB」，按住 800ms 进度条走满才开始。

### 动效层（`public/motion.js`）

照搬 ui-moments 原型里的那套手感，不引入任何框架：

| 函数 | 用在哪儿 | 参数 |
| --- | --- | --- |
| `spring(key,to,paint,{velocity,duration})` | 源切换滑块、底部进度条、播放界面回弹 | `decay=exp(-15t)`、`cos/sin(13t)`、0.48s、可中断续跑 |
| `odometer(el,text)` | 播放器时间、播放界面时间 | 逐位滚动 280ms |
| `ripple(host,e)` | 行、源、图标按钮的按下涟漪 | 620ms 扩散 |
| `magnet(container,{strength})` | 列表整块随指针轻移 | 5px |
| `tilt(el,{max})` | 播放界面封面、底部封面 | 4.5° / 7° + 1.015 缩放 |
| `holdToConfirm(el,{duration})` | 母带长按下载 | `--hold` 0→1，800ms |
| `pullToRefresh(scroller,indicator)` | 列表下拉刷新（阈值 64px） | 松手即重载列表 |
| `pointerDrag(handle,...)` | 播放界面下拉收起 | 100ms 速度窗、横竖意图判定 |

节奏上：按下 80~120ms 出反馈（涟漪、hover 提亮），面板 150ms 弹出，播放界面 460ms 推出，弹簧统一 0.48s。`prefers-reduced-motion` 时全部关掉。

---

## 四、下载与转码

| 场景 | 判定 | 谁在转 | 产出 |
| --- | --- | --- | --- |
| 源就是 mp3（酷我 HQ、网易云全档） | `type === 'mp3'` | 不用转 | 直接落盘 |
| 本地 Node（有 ffmpeg） | `/api/health` → `transcode:"server"` | 服务端 ffmpeg | `xxx.mp3`，320k CBR，响应头 `x-transcode: m4a->mp3@320k` |
| Netlify（无 ffmpeg） | `transcode:"none"` | 浏览器 ffmpeg.wasm | 先提示下载核心，转完再保存 |
| 选了「保留原格式」 | — | 不用转 | `.m4a` / `.flac` / `.ogg` 原文件 |

浏览器转码用的是单线程 `@ffmpeg/core@0.12.6`，不需要 COOP/COEP 头；源文件超过 48MB 时不给转（会提示按原格式下载），避免把标签页拖死。

---

## 五、接口

服务端与 Netlify Function 共用 `lib/upstream.mjs`，路由完全一致：

| 路由 | 参数 | 返回 |
| --- | --- | --- |
| `GET /api/health` | — | `{ok, engine, transcode, ffmpeg, sources}` |
| `GET /api/sources` | — | 音源列表 |
| `GET /api/recommend` | `pn` | 推荐 30 首 |
| `GET /api/search` | `key` `pn` `source` | `{songs[], total, hasMore}` |
| `GET /api/suggest` | `key` | 搜索建议 |
| `GET /api/song` | `id` `source` `fresh` | `{qualities[{index,code,type,label,size,url}], pic}` |
| `GET /api/lyrics` | `id` `source` `title` `dur` | `{gc}` LRC 文本 |
| `GET /api/stream` | `u` | 透传上游音频，保留 Range/206 |
| `GET /api/download` | `id` `source` `type` `fmt` `title` `artist` `album` `bitrate` | 文件流 |

直链解析结果进内存缓存（最多 600 条，TTL 90s），同一首歌第二次点播基本 0 延迟。

---

## 六、目录

```
music-site/
├─ lib/upstream.mjs           两个上游的封装 + 缓存 + 直链校验（前后端共用）
├─ server.js                  本地 Node 服务器（静态 + /api/* + ffmpeg 转码）
├─ netlify/functions/api.mjs  Netlify Functions v2，同一个路由表
├─ netlify.toml               发布配置
├─ public/                    静态站点
│  ├─ index.html
│  ├─ styles.css
│  ├─ app.js
│  ├─ motion.js               动效层（弹簧 / 里程表 / 涟漪 / 磁吸 / 倾斜 / 长按 / 下拉）
│  ├─ favicon.svg             纯黑圆 + 白 u
│  └─ fonts/unknown.ttf       PingFang UI SC
├─ verify-v2.mjs              无头浏览器自检（桌面 + 移动端 + 真下载）
├─ verify.mjs                 第一版留存的自检脚本
├─ DEPLOY-NETLIFY.md          Netlify 部署教程
├─ DEPLOY-GITHUB.md           接入 GitHub 仓库教程
└─ README.md
```

---

## 七、自检

```bash
node verify-v2.mjs
```

会依次跑：首页渲染与字体 → 酷我搜索/播放 → 播放界面歌词与点击跳转 → 下载面板 → QQ 音乐 `m4a -> mp3` 真转码（读响应头）→ 24bit 搜索/播放/歌词/档位 → 390×844 移动端横向溢出与布局。截图落在 `shot-v2-*.png`，有 console 错误退出码为 1。

---

## 八、已知限制

- 上游是三方接口，被限频或多源临时抽风时会 502；有 90s 缓存和一次重试，刷新一下通常就好。
- 母带档（140MB FLAC）在 Netlify 上会被函数 26s 上限截断，本地 Node 部署不受影响。
- 24bit 的歌词只有部分曲目带，缺失时自动用酷我同曲歌词顶上。
- 字体 15MB，首次加载需要几秒（已 preload + 一年强缓存）。
- 上游 LRC 里的「该音源由 飞鸟·轻音 提供服务 / 官网:飞鸟.site / ————下面是正歌部分————」这类水印行、以及首行重复的「歌名 - 歌手」，前端会过滤掉。
