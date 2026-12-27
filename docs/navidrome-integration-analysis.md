# 拾音 SHIYIN × Navidrome 接口可行性分析报告

- 日期：2026-12-27
- 分析对象：当前前端实现（`src/`、`design/`、`README.md`）中的全部页面与交互
- 依据：Navidrome 官方开发者文档（Subsonic API 1.16.1 + OpenSubsonic 扩展，2026-12 查阅）、OpenSubsonic API 参考
- 架构前提：前端 PWA → 自建后端（BFF）→ Navidrome。文中「Navidrome 接口」指 Navidrome 对外提供的 `/rest/*` Subsonic 接口；「后端新增」指 Navidrome 没有、必须在自建后端补的能力。面向公网访问与家庭共用，BFF 负责应用账号、会话与账号资料，并按登录用户绑定各自的 Navidrome 账号

## 1. 结论摘要

分级说明：

| 分级 | 含义 |
| --- | --- |
| **A 可直接实现** | Navidrome 有现成接口，BFF 透传 + 字段映射即可 |
| **B 需后端适配 / 聚合** | Navidrome 有原料数据但没有直接接口，或需要规则、排序、缓存、组合 |
| **C 需后端新增能力** | Navidrome 完全没有，需要后端自建（应用账号、会话、账号资料等） |
| **D 纯客户端** | 不需要后端（本地存储、计时器、Media Session、离线缓存等） |

要点：

1. **核心听歌链路可以完整实现**：曲库浏览（专辑、歌手、歌单、歌曲）、封面、搜索（歌曲 / 专辑 / 歌手）、流媒体播放与拖动、同步歌词、喜欢 / 收藏、播放上报、歌单增删改、相似歌曲、分享链接、跨设备播放队列。
2. **公网 + 家庭共用需要自建账号体系**：BFF 负责登录、会话、管理员创建 / 停用成员账号与账号资料（显示名、头像）；不开放注册，初始管理员由环境变量初始化。管理员本身也是普通用户，拥有完整的音乐功能与自己的 Navidrome 绑定，只是额外具备账号管理权限。每位成员（含管理员）在 Navidrome 后台手工建号并在 BFF 绑定自己的 API key，喜欢、歌单、播放记录、播放队列按用户天然隔离，BFF 不使用管理员凭据代办。
3. **内容运营类需求不做**：热搜榜 / 热度值、猜你想听推荐引擎、自定义标签、「N 人收藏」、后端歌词翻译、自建分享落地页均取消或降级；心情筛选改用 Navidrome 智能歌单（`.nsp`）或曲风筛选，继续聆听用本地存储 + `savePlayQueue`，首页与搜索入口用 `getAlbumList2`、`getGenres`、`getSimilarSongs2` 等现成接口。账号资料仍保留，由 BFF 用户表提供。
4. **两个当前占位功能不用等后端**：定时关闭（客户端计时器即可）、分享文案（`navigator.share` / 剪贴板）。「自动播放相似歌曲」可接到 Navidrome 的 `getSimilarSongs2`。
5. **建议前端不直连 Navidrome，统一走后端 BFF**：隐藏 API key、统一 DTO、补齐排序与聚合；同源音频流地址让现有 Service Worker 的离线缓存与 Range 切片逻辑不用改。公网部署需反向代理提供 HTTPS。
6. **需要重点注意的 Navidrome 边界**：搜索是前缀匹配且单字符 / 数字查询返回空；列表接口单页上限 500；每个用户在服务端只有一条共享播放队列（多人各自独立）；歌词与翻译依赖歌词文件和 Navidrome 版本；相似歌曲依赖外部服务或插件；分享需要服务端开启 `EnableSharing`；用户管理接口不支持（成员需在 Navidrome 后台建号）。

### 模块全景

| 页面 / 模块 | A 可直接实现 | B 需 BFF 适配 / 聚合 | C 需后端新增 |
| --- | --- | --- | --- |
| 首页 | 精选专辑、封面 | 心情筛选（智能歌单 / 曲风）；继续聆听（本地 + `savePlayQueue`） | 账号资料（显示名 / 头像） |
| 音乐库 | 专辑、歌手、歌单、新建歌单、排序（已加载数据前端排序） | 统计计数、全量歌曲排序、歌手歌曲数、按歌手筛歌 | — |
| 搜索 | 搜索歌曲 / 专辑 / 歌手、高亮 | 搜索歌单、「包含」式匹配 | — |
| 歌单 / 专辑详情 | 详情、播放、下载、收藏、分享链接、编辑 / 删除 | 歌单封面兜底 | — |
| 正在播放 | 元数据、流、喜欢、歌词、相似歌曲、格式角标 | — | — |
| 播放队列 | 本地队列与编辑 | 跨设备队列同步（`savePlayQueue` / `getPlayQueue`） | — |
| 歌词页 | 同步歌词、点击跳句 | 翻译（歌词源带翻译时） | — |
| PWA / 离线 | 应用外壳离线（已有） | API 元数据缓存、离线操作补报 | — |
| 登录 / 用户 | — | — | 账号会话、管理员用户管理、账号资料 |

## 2. 功能盘点与分级明细

