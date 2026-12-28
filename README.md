# 拾音 SHIYIN · PWA 音乐播放器

> 把喜欢的声音，捡回来。

| 阶段 | 位置 |
| --- | --- |
| 前端应用（Vue 3 + Vite + TypeScript + vite-plugin-pwa，移动端优先） | 仓库根目录 `src/` |
| 后端 BFF（Hono + `node:sqlite`，登录会话、账号管理与 Navidrome 凭据绑定） | `server/` |
| 界面设计稿 v0.2（静态展板：移动端 8 屏 / 桌面端 2 屏 / 设计规范） | [`design/index.html`](design/index.html)，浏览器直接打开 |

## 运行

```bash
npm install
cp .env.example .env              # 填写 SESSION_SECRET、NAVIDROME_URL、ADMIN_USERNAME、ADMIN_PASSWORD_HASH
npm run hash-password -- '你的密码' # 生成 ADMIN_PASSWORD_HASH（密码长度 8–128）
npm run dev       # 同时启动前端（http://localhost:5173）与 BFF（http://localhost:8787）；已开 host，手机可连同一局域网访问
npm run build     # 类型检查（应用 + Service Worker + BFF）+ 构建到 dist/（含 manifest 与 sw.js）
npm run preview   # 预览构建产物：http://localhost:4173（PWA / 离线能力在这里验证；需同时运行 BFF）
npm run typecheck # 只做类型检查
npm test          # 运行前端与 BFF 测试
```

其他脚本：`npm run dev:web`（仅前端）、`npm run dev:server`（仅 BFF，热重载）、`npm run start:server`（仅 BFF，不监听改动）。

登录与账号由 `server/` 下的 BFF 提供；Vite 的开发与预览服务器都把 `/api` 代理到 `http://localhost:8787`。前端曲库、专辑封面与音源目前仍是占位内容（见下文「占位素材与生成脚本」）；BFF 已提供 Navidrome 曲库与播放接口，见「Navidrome 曲库与播放接口（BFF）」。

## 登录与账号

- **环境变量**：复制 `.env.example` 为 `.env`，填写：
  - `SESSION_SECRET`：会话令牌签名密钥，至少 32 字符；
  - `NAVIDROME_URL`：你的 Navidrome 地址（`http://` 或 `https://`）；
  - `ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`：初始管理员账号与密码哈希，用 `npm run hash-password -- '你的密码'` 生成哈希。
  - 其他可选项见 `.env.example`：`PORT`、`HOST`（默认 `127.0.0.1`）、`DB_PATH`（默认 `./data/shiyin.sqlite`）、`APP_ORIGINS`、`TRUST_PROXY`、`COOKIE_SECURE`、`LOGIN_FAILURE_DELAY_MS`。
- **启动与初始管理员**：`npm run dev` 同时启动前端（5173）与 BFF（8787）。首次启动（用户表为空）会按环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH` 创建管理员；不开放自助注册。
- **使用流程**：未登录访问任何页面会跳转到 `/#/login`。管理员登录后在首页右上角头像进入资料页（`/#/profile`），可以修改显示名与预设头像；再进入「管理家人账号」（`/#/admin/users`）创建成员账号，并为成员绑定其 Navidrome 用户名与 API key（绑定前会校验凭据）。成员登录后同样从首页头像进入资料页，但看不到用户管理入口。
- **会话**：登录后由 BFF 设置 `HttpOnly`、`SameSite=Lax` 的会话 Cookie（`shiyin_session`），勾选「记住我」会延长有效期；退出登录后回到登录页。写接口会校验 `Origin`：来源不在 `APP_ORIGINS` 中会被拒绝（无 `Origin` 的非浏览器请求放行）。
- **公网部署**：需通过 HTTPS 反向代理对外提供服务，并设置 `COOKIE_SECURE=1`；仅在反向代理会正确覆盖 `X-Forwarded-For` 时设置 `TRUST_PROXY=1`；`APP_ORIGINS` 必须配置为实际站点来源（逗号分隔，如 `https://music.example.com`）。前端构建产物为相对路径 + hash 路由，BFF 通过 `/api/*` 提供接口。BFF 默认只监听回环地址 `127.0.0.1`，保持在反向代理后面时不要修改 `HOST`；只有在防火墙或容器网络隔离确保外部无法直连 8787 端口时，才显式设置 `HOST=0.0.0.0`。
- **范围说明**：BFF 的音乐接口（曲库、搜索、封面、音频流、歌词、收藏、播放上报）已实现，见下文「Navidrome 曲库与播放接口（BFF）」；本阶段前端仍使用占位曲库与占位音源，下一步前端计划会接入这些接口。

