# 拾音 SHIYIN · 音乐播放器与账号管理后台

> 把喜欢的声音，捡回来。

| 阶段 | 位置 |
| --- | --- |
| Web 端账号管理后台（Vue 3 + Vite + TypeScript，仅保留登录与管理员账号管理） | `web/` |
| 后端 BFF（Go 1.23 + `net/http` + `modernc.org/sqlite`，登录会话、账号管理与 Navidrome 凭据绑定） | `server/` |
| NSH 跨平台原生客户端（Native Shell + TSX，音乐播放器；复用同一个 BFF） | `app/`（清单为根目录 `nsh.json`），见下文「NSH 原生客户端」 |
| 界面设计稿 v0.2（静态展板：移动端 8 屏 / 桌面端 2 屏 / 设计规范） | [`design/index.html`](design/index.html)，浏览器直接打开 |

> Web 端原有的音乐播放器（首页、音乐库、搜索、正在播放、歌词、账号资料等）已移除，播放功能只在 `app/` 的原生客户端中提供；`web/` 仅保留管理员登录与账号管理控制台。

## 运行

需要 Node.js 与 **Go 1.23+**（BFF 使用 Go 的 `net/http` 与 `modernc.org/sqlite`；确认 `go version` 输出至少为 `go1.23`）。

> `go -C server` 会把工作目录切到 `server/`；服务入口会自动识别仓库根目录，因此 `.env` 与相对的 `DB_PATH` 始终相对仓库根目录解析（`server/` 下存在自己的 `.env` 时以 `server/` 为准）。

```bash
npm install
cp .env.example .env              # 填写 SESSION_SECRET、NAVIDROME_URL、ADMIN_USERNAME、ADMIN_PASSWORD_HASH
npm run hash-password -- '你的密码' # 生成 ADMIN_PASSWORD_HASH（密码长度 8–128）
npm run dev       # 同时启动前端（http://localhost:5173）与 BFF（http://localhost:8787）；已开 host，手机可连同一局域网访问
npm run build     # 管理后台类型检查 + 构建到 web/dist/ + go build
npm run preview   # 预览构建产物：http://localhost:4173（需同时运行 BFF）
npm run typecheck # 管理后台 vue-tsc 类型检查 + go vet
npm test          # 运行前端测试（vitest）与 Go 测试（go test ./...）
```

也可以直接运行 `./scripts/dev.sh` 同时启动前后端（等价于 `npm run dev`，按 Ctrl+C 会一并停止两个进程）。

其他脚本：`npm run dev:web`（仅前端）、`npm run dev:server`（仅 BFF）、`npm run start:server`（仅 BFF）、`npm run test:web`（仅前端测试）、`npm run test:server`（仅 Go 测试：`go -C server test ./...`）。也可以直接进入 `server/` 运行 `go test ./...`、`go vet ./...`、`go build ./...`（`CGO_ENABLED=0` 可编译）。

登录与账号由 `server/` 下的 BFF 提供；`web/` 是 Vite 项目根目录（`index.html`、`public/`、`src/` 与构建产物 `web/dist/` 都在其中）。Vite 的开发与预览服务器都把 `/api` 代理到 `http://localhost:8787`。`npm run dev` 同时启动 BFF（8787）与前端（5173）。

**使用前提**：必须先由管理员在「管理家人账号」（`/#/admin/users`）为每个成员绑定其 Navidrome 用户名与 API key；未绑定或绑定失效时，音乐接口返回 `409 navidrome_not_bound`。曲库、封面、音频、歌词、收藏与播放上报都通过 BFF 访问 Navidrome，见「Navidrome 曲库与播放接口（BFF）」。

## NSH 原生客户端