### 2.1 全局与播放内核

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 音频流播放、拖动、上一首 / 下一首 | A | `stream`（`maxBitRate`、`format`、`timeOffset`）或 `download`（原文件）；Navidrome 对 Subsonic 接口允许任意来源跨域 | 建议经 BFF 同源代理。在线可按码率转码，离线下载取原文件 |
| 封面、锁屏封面 | A | `getCoverArt?id=<coverArt>&size=<px>&square=true` | 并发请求有 429 限流，BFF / 前端做缓存与懒加载 |
| 播放进度、续播、随机、循环、队列编辑 | D | — | 本地持久化已有；跨设备续播见播放队列同步 |
| 喜欢（歌曲） | A | `star` / `unstar`（`id`）、`getStarred2` | 替换本地 `shiyin-liked`，服务端 `song.starred` 为准 |
| 收藏（专辑 / 歌单） | A（需验证） | `star` / `unstar`（`albumId` / `playlistId`） | 官方文档写明 `star` 支持歌曲、专辑、歌手、歌单；旧版本对歌单可能不支持，接入前用目标版本实测，失败则退回本地 |
| 播放上报（播放次数、最近播放、常听） | A | `scrobble`（`submission`、`time`、`position`）或 OpenSubsonic `reportPlayback` | `stream` / `download` 不计播放次数，必须显式上报；两者只用一种，混用需 `ignoreScrobble=true` 防双计 |
| 登录、多用户 | C | Navidrome 没有注册接口；用户管理类接口（创建 / 修改 / 删除用户）返回 501 | BFF 自建用户表与服务端会话，不开放注册；初始管理员由环境变量创建，管理员在后台创建 / 停用家人账号。管理员账号同时拥有普通用户的全部音乐功能，也需绑定自己的 Navidrome 账号；`admin` 只多出账号管理权限。每位成员（含管理员）需在 Navidrome 后台手工建号，由管理员在 BFF 绑定其 API key（`nds_` 前缀、不过期，保存前用 `ping` 校验）；BFF 始终按当前登录用户调用，不共用管理员凭据。公网部署需 HTTPS，登录接口限流 |
| 账号资料（显示名、头像） | C | — | BFF 用户表保存显示名与头像（上传或预设），`/api/me` 返回；与 Navidrome 用户资料无关 |
| Media Session（锁屏 / 通知栏 / 耳机线控） | D | — | 已有；元数据与封面 URL 换成接口地址 |
| 定时关闭 | D | — | 当前是占位 toast，纯客户端计时器即可实现，不需要后端 |

### 2.2 首页

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 问候语、日期、时段问候 | D | — | 已有 |
| 用户名、头像 | C | — | 由 BFF 用户资料表提供显示名与头像（见 2.1）；顶部问候语使用显示名，头像用 BFF 头像地址或占位图 |
| 心情筛选（为你推荐 / 通勤 / 专注 / 深夜 / 雨天） | B | Navidrome 智能歌单（`.nsp` 文件，按 genre / 年份 / 时长 / 评分 / 播放次数等规则，经 `getPlaylists` 返回，只读）；`getGenres`、`getSongsByGenre`、`getAlbumList2` | 个人 / 家庭场景不做后端推荐与场景标签：直接在音乐目录维护智能歌单，或前端按曲风筛选；不够时降级为最近添加 / 常听 / 收藏 / 随机 |
| 继续聆听（歌单 + 曲目 + 已听百分比） | B | 本地存储保存本机进度；跨设备用 `savePlayQueue` / `getPlayQueue`（保存当前曲目与毫秒位置）；`getAlbumList2?type=recent` 只到「最近播放的专辑」 | 不建播放历史表；跨设备续播依赖 Navidrome 每用户一条的播放队列，同一账号多设备后写覆盖（单用户场景可接受） |
| 为你精选（专辑网格） | A | `getAlbumList2`（`newest` / `recent` / `frequent` / `starred` / `random` 等） | 响应头 `X-Total-Count` 给总数；单次 `size` ≤ 500，需翻页 |
| 「全部 N」 | A | `X-Total-Count` | — |
| 封面图 | A | `getCoverArt` | — |

### 2.3 音乐库

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 统计（N 首歌曲 · N 张专辑 · N 个歌单） | B | 专辑总数用 `getAlbumList2` 的 `X-Total-Count`；歌单数用 `getPlaylists`；歌曲总数没有直接字段 | BFF 聚合：用 `search3` 空查询分页拉全库时计数并缓存 |
| 歌曲列表 + 排序（最近添加 / 歌名 / 时长） | B | Subsonic 没有「全量歌曲排序」接口；`search3` 空 `query` 可返回整个曲库，但无排序参数（`songOffset` / `songCount` 分页） | BFF 全量拉取后排序分页（个人曲库规模可行，需缓存）。也可评估 Navidrome 原生 `/api/song` 的 `_sort` / `_order` / `_start` / `_end`，但原生 API 非稳定接口，需锁版本并做兼容测试 |
| 专辑视图 | A | `getAlbumList2?type=alphabeticalByName` / `newest` / `byYear` + `offset` / `size` | 单页 500 上限 |
| 歌手视图（名、专辑数、歌曲数、头像） | A / B | `getArtists`（含 `albumCount`）；歌曲数无直接字段，需 `getArtist` → 各专辑 `getAlbum` 聚合；头像用 `getCoverArt?id=ar-<artistId>`（Navidrome 约定）或 `getArtistInfo2` 的 `artistImageUrl` | 头像来自外部信息服务，可能为空，需占位图 |
| 点歌手筛选其歌曲 | B | `getArtist` → 各专辑 `getAlbum` 合并；或 `search3` 按歌手名（受前缀匹配限制） | 推荐 BFF 聚合后缓存 |
| 歌单视图 | A | `getPlaylists` | 字段：`name`、`comment`、`owner`、`public`、`songCount`、`duration`、`changed`、`coverArt` |
| 新建歌单（＋） | A | `createPlaylist`（`name`、`songId`，单次上限 5 万首） | 需补前端弹层；智能歌单只读 |
| 排序按钮 | D / B | — | 已加载数据前端排序即可；改为服务端分页时走后端排序参数 |