## Navidrome 曲库与播放接口（BFF）

`server/routes/music.ts` 在 `/api` 下提供曲库浏览与播放相关接口，均由 BFF 按当前登录用户绑定的 Navidrome 用户名与 API key 调用上游：

- **需要登录且已绑定 Navidrome**：未登录返回 `401 unauthenticated`；应用账号未绑定 Navidrome（或绑定已失效）返回 `409 navidrome_not_bound`。绑定由管理员在「管理家人账号」中完成。
- **多用户隔离**：每个用户始终使用自己的 Navidrome 凭据请求上游，曲库缓存也按应用用户隔离；管理员只能访问自己的曲库与凭据，不能访问其他成员的凭据或曲库，管理权限也不会绕过数据隔离。
- **错误映射**：Subsonic 40 / 42 / 43 → `502 navidrome_auth_failed`，50 → `403 navidrome_forbidden`，70 → `404 not_found`；网络异常或上游响应异常 → `502 navidrome_unreachable`。错误响应不会泄露上游详情或 `nds_` API key。

### 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/library/stats` | 歌曲 / 专辑 / 歌手 / 歌单数量 |
| GET | `/api/songs` | 全库歌曲，支持 `sort`（`recent` / `title` / `duration`）、`order`、`offset`、`limit`、`artistId` |
| GET | `/api/albums` | 专辑列表，支持 `sort`（`newest` / `recent` / `frequent` / `starred` / `alphabetical` / `random`）、`offset`、`limit` |
| GET | `/api/artists` | 歌手列表 |
| GET | `/api/playlists` | 歌单列表 |
| GET | `/api/albums/:id`、`/api/artists/:id`、`/api/playlists/:id` | 专辑 / 歌手 / 歌单详情与曲目 |
| GET | `/api/tracks/:id` | 曲目详情 |
| GET | `/api/tracks/:id/lyrics` | 歌词（优先同步行；无同步歌词时回退纯文本） |
| GET | `/api/search?q=&type=` | 搜索歌曲 / 专辑 / 歌手 / 歌单；基于 BFF 缓存的全库做「包含」匹配（不区分大小写），不是 Navidrome 原生前缀搜索 |
| GET | `/api/discover`、`/api/moods`、`/api/moods/:id` | 发现页（最近添加 / 常听 / 最近播放 / 收藏 / 随机 / 曲风）与心情 / 曲风专辑 |
| GET | `/api/starred` | 收藏的歌曲 / 专辑 / 歌手 / 歌单 |
| PUT | `/api/star` | 喜欢 / 收藏 / 取消，请求体 `{ id, type, starred }`（`type` 为 `song` / `album` / `artist` / `playlist`） |
| POST | `/api/scrobble` | 播放上报，请求体 `{ submissions: [{ id, time?, submission? }] }`，支持批量补报 |
| GET | `/api/cover/:coverArtId?size=` | 封面代理（`size` 默认 512，范围 32–2048），返回稳定同源 URL |
| GET | `/api/tracks/:id/audio` | 音频代理，取 Navidrome 原文件并透传 `Range` / `If-Range`（返回 `206` / `416` 与 `Content-Range`），地址为稳定同源 URL |

- 曲库元数据按用户短时缓存（约 60 秒，`search3` 全量分页 + `getPlaylists`），因此搜索支持对全库的「包含」匹配；`star` 后会刷新当前用户的缓存。
- 封面与音频地址为稳定的同源 URL（`/api/cover/{coverArtId}?size=`、`/api/tracks/{id}/audio`），不含会轮换的 token 或时间戳，鉴权使用同源会话 Cookie，可直接用于 `<audio>`、Media Session 与 Service Worker 离线缓存（`shiyin-media-v1` 匹配 `/api/tracks/*/audio`）。
- **尚未实现**：显式转码（音频代理目前始终取原文件）、歌单写操作（新建 / 修改 / 删除）、播放队列跨设备同步（`playqueue`）、相似歌曲。
- **前端状态**：本阶段前端仍使用 `src/data/catalog.ts` 的占位曲库与占位音源；这些 BFF 接口已就绪，下一步前端计划会接入（替换曲库、封面 / 音源地址，并接入搜索、收藏、播放上报与离线下载）。