`app/` + 根目录 `nsh.json` 用 [Native Shell (NSH)](https://nsh.dev/docs/)（Rust 内核的原生 UI 框架，界面用 TSX + 信号式响应编写，不是 React）实现了完整的**音乐播放器**，后端直接复用仓库现有的 `server/` BFF：

- **范围**：只实现音乐播放器（登录、首页、音乐库、我的收藏、搜索、歌单 / 专辑 / 歌手详情、正在播放、播放队列、歌词、账号资料与外观主题）。**账号管理（`/admin/users`）仍然只在 Web 端操作**——原生端的资料页对管理员只显示一行提示。
- **界面**：与设计稿一致的双主题「夜幕 / 晨雾」、字体与波形进度条。宽度 < 1024px 时使用移动端布局并铺满整个窗口，不再两侧留黑边——手机宽度（< 760px）单列全屏；760–1023px 宽屏移动端随窗口平滑放宽留白（20 → 32px）、歌手与歌单列表改为两列，播放队列改为右侧抽屉，正在播放 / 歌词内容列居中收束在 560px 内，登录与资料页居中限宽；桌面端（≥ 1024px，与 Web 版断点一致）自动切换为完整桌面布局——左侧导航与歌单侧栏（默认 252px，右缘可拖动调整 200–400px，可折叠为 72px 图标栏，宽度与折叠状态本地保存）、主内容区、底部三段式播放条（曲目信息 / 波形与播放控制 / 歌词、队列、音量），首页为编辑精选大卡 + 正在流行榜 + 四列专辑网格（专辑封面封顶 280px，窗口更宽时自动增加列数，移动端两列起、桌面端四列起），正在播放 / 歌词为全幅双栏布局，播放队列改为右侧抽屉（底部播放条可见时停在播放条上方，不遮挡也不拦截播放条），登录与启动页为独立全幅页面，支持 Mod+K 聚焦搜索；原生桌面端隐藏系统标题栏，改用悬浮在内容顶部的透明拖拽区与圆形窗口按钮（最小化 / 最大化 / 关闭，全屏时隐藏），侧栏顶部品牌区兼作拖拽区，与主界面融为一体。未移植 Web 端的 PWA 离线下载与启动页动画。
- **会话**：登录时原生端在请求头带 `X-Session-Token: 1`，BFF 在响应体里额外返回 `token`（Web 端不发这个头，仍然只用 HttpOnly Cookie）。之后 `fetch` 请求带 `Authorization: Bearer <token>`；`<Image>` 与 `AudioPlayer` 无法自定义请求头的封面 / 音频地址改为附 `?st=<token>` 查询参数。勾选「记住我」时令牌写入 NSH Storage（`shiyin-token`）跨启动恢复；未勾选只留在内存里。收到 401 会清除本地会话并回到登录页；带令牌启动时若连不上服务器，则回退到上次缓存的用户信息（离线可看缓存与上次队列）。若连接的是未包含上述 BFF 改动的旧版服务端（登录响应不含 `token`），登录页会直接提示「服务端未返回登录令牌，请更新并重启后端服务」。
- **服务器地址**：登录页「服务器地址」可填写 BFF 地址。原生端留空默认为 `http://127.0.0.1:8787`；Web 构建留空为与页面同源，也可显式填写 BFF 地址（此时需要把 Web 页面来源加入 BFF 的 `APP_ORIGINS`，跨域与预检由 `server/internal/auth/cors.go` 放行）。
- **需要 NSH CLI**（0.11 及以上，`nsh` 需在 PATH 中）：

  ```bash
  nsh check                      # 类型检查（自动生成并维护 app/.nsh/）
  nsh test                       # 无头运行单元测试 + 端到端界面流程测试（app/unit.test.ts、app/flows.test.tsx）
  nsh run                        # 桌面窗口运行（Windows / macOS / Linux）
  nsh run --target web           # 浏览器开发服务器：http://127.0.0.1:8790
  nsh build                      # 编译到 .nsh/out
  nsh package --target web       # 打包为静态 Web 站点（生成产物目录 `拾音/`；也可 --target windows / macos / linux / ios / android）
  ```

  打包为 Web 静态站点后若站点使用 Content-Security-Policy，需要允许 `script-src 'self' 'wasm-unsafe-eval'` 与 `img-src 'self' blob: data:`（`nsh package` 会提示）；原生安装包可直接用 `nsh package --target windows` 等生成。

- **测试**：`app/unit.test.ts` 覆盖格式化、歌词索引、播放上报、音质标签、头像预设等纯逻辑；`app/flows.test.tsx` 用 `nsh/test` 在无头引擎里走完整流程（登录 / 401 / 记住我与会话恢复、首页心情与主题切换、音乐库排序 / 专辑 / 歌单 / 歌手筛选、搜索防抖 / 高亮 / 历史、播放控制与 AudioPlayer 指令、队列抽屉、歌词同步与错误重试、资料保存与退出登录、我的收藏页（收藏专辑带入歌曲、去重、取消收藏专辑后移除、单独喜欢保留、空状态与加载失败提示））；`app/desktop.test.tsx` 覆盖桌面端布局（1024px 断点响应与 760–1023px 宽屏移动端的铺满适配、侧栏与底部播放条（时间标签固定槽宽，进度推进不挤压波形进度条）、首页编辑精选 / 正在流行、队列右侧抽屉（底部播放条可见时停在播放条上方、播放条仍可操作）、沉浸歌词与 Mod+K 搜索快捷键）。假后端在 `app/testFixtures.ts`。
- **与已移除的 Web 播放器的差异**：原生框架没有 Service Worker / 离线下载与 `HTMLAudioElement`，因此原生端不含整张歌单下载；Media Session 只接入了播放 / 暂停 / 停止（无进度与上一首 / 下一首）；「定时」「分享」「更多」「新建歌单」与队列抽屉的「自动播放相似歌曲」开关只是界面占位。
- **BFF 为原生端做的增量改动**（均向后兼容 Web 端）：
  - `server/internal/auth/cookies.go`：读取会话令牌依次尝试 `Authorization: Bearer`、`?st=`、`shiyin_session` Cookie；
  - `server/internal/routes/auth.go`：登录请求带 `X-Session-Token: 1` 时响应体返回 `{ user, token }`；
  - `server/internal/auth/cors.go` + `server/internal/app/app.go`：对 `APP_ORIGINS` 白名单来源回显 CORS 头并处理 `OPTIONS` 预检（放行 `Authorization`、`X-Session-Token` 等请求头，暴露 `Content-Range` / `Accept-Ranges` / `Retry-After`）；
  - `server/internal/routes/native_auth_test.go`：覆盖令牌登录、Bearer / `?st=` 鉴权与 CORS 预检。
- **代码结构**：`app/App.tsx`（启动、登录门、`NavStack` 路由与全局轻提示）；`app/theme.ts`（双主题调色板与字体）；`app/api/`（客户端与接口封装）；`app/state/`（会话、曲库、播放器、界面状态）；`app/lib/`（纯逻辑）；`app/components/` 与 `app/screens/`（界面）；`app/assets/`（图标、字体、内置封面与头像插画、应用图标）。`app/.nsh/` 与 `.nsh/` 是 NSH 生成的文件，已在 `.gitignore` 中忽略。

## 登录与账号

- **环境变量**：复制 `.env.example` 为 `.env`，填写：
  - `SESSION_SECRET`：会话令牌签名密钥，至少 32 字符；
  - `NAVIDROME_URL`：你的 Navidrome 地址（`http://` 或 `https://`）；
  - `ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`：初始管理员账号与密码哈希，用 `npm run hash-password -- '你的密码'` 生成哈希。
  - 其他可选项见 `.env.example`：`PORT`、`HOST`（默认 `127.0.0.1`）、`DB_PATH`（默认 `./data/shiyin.sqlite`）、`APP_ORIGINS`、`TRUST_PROXY`、`COOKIE_SECURE`、`LOGIN_FAILURE_DELAY_MS`。
- **启动与初始管理员**：`npm run dev` 同时启动前端（5173）与 BFF（8787）。首次启动（用户表为空）会按环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH` 创建管理员；不开放自助注册。
- **使用流程**：未登录访问任何页面会跳转到 `/#/login`。Web 端只对管理员开放：仅管理员账号可以登录，普通成员账号登录会被拒绝。管理员登录后进入「账号管理控制台」（`/#/admin/users`），可以创建成员账号、修改显示名、启用 / 停用、重置密码，并为成员绑定其 Navidrome 用户名与 API key（绑定前会校验凭据）。所有账号管理功能只在 PC 端（宽度 ≥ 1024px）开放，移动端访问只显示提示。音乐播放由 NSH 原生客户端提供。
- **会话**：登录后由 BFF 设置 `HttpOnly`、`SameSite=Lax` 的会话 Cookie（`shiyin_session`），勾选「记住我」会延长有效期；退出登录后回到登录页。写接口会校验 `Origin`：来源不在 `APP_ORIGINS` 中会被拒绝（无 `Origin` 的非浏览器请求放行）。
- **公网部署**：需通过 HTTPS 反向代理对外提供服务，并设置 `COOKIE_SECURE=1`；仅在反向代理会正确覆盖 `X-Forwarded-For` 时设置 `TRUST_PROXY=1`；`APP_ORIGINS` 必须配置为实际站点来源（逗号分隔，如 `https://music.example.com`）。前端构建产物为相对路径 + hash 路由，BFF 通过 `/api/*` 提供接口。BFF 默认只监听回环地址 `127.0.0.1`，保持在反向代理后面时不要修改 `HOST`；只有在防火墙或容器网络隔离确保外部无法直连 8787 端口时，才显式设置 `HOST=0.0.0.0`。
- **范围说明**：BFF 的音乐接口（曲库、搜索、封面、音频流、歌词、收藏、播放上报）与前端已全部接入真实 Navidrome 曲库，见下文「Navidrome 曲库与播放接口（BFF）」；尚未实现的能力见「尚未实现 / 下一步」。

## Navidrome 曲库与播放接口（BFF）

`server/internal/routes/music.go`（以及 `music_library.go`、`music_detail.go`、`music_discover.go`、`music_media.go`）在 `/api` 下提供曲库浏览与播放相关接口，均由 BFF 按当前登录用户绑定的 Navidrome 用户名与 API key 调用上游：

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
- 封面与音频地址为稳定的同源 URL（`/api/cover/{coverArtId}?size=`、`/api/tracks/{id}/audio`），不含会轮换的 token 或时间戳，鉴权使用同源会话 Cookie，可直接用于 `<audio>` 等媒体元素。
- **尚未实现**：显式转码（音频代理目前始终取原文件）、歌单写操作（新建 / 修改 / 删除）、播放队列跨设备同步（`playqueue`）、相似歌曲。
- **客户端接入**：NSH 原生客户端通过 `app/api/` 调用上述接口；曲库元数据来自当前登录用户绑定的 Navidrome，封面统一走 `/api/cover/{coverArtId}?size=`，音频统一走 `/api/tracks/:id/audio`。

## 已实现的页面（Web 管理后台）

| 路由 | 页面 | 内容 |
| --- | --- | --- |
| `/` | — | 重定向到 `/#/admin/users` |
| `/login` | 管理员登录 | 用户名 + 密码 +「记住我」；仅管理员账号可登录，成员账号登录会被拒绝；已登录访问会进入账号管理控制台 |
| `/admin/overview` | 概览（PC 端） | 账号统计概览、操作说明与「家人账号」/「Navidrome 绑定」快捷入口 |
| `/admin/users` | 家人账号管理（PC 端） | 创建成员、修改显示名、重置密码、启用 / 停用账号 |
| `/admin/navidrome` | Navidrome 绑定（PC 端） | 为成员绑定 / 重新绑定 / 解绑 Navidrome 用户名与 API key |

路由由登录守卫保护：除 `/login` 外都需要管理员登录，未登录或非管理员会话会跳转到登录页。Web 端的音乐播放器页面已移除，播放功能见「NSH 原生客户端」。

## 主题与样式

- **主题**：首屏绘制前由 `index.html` 头部内联脚本确定 —— 已保存的选择优先，否则跟随系统 `prefers-color-scheme`；`?theme=light`、`?theme=dark` 只做预览覆盖，不写入存储。
- **路由**：hash 路由 + 相对资源路径（`base: './'`），构建产物放在任意静态目录 / 子路径下都能用。
- **PC 端布局**（宽度 ≥ 1024px）：登录页为居中卡片式登录；管理后台采用标准后台布局（左侧导航栏 + 顶部栏 + 内容区），菜单分为「概览」「家人账号」「Navidrome 绑定」。宽度小于 1024px 时侧栏收起为图标栏，管理页面只显示「请在电脑端使用」提示。
- **字体**：思源黑体（`@fontsource-variable`，按 unicode-range 分片按需加载）+ 内置的 Manrope（`web/src/assets/fonts`）。

## 目录结构

```
app/                      # NSH 跨平台原生客户端（Native Shell + TSX）；清单为根目录 nsh.json
├── App.tsx               # 启动、登录门、NavStack 路由与全局轻提示
├── theme.ts              # 双主题调色板与字体
├── nav.ts                # 页面路由定义
├── api/                  # 原生端 API 客户端与接口封装
├── state/                # 会话、曲库、播放器、界面状态
├── lib/                  # 纯逻辑（格式化、歌词、播放上报、存储等）
├── components/ screens/  # 组件与页面
├── assets/               # 图标、字体、内置封面与头像插画、应用图标
├── unit.test.ts          # 单元测试（nsh test）
└── flows.test.tsx        # 端到端界面流程测试（nsh test）
web/                      # Web 端账号管理后台（Vue 3 + Vite；Vite 项目根目录）
├── index.html            # 入口：SVG 精灵（品牌标与图标）+ 首屏主题同步脚本
├── vite.config.ts        # root 指向 web/；base './'、Vue、/api 开发与预览代理
├── tsconfig.json         # 应用类型配置
├── env.d.ts              # Vite 类型引用
├── public/
│   └── favicon.svg
└── src/
    ├── main.ts           # 创建应用、引入字体与样式、监听系统主题
    ├── App.vue           # 应用外壳 + 页面切换过渡（淡入淡出）+ 轻提示
    ├── router.ts         # 路由（登录页 / 账号管理控制台）与登录守卫（仅管理员可访问）
    ├── api/              # API 客户端（统一错误处理、401 回登录）与认证 / 用户管理接口封装
    ├── views/            # LoginView；admin/ 下为管理后台布局与各菜单页面（概览 / 家人账号 / Navidrome 绑定）
    ├── components/       # AppIcon
    ├── stores/
    │   ├── auth.ts       # 登录态仓库：会话检查、登录 / 退出、用户资料更新
    │   ├── users.ts      # 成员账号仓库：账号列表加载与更新（各管理页面共用）
    │   └── ui.ts         # 主题切换、轻提示
    ├── lib/              # 本地存储（storage.ts）
    ├── assets/fonts/     # Manrope（woff2）
    ├── styles/
    │   ├── tokens.css    # 深色「夜幕」设计令牌（字体栈、颜色）
    │   ├── base.css      # 重置、应用外壳
    │   ├── light.css     # 浅色「晨雾」令牌覆写
    │   ├── app.css       # 页面过渡、轻提示
    │   ├── admin.css     # 管理后台布局与控件样式（侧栏 / 顶栏 / 面板 / 表单）
    │   └── fonts.css     # 内置拉丁字体 @font-face
    └── composables/      # useDesktop（PC 端断点检测）
server/                   # 后端 BFF（Go module：github.com/hbprotoss/music-player/server）
├── go.mod / go.sum       # Go 1.23 模块依赖（net/http、modernc.org/sqlite、golang.org/x/crypto、golang.org/x/text）
├── cmd/
│   ├── server/main.go    # BFF 入口：读取 .env（已有环境变量优先）、加载配置、打开 SQLite 并监听 8787
│   └── hash-password/    # 生成 ADMIN_PASSWORD_HASH / 成员密码哈希的命令行入口
└── internal/
    ├── app/              # 应用装配：健康检查、中间件与各路由挂载
    ├── config/           # 环境变量解析与校验
    ├── db/               # modernc.org/sqlite 打开与表结构迁移
    ├── auth/             # 密码哈希（argon2id）、会话仓库、Cookie、鉴权中间件、Origin 校验、登录限流、客户端 IP
    ├── users/            # 用户仓库与初始管理员创建
    ├── routes/           # /api/auth、/api/me、/api/admin（用户管理与 Navidrome 绑定）、/api 音乐接口（曲库、搜索、封面、音频、收藏、播放上报）
    ├── navidrome/        # Subsonic 客户端、曲库缓存、DTO 映射、绑定校验与错误映射
    ├── httpx/            # JSON 响应与错误映射适配
    ├── security/         # API key 加密与密码校验
    └── testutil/         # 测试辅助
design/                   # 界面设计稿 v0.2（静态展板，保留作设计参考）
docs/                     # 设计与实现文档（历史计划）
vitest.config.ts          # 前端测试配置：web/src/**/*.test.ts（Go 测试由 go test ./... 运行）
nsh.json                  # NSH 客户端清单（NSH CLI 要求位于仓库根目录，指向 app/）
package.json              # 单一 npm 包：脚本同时驱动 web/、Go 服务端（go -C server ...）与 nsh 命令
.env.example              # 环境变量样例（端口、数据库、会话密钥、Navidrome、初始管理员、Origin 等）
```

## 尚未实现 / 下一步

1. **曲库与播放后续**：歌单新建 / 编辑 / 删除；相似歌曲自动播放（队列抽屉开关目前只有界面状态）；播放队列跨设备同步（`getPlayQueue` / `savePlayQueue`）；显式转码（音频代理目前始终取原文件）；歌词翻译后端补齐。分析见 [`docs/navidrome-integration-analysis.md`](docs/navidrome-integration-analysis.md)。
2. **账号功能补充**：头像上传（当前仅预设头像）；成员自助修改密码的独立入口（目前可由管理员在用户管理页重置密码）。
3. **占位交互**：定时关闭、分享（Web Share / 分享文案）、更多菜单、新建歌单（＋）目前只弹轻提示（原生客户端）。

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