### 2.4 搜索

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 搜索歌曲 / 专辑 / 歌手并高亮 | A | `search3`（`query`、`artistCount`、`albumCount`、`songCount` 及各自 `offset`） | 前缀匹配、不支持 Lucene、单字母或数字查询返回空、中文可任意位置匹配。若要和当前「包含即命中」的体验一致（如 `sea` 命中 `night sea`），由 BFF 缓存全库名称自建包含匹配 |
| 搜索歌单 | B | Subsonic 搜索结果不含歌单 | BFF 用 `getPlaylists` 拉取后按名称过滤 |
| 按标签搜索（当前 mock 的 `tags`） | 不做 | Navidrome 只有 `genre`，没有自定义标签 | 不建标签体系；直接改用 `genre` / `getGenres` / `getSongsByGenre` 按曲风筛选 |
| 实时输入即搜 | D + A | — | 前端防抖 + 取消上一条请求 |
| 历史搜索、清空 | D | — | 本地已有；个人场景不做跨设备同步 |
| 搜索快捷入口（原热搜榜：排名、热度值、标签、更新时间） | A | `getAlbumList2`（`newest` / `frequent` / `recent` / `starred`）、`getStarred2`、`getGenres` | 不做榜单与热度值；改为「最近添加 / 常听 / 最近播放 / 收藏 / 曲风」入口 |
| 猜你想听 | A（本地规则） | `getAlbumList2?type=random` / `starred`、`getSimilarSongs2`、`getAlbumList2?type=recent` | 不做推荐引擎；用随机 / 收藏专辑，或按最近播放取相似歌曲 |
| 无结果引导、空态 | D | — | — |

### 2.5 歌单 / 专辑详情

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 歌单详情、曲目列表 | A | `getPlaylist`（`name`、`comment`、`owner`、`public`、`songCount`、`duration`、`changed`、`coverArt`、`entry[]`） | — |
| 专辑详情、曲目列表 | A | `getAlbum`（`albumID3` 字段：`name`、`artist`、`artistId`、`year`、`genre`、`coverArt`、`songCount`、`duration`、`playCount`、`starred`、`created` + `song[]`） | 「N 年发行」取 `year` |
| 运营文案（`eyebrow`、`curator`）、收藏数 | A / B | `curator` 用 `owner`；`eyebrow` 用 `comment` 或前端按类型生成；专辑 / 歌曲的 `playCount`；没有收藏人数 | 取消「N 人收藏」，只显示本人是否收藏 |
| 歌单封面 | A / B | `coverArt` 字段 | 若歌单没有设置封面，Navidrome 通常回退到首曲封面；若个别版本不返回，由 BFF 用首曲封面兜底 |
| 播放全部 / 随机播放 / 点歌 | A + D | `stream` | — |
| 下载（整张离线缓存） | D（依赖 A） | 客户端 Cache API + 同源音频地址 | 建议下载原文件（`download`）而不是转码流，保证离线可拖动；注意 iOS 存储配额与持久化 |
| 收藏 | A（需验证歌单） | `star` / `unstar` | 同 2.1 |
| 分享（文案复制） | D | — | 前端 `navigator.share` / 剪贴板即可 |
| 分享（链接） | A（可选） | `createShare`（需服务端 `EnableSharing=true`，否则 501）、`getShares`、`updateShare`、`deleteShare` | 生成的链接打开的是 Navidrome 自带分享页；个人 / 家庭场景以「复制文案 / Web Share」为主，不做自建分享落地页 |
| 更多（编辑、删除、加到其他歌单） | A | `updatePlaylist`、`deletePlaylist`、`createPlaylist` | 只有 owner / 管理员可改；智能歌单只读，前端需禁用编辑入口 |
| 曲目行「更多」菜单 | A | `star`、`updatePlaylist`、`createShare`、`getAlbum` / `getArtist` | 「加入播放队列」「打开正在播放」是客户端行为 |

### 2.6 正在播放 / 播放队列 / 歌词

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 封面、黑胶、环境光 | D + A | `getCoverArt` | 环境光取封面本身；当前按 8 张矢量封面取色，接入后需从图片取色或使用后端提供的色调 |
| 曲目信息、专辑 / 歌手链接 | A | `getSong` / `getAlbum` / `getArtist` | 需要补歌手详情页路由（当前点歌手只在音乐库内筛选） |
| 音源角标（「无损 · FLAC」/「示例音源 · MP3」） | A | `song.suffix`、`bitRate`、`contentType`、`size`；转码时由 BFF 返回实际输出格式 | 按实际显示，如「FLAC · 无损」「MP3 · 320k」；转码时如实写转码后格式 |
| 喜欢 | A | `star` / `unstar` | — |
| 波形进度条、拖动、时间显示 | D | — | 现在是装饰性波形 + 真实进度；若要显示真实音频波形，需要后端用 ffmpeg 预生成 peaks（C 级，非必需） |
| 播放控制、随机、循环 | D | — | — |
| 歌词入口 | A | `getLyricsBySongId`（优先） | 见 2.7 |
| 定时关闭 | D | — | 可直接实现 |
| 分享 | D / A | 同 2.5 | — |
| 队列（本机） | D | — | — |
| 队列跨设备同步 | B | `getPlayQueue` / `savePlayQueue`（或 `indexBasedQueue` 扩展的 `getPlayQueueByIndex` / `savePlayQueueByIndex`，支持队列中重复曲目） | 建议启用：每个用户在服务端只有一条队列，多设备后写覆盖（个人场景可接受；不同家庭成员各自独立）。队列随机 / 循环模式仍是本地状态 |
| 自动播放相似歌曲 | A / B | `getSimilarSongs2`（`id` 支持歌曲 / 专辑 / 歌手 / 歌单，`count` 上限 500） | 结果质量取决于 Navidrome 配置的外部相似源（Last.fm 等）或插件（`sonicSimilarity` 扩展需装 AudioMuse-AI 一类插件）；结果不足时 Navidrome 会用库内歌曲补足。客户端在队列末尾调用，去重后追加队列 |
| 更多（歌曲信息、加歌单、分享、收藏） | A | 同 2.5 | 歌曲信息里可展示格式 / 码率 / 文件大小 / 播放次数 |

### 2.7 歌词页