## 已实现的页面

| 路由 | 页面 | 内容 |
| --- | --- | --- |
| `/` | 首页 | 按时段问候 + 日期；心情胶囊切换「为你精选」；「继续聆听」横滑卡片（可播放 / 进入歌单）；底部常驻迷你播放器 + 三页签 |
| `/library` | 音乐库 | 全部 / 歌曲 / 专辑 / 歌手 / 歌单 五种视图；排序（最近添加 / 歌名 / 时长）；点歌手筛选其歌曲；右上角外观切换（深色「夜幕」/ 浅色「晨雾」） |
| `/search` | 搜索 | 实时搜索歌曲、专辑、歌单并高亮关键词；历史搜索（写入本地存储、可清空）；热搜榜；猜你想听；无结果时的引导 |
| `/playlist/:id`、`/album/:id` | 歌单 / 专辑详情 | 取封面主色的沉浸头图；播放全部 / 随机播放 / 下载（整张列表写入离线缓存，可取消）/ 收藏；曲目列表，正在播放的曲目以赤陶 / 落日橘标题与均衡器标记 |
| `/now-playing` | 正在播放 | 专辑环境光 + 黑胶（随播放状态转停）；波形进度条（点击、拖动、键盘左右键）；播放 / 暂停 / 上一首 / 下一首 / 随机 / 循环；喜欢；歌词、定时、分享、队列工具条；同步系统 Media Session |
| `/now-playing?sheet=queue` | 播放队列 | 从底部升起的抽屉：当前曲目置顶；「接下来播放」可点选切换；编辑模式可移除；随机开关；「自动播放相似歌曲」开关 |
| `/lyrics` | 歌词 | 按播放进度自动定位当前句并滚动居中；当前句放大加下划线；点击任意一句跳转到该句；保留精简控制条与波形 |
| `/splash` | 启动页 | 新会话冷启动打开首页时先展示约 1.5 秒的品牌启动页，之后自动进入首页 |
| `/login` | 登录 | 用户名 + 密码 +「记住我」；已登录访问会回到首页；未登录访问任何页面都会带 `redirect` 参数跳转到这里 |
| `/profile` | 账号资料 | 显示当前账号信息、Navidrome 绑定状态；修改显示名与预设头像；退出登录；管理员额外显示「管理家人账号」入口 |
| `/admin/users` | 管理家人账号 | 仅管理员可访问：创建成员、修改显示名、启用 / 停用、重置密码、绑定 / 重新绑定 / 解绑成员的 Navidrome 用户名与 API key |

所有页面共用同一份播放状态：在音乐库、搜索结果或歌单里点歌只会切换底部迷你播放器；迷你播放器向上滑出正在播放页，正在播放再向上推出歌词页。路由由登录守卫保护：除 `/login` 外都需要登录，`/admin/users` 还需要管理员角色。

## PWA 能力

- **Web App Manifest**（`vite-plugin-pwa` 生成 `manifest.webmanifest`）：名称「拾音 SHIYIN / 拾音」，`display: standalone`，`start_url` 与 `scope` 为相对路径 `./`（可挂在任意子路径下），`theme_color` / `background_color` `#0C0C10`，图标 192 / 512 / 512 maskable，两个快捷方式（搜索、音乐库 → `./#/search`、`./#/library`）。另在 `index.html` 头部提供 iOS 的 `apple-touch-icon` 与 `apple-mobile-web-app-*` meta。
- **Service Worker**（`src/sw.ts`，`injectManifest` 策略）：
  - **预缓存应用外壳**（约 1 MB）：`index.html`、入口 JS / CSS、manifest、图标、favicon、8 张 512 px 锁屏封面。首次访问后完全离线可打开。
  - **字体分片走运行时缓存**（`shiyin-fonts-v1`，CacheFirst）：思源宋体 / 思源黑体按 `unicode-range` 拆成很多小片，只缓存实际用到的字；不把它们放进预缓存，避免首次安装下载 20 MB 字体。
  - **音源走运行时缓存**（`shiyin-media-v1`）：`<audio>` 会带 `Range` 请求，Service Worker 首次遇到某首歌时不带 Range 拉完整文件存进缓存，之后包括离线在内都从整首响应里切出 `206 Partial Content` 返回。
  - 新版本 `skipWaiting` + `clientsClaim`，配合 `registerType: 'autoUpdate'`：部署新构建后，用户再次打开即自动切到新版本。
- **离线行为**：打开过的页面、用过的字体、播放过的歌和「下载」过的整张歌单 / 专辑离线都能用；离线播放没缓存过的歌会提示「音频加载失败，请稍后重试」并停在暂停态。
- 验证 PWA 请用 `npm run build && npm run preview`（`npm run dev` 不注册 Service Worker）。

## 音频与 Media Session

- **真实播放**：用单例 `HTMLAudioElement` 播放 `src/assets/audio/<track-id>.mp3`，进度、时长都以音频元素为准（元数据加载前用曲库时长兜底）。播放到结尾按「列表循环 / 单曲循环 / 不循环 + 随机」自动切歌；进度每 3 秒落盘，刷新或重开后恢复曲目与进度，默认保持暂停不自动出声，点播放从原位置继续。
- **占位音源**：25 首 MP3 不是真实歌曲，而是按每首歌的封面风格 / 时长 / 标签用脚本合成的氛围音乐（铺底和弦、贝斯、琶音、轻打击，以及海浪、雨声、黑胶底噪；每首时长与 `src/data/catalog.ts` 一致，带 ID3 标题 / 歌手 / 专辑，48 kbps 单声道，共约 31 MB）。换成真实音源时，把文件按 `<track-id>.mp3` 放进 `src/assets/audio/` 重新构建即可；播放页封面角标如实写着「示例音源 · MP3」。
- **Media Session**：同步锁屏 / 通知栏 / 系统媒体面板——
  - 元数据：标题、歌手、专辑、512 × 512 封面（`src/assets/artwork/*.png`，由设计稿里的 8 张矢量封面导出）；
  - 状态：`playbackState`（playing / paused）与 `setPositionState`（进度每秒刷新一次）；
  - 指令：`play`、`pause`、`stop`、`previoustrack`、`nexttrack`、`seekto`、`seekbackward`、`seekforward` 全部接到播放器动作。
- 离开页面后继续播放、锁屏控制是否可见取决于浏览器 / 系统的媒体策略。

## 交互与状态说明

- **本地持久化**（`localStorage`）：当前队列、曲目下标与播放进度、随机 / 循环模式、来源标签、喜欢、歌单/专辑收藏、主题、历史搜索；刷新或重新打开后恢复。
- **主题**：首屏绘制前由 `index.html` 头部内联脚本确定 —— 已保存的选择优先，否则跟随系统 `prefers-color-scheme`；在「音乐库」右上角太阳 / 月亮按钮切换并记住。`?theme=light`、`?theme=dark` 只做预览覆盖，不写入存储。
- **路由**：hash 路由 + 相对资源路径（`base: './'`），构建产物放在任意静态目录 / 子路径下都能用；Service Worker、manifest、图标路径同样相对。深链如 `/#/now-playing`、`/#/lyrics` 关闭时若无应用内历史会回退到首页（歌词回退到播放页）。
- **桌面浏览器**（宽度 ≥ 760px）：应用收进与设计稿一致的手机外框（406px 宽，高度 `min(860px, 视口高 - 48px)`）居中展示；手机上全屏铺满，适配 `env(safe-area-inset-*)`。
- **字体**：思源宋体 / 思源黑体（`@fontsource-variable`，按 unicode-range 分片按需加载）+ 内置的 Instrument Serif、Manrope（`src/assets/fonts`）。
- **占位交互**（点了只弹轻提示）：新建歌单（＋）、定时关闭、分享、更多菜单；歌词页的「译」标记与队列抽屉的「自动播放相似歌曲」开关目前只是界面状态。

## 占位素材与生成脚本