| 功能点 | 分级 | Navidrome 接口 / 字段 | 说明与建议 |
| --- | --- | --- | --- |
| 同步歌词滚动、高亮、点击跳句 | A | `getLyricsBySongId`（OpenSubsonic `songLyrics` 扩展，返回 `synced` 与每行 `start`；不返回 `line.end`） | 歌词来源：内嵌标签、同名 `.lrc` / `.ttml` 文件、插件。前端改为按 `start` 定位，行末用下一行 `start` 或歌曲时长推导；当前「按进度均分」逻辑需替换 |
| 无歌词兜底 | A | `getLyricsBySongId` 无结果时可回退 `getLyrics`（按标题匹配，标题需与标签一致，不含 Navidrome 追加的副标题） | 再没有就显示空态 |
| 歌词翻译（「译」chip） | B | `songLyrics` v2 在 `enhanced=true` 时可带翻译（取决于歌词源本身是否提供） | 源带翻译就显示；没有翻译时隐藏「译」chip，不做后端翻译 |
| 分享 | D / A | 同 2.5 | — |
| 底部播放控制 | D | — | — |

### 2.8 PWA / 离线 / 桌面端

| 功能点 | 分级 | 说明与建议 |
| --- | --- | --- |
| 应用外壳离线（manifest、图标、Service Worker 预缓存） | D | 已有；接入真实音源后，预缓存里不再放占位 MP3 与 8 张占位封面 PNG，体积会明显下降 |
| 已下载歌曲离线播放、Range 切片 | D（依赖 A） | 现有 `shiyin-media-v1` + `workbox-range-requests` 逻辑可原样复用，只要音频 URL 改为同源 BFF 地址且保持稳定 |
| 离线浏览曲库元数据 | D / B | 前端的 Service Worker / IndexedDB 工作，不需要后端新增；建议对 `/api/` 的 JSON 用 NetworkFirst 或 StaleWhileRevalidate |
| 离线时的播放上报、喜欢操作 | B | 客户端持久化待补队列，联网后补报；`scrobble` 支持带原始 `time`，后端做幂等 |
| 桌面端 1440 × 900 布局（设计稿已有） | D | 纯前端工作 |
| 应用内安装引导 / 更新提示 | D | 纯前端工作 |

## 3. 前端数据模型 ↔ Navidrome 字段映射

当前视图层依赖 `src/data/catalog.ts` 的 `Track` / `Album` / `Playlist` / `Artist`。建议保持这四个视图 DTO 不变，由 BFF（或前端 adapter）从 Subsonic 响应映射，页面组件基本不用改。

### 3.1 映射表

| 视图 DTO 字段 | Navidrome 来源 | 备注 |
| --- | --- | --- |
| `Track.id` | `song.id`（或 `child.id`） | BFF 可加命名空间前缀，避免与其他实体 ID 冲突 |
| `Track.title` | `song.title` | Navidrome 可能在标题后追加副标题，展示以实际为准 |
| `Track.artist` / `artistId` | `song.artist` / `song.artistId` | `artistId` 用于跳歌手页 |
| `Track.album` / `albumId` | `song.album` / `song.albumId` | — |
| `Track.duration` | `song.duration`（秒） | — |
| `Track.art`（现为 8 种矢量预设） | `song.coverArt` | 改由 `/api/cover/{coverArt}?size=` 提供；无封面时用本地占位图 |
| `Track.tags`（mock） | `song.genre`（单值 / 多值） | 标签体系需后端（C） |
| `Track.lyrics` | `/api/tracks/{id}/lyrics` → `getLyricsBySongId` | 改为带时间轴的结构 `{synced, lines:[{start, text, translation?}]}` |
| 喜欢状态 | `song.starred` | 初始状态取服务端 |
| 扩展字段 | `song.suffix`、`bitRate`、`size`、`contentType`、`track`、`discNumber`、`year`、`playCount`、`created` | 用于格式角标、歌曲信息、按最近添加排序 |
| `Album.id` / `title` | `album.id` / `album.name` | — |
| `Album.artist` / `year` | `album.artist` / `album.year` | — |
| `Album.art` | `album.coverArt` | — |
| `Album.trackIds` | `getAlbum.songs[].id` | 按 `discNumber`、`track` 排序 |
| `Playlist.id` / `title` | `playlist.id` / `playlist.name` | — |
| `Playlist.curator` | `playlist.owner` | — |
| `Playlist.eyebrow` | `playlist.comment` 或前端按类型生成 | 取消「N 人收藏」`saves` |
| `Playlist.art` | `playlist.coverArt` | 缺失时用首曲封面兜底 |
| `Playlist.trackIds` | `getPlaylist.entries[].id` | — |
| `Artist.name` / `art` | `artist.name` / `getCoverArt?id=ar-<id>` 或 `artistImageUrl` | — |
| `Artist.albumCount` / `trackCount` | `artist.albumCount` / BFF 聚合 | 歌曲数需要聚合 |
| 当前用户显示名 / 头像 | BFF 用户表（`/api/me`） | 与 Navidrome 用户资料无关 |

### 3.2 前端需要同步调整的现状

1. `src/stores/player.ts`：`liked`、`likedCollections` 从 localStorage 迁到服务端 starred（保留本地缓存与乐观更新，失败回滚）。
2. `src/data/media.ts`：`audioUrl()` 改为后端音频地址（如 `/api/tracks/{id}/audio`）；`artworkUrl()` 改为 `/api/cover/{coverArt}?size=512`。
3. `src/sw.ts`：预缓存 glob 去掉 `assets/audio`、`assets/artwork` 的占位文件；新增 `/api/` JSON 的运行时缓存；`shiyin-media-v1` 规则保持，匹配 `/api/tracks/*/audio`。
4. `src/views/LyricsView.vue`：用歌词行的 `start` 定位当前句，替换当前按进度均分的 `activeIndex`。
5. `src/data/catalog.ts`：退出运行时数据源，保留类型定义作为视图 DTO。
6. `HomeView.vue`：`moods` 改为智能歌单 / 曲风，`moodAlbums`、`forYou` 改为 `getAlbumList2` 接口数据（最近添加 / 常听 / 收藏 / 随机），`continueItems` 用本地进度 + `getPlayQueue`；问候语与头像改用 `/api/me`。
7. `SearchView.vue`：`hotSearches` 改为「最近添加 / 常听 / 最近播放 / 收藏 / 曲风」快捷入口，`guessAlbums` 改为随机 / 收藏专辑或 `getSimilarSongs2`；搜索改为请求后端（防抖）。
8. 新增 `src/api/` 客户端与登录态处理；`CollectionView.vue` 的收藏、`NowPlayingView.vue` 的喜欢改为调接口。
9. 新增登录页、个人资料页（显示名 / 头像）与管理员用户管理页（创建 / 停用账号、重置密码、绑定 Navidrome 凭据）；启动时先查 `/api/auth/session`，所有 API 统一处理 401。
10. 详情页去掉「N 人收藏」与运营文案的假数据；歌词页在无翻译时隐藏「译」chip。

## 4. 建议的后端（BFF）接口清单

下表中「上游」为 Navidrome 接口，「自建」为 Navidrome 没有、需要后端自己的数据或逻辑。路径为建议值，可按团队规范调整。所有业务接口都以当前登录用户绑定的 Navidrome 凭据调用上游；`admin` 角色同样可调用全部普通用户业务接口，按自己的绑定凭据访问音乐数据，管理接口只是额外权限。

| 方法 | 路径 | 前端用途 | 上游 / 实现 | 分级 |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/login` | 登录，换取会话 Cookie | 自建：校验应用账号密码；初始管理员来自环境变量；按 IP / 用户名限流 | C |
| POST | `/api/auth/logout` | 退出 | 自建：删除服务端会话 | C |
| GET | `/api/auth/session` | 启动时判断登录态 | 自建 | C |
| GET | `/api/me` | 用户名、显示名、头像 | 自建用户表 | C |
| PUT | `/api/me` | 修改显示名、头像 | 自建用户表；头像存 BFF | C |
| GET | `/api/admin/users` | 成员账号列表 | 自建 | C |
| POST | `/api/admin/users` | 创建成员账号 | 自建；不开放注册 | C |
| PATCH | `/api/admin/users/{id}` | 启用 / 停用、重置密码、修改资料 | 自建；停用或改密时吊销该用户会话 | C |
| PUT | `/api/admin/users/{id}/navidrome` | 绑定 Navidrome 用户名与 API key | 保存前用 `ping` 校验；key 加密存储 | C |
| GET | `/api/home` | 首页聚合（心情区块、继续聆听、精选） | 自建规则 + `getPlaylists`（智能歌单）/ `getGenres` / `getAlbumList2` | B |
| GET | `/api/library/stats` | 歌曲 / 专辑 / 歌单计数 | `X-Total-Count`、`getPlaylists`、全库歌曲缓存 | B |
| GET | `/api/songs?sort=&order=&offset=&limit=&artistId=` | 全部歌曲、排序、按歌手筛歌 | `search3` 空查询全量缓存排序；或 `getArtist` → `getAlbum` 合并 | B |
| GET | `/api/albums?sort=&offset=&limit=` | 专辑列表 | `getAlbumList2` | A |
| GET | `/api/albums/{id}` | 专辑详情与曲目 | `getAlbum` | A |
| GET | `/api/artists` | 歌手列表与计数 | `getArtists` + 计数聚合 | A / B |
| GET | `/api/artists/{id}` | 歌手详情、专辑、歌曲、头像 | `getArtist` + `getAlbum` + `getCoverArt` / `artistImageUrl` | A / B |
| GET | `/api/playlists` | 歌单列表 | `getPlaylists` | A |
| GET | `/api/playlists/{id}` | 歌单详情与曲目 | `getPlaylist` | A |
| POST | `/api/playlists` | 新建歌单 | `createPlaylist` | A |
| PATCH | `/api/playlists/{id}` | 改名、简介、曲目增删与排序 | `updatePlaylist`（删除按 index、添加追加；重排可用先删后加或原生接口） | A / B |
| DELETE | `/api/playlists/{id}` | 删除歌单 | `deletePlaylist` | A |
| GET | `/api/search?q=&type=` | 搜索歌曲 / 专辑 / 歌手 / 歌单 | `search3` + `getPlaylists` 过滤；要「包含」匹配则自建全库索引 | A / B |
| GET | `/api/discover`（或 `/api/search/shortcuts`） | 搜索快捷入口（最近添加 / 常听 / 最近播放 / 收藏 / 曲风） | `getAlbumList2` / `getStarred2` / `getGenres` | A |
| GET | `/api/tracks/{id}` | 曲目详情 | `getSong` | A |
| GET | `/api/tracks/{id}/audio?quality=` | 音频流（支持 Range） | `download`（原文件）或 `stream`（转码）透传 | A |
| GET | `/api/tracks/{id}/lyrics` | 歌词（同步行 + 翻译） | `getLyricsBySongId`（回退 `getLyrics`）；翻译仅取歌词源自带 | A / B |
| GET | `/api/tracks/{id}/similar` | 相似歌曲 | `getSimilarSongs2` | A / B |
| GET | `/api/cover/{coverArtId}?size=` | 封面 | `getCoverArt` 透传与缓存 | A |
| PUT | `/api/star` | 喜欢 / 收藏 / 取消 | `star` / `unstar` | A |
| GET | `/api/starred` | 收藏列表 | `getStarred2` | A |
| POST | `/api/scrobble` | 播放上报（支持批量补报） | `scrobble` 或 `reportPlayback` | A |
| GET / PUT | `/api/playqueue` | 跨设备队列 / 续播（当前曲目与位置） | `getPlayQueue` / `savePlayQueue` | B |
| POST / GET / DELETE | `/api/shares` | 创建、列出、删除分享链接（可选） | `createShare` / `getShares` / `deleteShare`；链接打开 Navidrome 分享页 | A / B |
| GET | `/api/moods`、`/api/moods/{id}` | 心情筛选 | Navidrome 智能歌单（`getPlaylists`）或 `getGenres` + `getSongsByGenre` | B |

通用要求：

- 除 `/api/auth/login` 与健康检查外，所有接口都需要登录；管理接口仅管理员可访问。管理员身份不绕过数据隔离：BFF 按当前登录用户绑定的 Navidrome 凭据调用上游，管理员也使用自己的凭据访问音乐数据，管理员角色不能用来查看或操作其他成员的喜欢 / 歌单 / 播放记录。
- 会话 Cookie 使用 `httpOnly`、`Secure`、`SameSite=Lax`；登录接口按 IP 与用户名限流；写操作校验 `Origin`；公网部署由反向代理提供 HTTPS 并传递真实客户端 IP。
- 账号资料（显示名、头像）由 BFF 自建用户表提供；不做热搜 / 推荐引擎 / 自定义标签 / 收藏人数 / 自建分享落地页 / 后端歌词翻译。
- 所有接口由 BFF 做 DTO 归一化，前端不接触 Subsonic 原始结构。
- 写操作（star、scrobble、updatePlaylist）做幂等与失败重试；离线补报要能批量提交。
- 缓存策略：曲库元数据可短时缓存（如 30–60 秒 / 按用户），封面可长缓存；用户私有状态（starred、播放队列、账号资料）按用户隔离，不跨用户缓存。
- 错误映射：把 Subsonic 错误码（40 用户名或密码错误、42 多种鉴权方式混用、43 API key 与其他凭据混用、50 用户无权限、70 数据不存在等）映射成统一的 401 / 403 / 404 / 5xx，前端按语义处理；未登录统一返回 401。

## 5. 关键设计

### 5.1 音频流与离线下载

- **同源代理**：前端 `audio` 与 Service Worker 只访问 BFF 的 `/api/tracks/{id}/audio`。BFF 再请求 Navidrome（`download` 取原文件，或 `stream` 带 `maxBitRate` / `format` 转码），把 `Range` 请求头透传给上游，并原样返回 `206`、`Content-Range`、`Content-Length`、`Content-Type`、`Accept-Ranges`、`X-Content-Duration`。要流式转发，不要把整个文件读进内存。
- **稳定 URL 是离线缓存的前提**：现有 `shiyin-media-v1` 以完整 URL 为缓存键。音频地址不要带会轮换的 token 或时间戳；鉴权用同源 Cookie。质量参数（如果有）要固定成有限枚举（如 `quality=original|high`），否则同一首歌会出现多个缓存副本。
- **下载用原文件，在线可转码**：转码流拖动依赖 `timeOffset`（OpenSubsonic `transcodeOffset`）或 `getTranscodeDecision` / `getTranscodeStream`，实现复杂且会重编码，不适合做离线文件。离线下载始终取 `download`；在线播放再按网络选择是否转码。
- **现有 SW 逻辑可复用**：`shiyin-media-v1` 先无 Range 拉整首、再 `createPartialResponse` 切片的做法，对 BFF 的同源地址同样成立。
- **离线元数据**：如果要在离线时还能浏览曲库，前端需缓存 `/api/` JSON（NetworkFirst / StaleWhileRevalidate）或用 IndexedDB 存一份 DTO 快照；不需要后端新增接口。
- **存储**：建议调用 `navigator.storage.persist()`，并展示已用容量；iOS Safari 的缓存配额与清理策略要单独验证。

### 5.2 播放上报与统计

- `stream` / `download` 不计播放次数，必须调用 `scrobble`（或 `reportPlayback`）。
- 一次播放：开始播放时 `submission=false`（用于「正在播放」）；播放结束、切歌或暂停且达到阈值时提交 `submission=true`，并用**实际播放时间**作为 `time`；离线时先存本地，联网后补报。
- 若采用 OpenSubsonic `reportPlayback`：停止时 `positionMs` 达到时长 50% 或 4 分钟（取较小者）才计一次播放；与 `scrobble` 混用要带 `ignoreScrobble=true`。
- 统计到位后，`getAlbumList2?type=frequent|recent`、专辑 / 歌曲的 `playCount`、`getTopSongs`（`topSongsByArtistId` 扩展）才会是真实数据。
- 如果 Navidrome 服务端已配置 Last.fm scrobbling，只需上报给 Navidrome，不要在后端再调 Last.fm，避免重复。

### 5.3 搜索

- `search3` 是前缀匹配、无 Lucene、单字符（字母 / 数字）查询返回空；中文可任意位置匹配。
- 个人曲库规模（数千到数万首）下，推荐 BFF 定时全量拉取（`search3` 空查询分页）并缓存名称索引，按与当前前端一致的 `includes` 规则匹配，行为最接近现有体验；数据量大时再换全文索引。
- 歌单搜索由 BFF 过滤 `getPlaylists` 补齐。
- 当前 `tags` 是 mock，不要直接当成接口契约；用 `genre` 或后端标签表。

### 5.4 歌词

- 首选 `getLyricsBySongId`：返回 `synced` 标志和每行 `start`（不返回 `end`），行末用下一行 `start` 或总时长推导。
- 歌词来源取决于 Navidrome 的扫描：内嵌标签、同名 `.lrc` / `.ttml`、插件；服务端未开启或文件没有歌词时返回空，前端要有稳定空态。
- 翻译依赖 `songLyrics` v2 的 `enhanced=true` 和歌词源本身；常规 LRC 没有翻译时隐藏「译」chip，不做后端翻译。
- `getLyrics` 的 `title` 必须与文件标签标题一致（不含 Navidrome 追加的副标题），只作兜底。

### 5.5 相似歌曲与「自动播放相似」

- `getSimilarSongs2` 接受歌曲 / 专辑 / 歌手 / 歌单 ID，`count` 上限 500；外部来源结果不足时 Navidrome 会用库内歌曲补足。
- 质量取决于部署：是否配置 Last.fm 等外部相似源；`sonicSimilarity` 扩展（`getSonicSimilarTracks` / `findSonicPath`）需要安装对应插件，默认没有。
- 客户端在队列接近结束（或结束时）调用，过滤已在队列 / 最近播放过的曲目，追加到队列末尾；返回不足时停止追加，避免死循环。

### 5.6 账号与权限（公网 + 家庭共用）

- **应用账号**：BFF 自建用户表（用户名、显示名、头像、密码哈希 argon2id、角色 `admin` / `member`、状态启用 / 停用），不开放注册。首次启动且用户表为空时，用环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH`（或初始密码，首次登录强制修改）创建初始管理员；`SESSION_SECRET` 同样来自环境变量。管理员在后台页创建、停用家人账号与重置密码。**管理员账号同时是普通用户**，拥有首页、音乐库、搜索、歌单、播放、喜欢、歌词等全部音乐功能；`admin` 角色只额外增加用户管理入口与 `/api/admin/*` 权限。
- **Navidrome 绑定**：Navidrome 不提供注册与用户管理接口（相关接口返回 501），每位成员（包括管理员）都需先在 Navidrome 后台手工建号。管理员在 BFF 管理页填写该成员的 Navidrome 用户名与 API key（`nds_` 前缀、不过期），BFF 用 `ping` 验证后加密入库；管理员自己的绑定也走同一流程；BFF 不代建 Navidrome 用户。
- **按用户隔离**：所有 Subsonic 调用都使用当前登录用户自己的绑定凭据，不使用管理员凭据代办。每位成员（含管理员）在 Navidrome 侧的 star、歌单、播放次数、播放队列天然独立，BFF 不需要自建业务数据表；管理员角色不能访问其他成员的私有音乐数据。
- **会话**：`POST /api/auth/login` 成功后由服务端保存会话并下发 `httpOnly`、`Secure`、`SameSite=Lax`、`Path=/` 的 Cookie（可选 30 天「记住我」）。登出删除服务端会话；修改密码、停用账号时吊销该用户全部会话。密码错误统一返回「用户名或密码错误」，不泄露用户名是否存在。
- **防护**：登录接口按 IP + 用户名限流并加失败延迟；写操作校验 `Origin`，配合 `SameSite=Lax` 防 CSRF。公网部署必须由反向代理提供 HTTPS，并正确传递真实客户端 IP 供限流使用。
- **接口保护**：除登录与健康检查外，所有 `/api/*` 都需要登录；管理接口仅管理员可用。音频、封面、歌词同样受保护；同源的 `<audio>` 与 Service Worker 请求会自动携带 Cookie，已下载歌曲的离线播放不受影响。API key 只存后端，前端只持有会话 Cookie。
- **账号资料**：显示名与头像保存在 BFF 用户表（头像上传到 BFF 或选择预设），`/api/me` 返回；与 Navidrome 用户资料无关。顶部问候语与头像使用该数据。
- **能力探测**：启动时调用 `getOpenSubsonicExtensions`（无需鉴权），记录可用扩展（`songLyrics` 版本、`playbackReport`、`indexBasedQueue`、`apiKeyAuthentication`、`transcoding` 等），据此决定歌词翻译、上报方式等。