| 内容 | 位置 | 重新生成 |
| --- | --- | --- |
| 曲库数据（8 张专辑 / 25 首歌 / 8 个歌单 / 热搜 / 4 首完整歌词） | `src/data/catalog.ts` | 手动编辑 |
| 专辑封面插画（矢量，内联在 `index.html` 的 SVG 精灵里） | `index.html` | 设计稿原样 |
| 占位音源（25 首 MP3，约 31 MB） | `src/assets/audio/<track-id>.mp3` | `uv run --quiet --with numpy python scripts/make_audio.py [track-id …]`（需要 PATH 里有带 libmp3lame 的 `ffmpeg`；曲目信息从 `catalog.ts` 读取） |
| 锁屏 / 通知栏封面（512 px PNG） | `src/assets/artwork/<art>.png` | `node scripts/make-artwork.mjs`（用本机 Chrome / Edge 无头渲染 `index.html` 里的 `#art-*`，可用 `CHROME_PATH` 指定浏览器） |
| PWA 图标（192 / 512 / maskable 512 / apple-touch 180） | `public/icons/`、`public/apple-touch-icon.png` | `uv run --quiet --with pillow python scripts/make_icons.py` |

音频脚本按封面风格（`art`）选择编曲预设并可复现（以曲目 id 作随机种子）；封面 PNG 与图标都由仓库内图形生成，无外部素材。

## 目录结构

```
index.html                # 入口：SVG 精灵（图标 / 品牌标 / 8 张专辑封面）+ 首屏主题同步脚本
vite.config.ts            # base './'、Vue、VitePWA（injectManifest + manifest + 图标 / 快捷方式）、/api 开发与预览代理
tsconfig.json             # 应用类型配置（不含 sw.ts）
tsconfig.sw.json          # Service Worker 类型配置（WebWorker lib）
tsconfig.server.json      # BFF 类型配置
.env.example              # 环境变量样例（端口、数据库、会话密钥、Navidrome、初始管理员、Origin 等）
server/
├── index.ts              # BFF 入口：读取 .env、加载配置、打开 SQLite 并监听 8787
├── app.ts                # Hono 应用：健康检查、Origin 校验、鉴权与各路由挂载
├── config.ts             # 环境变量解析与校验
├── db.ts                 # node:sqlite 打开与表结构迁移
├── types.ts              # AppEnv 等共享类型
├── auth/                 # 密码哈希（argon2id）、会话仓库、Cookie、鉴权中间件、Origin 校验、登录限流、客户端 IP
├── users/                # 用户仓库与初始管理员创建
├── routes/               # /api/auth、/api/me、/api/admin（用户管理与 Navidrome 绑定）、/api 音乐接口（曲库、搜索、封面、音频、收藏、播放上报）
├── navidrome/            # Subsonic 客户端、曲库缓存、DTO 映射、绑定校验与错误映射
├── security/             # API key 加密
└── test/                 # 测试辅助
src/
├── main.ts               # 创建应用、引入字体与样式、初始化播放器与 Media Session、注册 Service Worker
├── sw.ts                 # Service Worker：预缓存外壳；字体 / 音源运行时缓存；音源 Range 切片
├── App.vue               # 手机外框 + 页面切换过渡（升起 / 退场 / 淡入淡出）+ 轻提示
├── router.ts             # 路由、登录守卫（未登录跳登录页、管理页要求管理员）与冷启动启动页守卫
├── api/                  # API 客户端（统一错误处理、401 回登录）与认证 / 用户管理接口封装
├── views/                # HomeView / LibraryView / SearchView / CollectionView / NowPlayingView / LyricsView / SplashView / LoginView / ProfileView / AdminUsersView
├── components/           # AppIcon、AlbumArt、Cover、EqBars、WaveBar、TrackRow、MiniPlayer、TabBar、AppDock、QueueSheet、Highlight
├── stores/
│   ├── player.ts         # 真实 <audio> 播放、队列 / 循环 / 随机、喜欢与收藏、持久化、Media Session 同步
│   ├── auth.ts           # 登录态仓库：会话检查、登录 / 退出、用户资料更新
│   ├── ui.ts             # 主题切换、轻提示
│   └── search.ts         # 搜索历史
├── data/
│   ├── catalog.ts        # 示例曲库：8 张专辑 / 25 首歌曲 / 8 个歌单 / 热搜 / 歌词
│   └── media.ts          # 音源与锁屏封面 URL 映射（import.meta.glob）
├── lib/                  # 时间格式化、本地存储、Media Session 封装、离线音频缓存（下载 / 取消下载）、预设头像
├── assets/
│   ├── audio/            # 占位音源 MP3（运行时缓存）
│   ├── artwork/          # 锁屏封面 PNG（预缓存）
│   └── fonts/            # Instrument Serif / Manrope（woff2）
├── styles/
│   ├── tokens.css        # 深色「夜幕」设计令牌（字体栈、颜色、缓动）
│   ├── base.css          # 重置、应用外框、屏幕通用组件（与设计稿类名一致）
│   ├── screens.css       # 各界面样式
│   ├── light.css         # 浅色「晨雾」令牌与组件覆写
│   ├── app.css           # 页面过渡、队列抽屉过渡、音乐库列表、搜索结果、轻提示
│   ├── auth.css          # 登录 / 资料 / 用户管理页样式
│   └── fonts.css         # 内置拉丁字体 @font-face
└── composables/          # useOverlay（关闭叠加层 / 二级页）
public/
├── favicon.svg
├── icons/                # PWA 图标（192 / 512 / maskable 512）
└── apple-touch-icon.png
scripts/
├── hash-password.ts      # 生成 ADMIN_PASSWORD_HASH / 成员密码哈希
├── make_audio.py         # 合成占位音源
├── make_artwork.mjs      # 导出锁屏封面 PNG
└── make_icons.py         # 生成 PWA 图标
design/                   # 界面设计稿 v0.2（静态展板，保留作设计参考）
```