## 6. 风险与约束清单

| # | 约束 / 风险 | 影响 | 应对 |
| --- | --- | --- | --- |
| 1 | 搜索是前缀匹配，单字符查询返回空 | 搜索体验低于当前的「包含即命中」 | BFF 全库索引，或调整搜索提示 |
| 2 | `getAlbumList2`、`getRandomSongs`、`getSongsByGenre` 单页上限 500 | 大曲库无法一次拉完 | 分页 + `X-Total-Count` |
| 3 | 没有「全部歌曲排序」接口 | 音乐库「按最近添加 / 歌名 / 时长」无法直出 | BFF 全量缓存排序；或验证原生 API |
| 4 | 每用户只有一条服务端播放队列 | 多设备同步会互相覆盖 | 队列以本地为主；服务端同步做成可选项 |
| 5 | `star` 对歌单的支持与版本有关 | 歌单收藏不可用 | 实测目标版本；失败则本地存储或后端表 |
| 6 | 分享需 `EnableSharing=true`，链接是 Navidrome 分享页 | 链接分享可能整体返回 501 | 以「复制文案 / Web Share」为主；链接分享作为可选项，不做自建落地页 |
| 7 | 同步歌词、翻译依赖歌词文件 | 很多歌没有歌词 / 没有翻译 | 稳定空态；无翻译时隐藏「译」chip |
| 8 | 相似歌曲依赖外部服务或插件 | 结果质量不稳定、可能很慢 | BFF 超时降级为库内同曲风 / 随机；限制追加数量 |
| 9 | 封面并发限流 429 | 列表封面加载失败 | BFF / 浏览器缓存、懒加载、失败占位 |
| 10 | 转码流拖动与离线缓存 | 进度不准、重复缓存 | 离线一律原文件；转码用 `transcodeOffset` 并只用于在线 |
| 11 | API key 出现在 URL 或缓存键 | 泄露风险 | 只经 BFF；音频地址不带凭据 |
| 12 | 智能歌单只读 | 编辑按钮报错 | 列表接口区分只读歌单，前端禁用编辑 |
| 13 | Navidrome 原生 `/api` 非稳定 | 升级易坏 | 优先只用 Subsonic；必须用时锁版本 + 集成测试 |
| 14 | 离线下载大文件、iOS 存储限制 | 下载失败或被系统清理 | 原件大小提示、持久化存储、失败可续传（现有实现已保留已下载部分） |
| 15 | 多语言 / 曲目元数据缺失（封面、年份、歌手） | 界面空白 | DTO 兜底值与占位图 |
| 16 | 公网暴露登录入口 | 暴力破解、会话劫持 | HTTPS、登录限流与失败延迟、httpOnly + Secure Cookie、强密码、必要时在反向代理加 IP 白名单 / WAF |
| 17 | 家庭成员 Navidrome 账号需手工建号并绑定 | 配置错误、凭据串号导致数据混在一起 | 管理页保存前用 `ping` 校验，绑定错误可修改；集成测试覆盖两个用户互不可见与写操作隔离 |
| 18 | 应用账号停用后仍持有有效会话 | 已停用成员仍可访问 | 服务端会话校验用户状态；停用 / 改密时立即吊销该用户会话 |

## 7. 分期建议

**第一期：登录认证与真实数据替换占位**

- 后端：应用账号与登录会话（登录 / 登出 / session）、初始管理员、管理员用户管理（创建 / 停用 / 重置密码 / 绑定 Navidrome 凭据）、账号资料；BFF 基础接口（曲库、封面、搜索 3 类、音频流代理、歌词、star、scrobble、歌单只读）。
- 前端：登录页、个人资料页；仅管理员可见的用户管理页入口；`src/api/` 与 DTO adapter；替换 `catalog.ts`、`media.ts`、喜欢 / 收藏、歌词时间轴；SW 规则切换到 `/api/tracks/*/audio`；统一处理 401。
- 验收：未登录访问任一页面都会跳转登录；管理员能创建家人账号并绑定 Navidrome 凭据，同时管理员自己也能正常使用全部音乐功能；两个账号（含管理员与成员）的喜欢、歌单、播放记录互不可见；能用自己的 Navidrome 曲库完整走通「首页 → 音乐库 → 歌单 / 专辑 → 正在播放 → 歌词」，进度可拖动，刷新可续播，离线可播放已下载歌曲。

**第二期：补齐交互**

- 全量歌曲排序与统计、歌手详情页、搜索歌单、新建 / 编辑 / 删除歌单、分享文案 / Web Share（可选 Navidrome 链接分享）、相似歌曲（接「自动播放相似歌曲」开关）、`savePlayQueue` 跨设备续播、真实音频的离线下载；首页心情用智能歌单 / 曲风、搜索快捷入口（最近添加 / 常听 / 最近播放 / 收藏 / 曲风）。
- 前端：新建歌单弹层、更多菜单、分享菜单、账号资料编辑（显示名 / 头像）。