## 尚未实现 / 下一步

1. **前端接入 Navidrome 曲库**：BFF 已实现曲库、搜索、封面、音频流代理、歌词、收藏与播放上报接口（见「Navidrome 曲库与播放接口（BFF）」），但前端目前仍使用 `src/data/catalog.ts` 与 `src/data/media.ts` 的占位数据；下一步前端计划会替换占位曲库并接入这些接口。BFF 侧尚未实现转码、歌单写操作、播放队列跨设备同步与相似歌曲（见 [`docs/navidrome-integration-analysis.md`](docs/navidrome-integration-analysis.md)）。
2. **账号功能补充**：头像上传（当前仅预设头像）；成员自助修改密码的独立入口（目前可由管理员在用户管理页重置密码）。
3. **桌面端布局**：设计稿里的两块 1440 × 900 布局（桌面首页、沉浸歌词）尚未实现，目前宽屏下以手机外框展示。
4. **占位功能**：新建歌单、定时关闭、分享、更多菜单；歌词翻译（「译」）；「自动播放相似歌曲」开关的实际行为；「下载」目前逐首串行缓存（按钮 title 显示百分比，没有独立进度界面，已下载的部分在中断后会保留）。
5. **PWA 细节**：应用内安装引导、更新提示（目前静默自动更新）等尚未做。

## 界面设计稿（design/）

`design/index.html` 是 v0.2 静态展板，无需构建、无外部依赖：

- **移动端 08**：首页 / 音乐库 / 搜索 / 正在播放 / 歌词 / 歌单详情 / 播放队列 / 启动页（基准 390 × 844）
- **桌面端 02**：桌面端首页 / 桌面端沉浸歌词（基准 1440 × 900）
- **设计规范 01**：设计理念、双主题色彩、字体层级、核心组件、图标、PWA 与动效约定

右上角「深色 / 浅色」开关可切换整套展板；`?theme=light`、`#desktop`、`#spec` 可直接打开对应视图。

### 设计令牌

**深色主题 · 夜幕 Nightfall**

| 项目 | 取值 |
| --- | --- |
| 背景 | 夜幕 0 `#070709` / 夜幕 1 `#0C0C10` / 夜幕 2 `#131318` / 夜幕 3 `#1A1A21` |
| 文字 | 奶油白 `#F5EFE4`（100% / 66% / 43% / 25%） |
| 主色 | 落日橘 `#FF6B3D`；点缀 琥珀金 `#FFB23E` |

**浅色主题 · 晨雾 Morning Mist**

| 项目 | 取值 |
| --- | --- |
| 背景 | 晨雾 0 `#E4EAE8` / 晨雾 1 `#F2F5F3` / 瓷白 `#FFFFFF` / 晨雾 2 `#E7EDEA` |
| 文字 | 墨青 `#15211E`（100% / 68% / 48% / 28%） |
| 主色 | 落日橘 `#FF6B3D` 仅作填充；文字与图标改用赤陶 `#B83C0B`，填充上的文字用暖白 `#FFF9F3` |

**通用**：标题 Noto Serif SC 700–900；界面 Manrope + Noto Sans SC；数字与英文点缀 Instrument Serif；封面 28 / 卡片 20–22 / 列表封面 13 / 胶囊 999，8pt 网格；热区 ≥ 44 × 44。