**不做 / 已取消**

- 开放注册、运营后台、热搜榜与热度值、推荐引擎、自定义标签、「N 人收藏」、后端歌词翻译、自建分享落地页。

**可以立刻做、完全不依赖后端**

- 定时关闭（播放停止计时器）、分享文案（`navigator.share` / 剪贴板）、搜索防抖与请求取消。

## 8. 待确认问题

1. 目标 Navidrome 的版本与配置：是否开启 `EnableSharing`？是否配置 Last.fm 或其他相似歌曲来源？是否装了歌词 / 相似度插件？转码策略是什么？
2. 每位家庭成员在 Navidrome 中的账号与 API key 是否已建好；是否需要按用户隔离媒体库？
3. 首页「心情」是否用 `.nsp` 智能歌单（推荐），还是用曲风筛选？智能歌单由谁在服务器上维护？
4. 离线下载用原文件还是转码流？曲库规模、平均单曲大小、是否需要限制下载范围？
5. 是否有带时间轴、带翻译的歌词源（LRC / TTML）？没有的话「译」功能隐藏即可。
6. 分享链接是否启用（依赖 `EnableSharing`），还是只保留复制文案 / Web Share？
7. 头像允许上传还是先用预设（涉及存储、大小与鉴权）？
8. Navidrome 的「歌单收藏（star playlist）」在目标版本上是否可用，需要联调确认。

## 附表：本文用到的 Navidrome 接口速查

| 接口 | 用途 | 备注 |
| --- | --- | --- |
| `ping` | 校验凭据 | — |
| `getOpenSubsonicExtensions` | 探测扩展能力 | 无需鉴权 |
| `search3` | 搜索歌手 / 专辑 / 歌曲 | 前缀匹配；空查询返回全库；单字符查询返回空 |
| `getAlbumList2` | 专辑列表（newest / recent / frequent / starred / random / alphabeticalByName / byYear / byGenre 等） | 单页 ≤ 500；`X-Total-Count` |
| `getAlbum`、`getSong`、`getArtist`、`getArtists` | 实体详情与列表 | `getArtist` 返回专辑，歌曲需逐专辑取 |
| `getGenres`、`getSongsByGenre` | 曲风列表与按曲风取歌 | 单页 ≤ 500 |
| `getPlaylists`、`getPlaylist`、`createPlaylist`、`updatePlaylist`、`deletePlaylist` | 歌单读写 | 仅 owner / 管理员可改；智能歌单只读；单次最多 5 万首 |
| `getCoverArt` | 封面、封面兜底、歌手图（`ar-<id>`） | 有 429 并发限流；`square=true` |
| `getArtistInfo2`、`getAlbumInfo2` | 外部简介、相似艺人、图片 URL | 依赖外部信息服务；`includeNotPresent=true` 时库外对象 ID 为 `-1` |
| `stream`、`download` | 音频流（可转码 / 可带 `timeOffset`）与原文件 | 支持 Range；不计播放次数 |
| `getTranscodeDecision`、`getTranscodeStream` | OpenSubsonic `transcoding` 扩展 | POST；决策 48 小时有效；不支持 HLS |
| `getLyricsBySongId`、`getLyrics` | 歌词（同步 / 翻译 / 非同步） | `getLyricsBySongId` 优先；无 `line.end` |
| `star`、`unstar`、`getStarred2` | 喜欢 / 收藏 | 支持歌曲、专辑、歌手、歌单（按文档，需实测版本） |
| `scrobble`、`reportPlayback` | 播放上报 | 两者只用其一，混用需 `ignoreScrobble=true` |
| `getPlayQueue`、`savePlayQueue`、`getPlayQueueByIndex`、`savePlayQueueByIndex` | 播放队列 | 每用户一条队列；byIndex 支持重复曲目 |
| `getSimilarSongs2`、`getSonicSimilarTracks` | 相似歌曲 | 前者标准接口；后者需插件 |
| `getAlbumList2?type=recent`、`getNowPlaying` | 最近播放、正在播放 | — |
| `createShare`、`getShares`、`updateShare`、`deleteShare` | 分享链接 | 需 `EnableSharing=true`，否则 501 |

参考来源：

- Navidrome 官方开发者文档 · Subsonic API：<https://www.navidrome.org/docs/developers/subsonic-api/>
- OpenSubsonic API 参考：<https://opensubsonic.github.io/docs/api-reference/>
