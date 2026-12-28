# 前端接入 Navidrome 曲库与播放 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把现有 Vue 3 PWA 从占位曲库切换到已完成的 Navidrome BFF 接口：真实曲库/封面/音频流/歌词/喜欢/播放上报，同时保留现有页面结构与交互。

**Architecture:** 新增 `src/api/music.ts`（DTO + 接口函数）与 `src/stores/catalog.ts`（按需缓存 + 音乐库分页加载），把 `src/data/catalog.ts` 逐步降为类型/ArtId 兼容层；`Cover` / `AlbumArt` 支持远程封面 `coverArt` 与 `src`；播放器改用稳定同源 `/api/tracks/:id/audio`、`persisted.tracks` 快照和 `scrobble` 上报；页面按 Home → Library → Search → Collection → NowPlaying/Lyrics 逐个切换到真实数据；Service Worker 针对 `/api/tracks/*/audio` 复用现有 Range 切片缓存。

**Tech Stack:** 现有 Vue 3 + TypeScript + Vite + vite-plugin-pwa + Vitest/happy-dom。后端接口已由 `docs/superpowers/plans/2026-12-27-navidrome-read-playback-bff.md` 实现。

**Spec:** `docs/navidrome-integration-analysis.md`（§2、§3、§5、§7 一期前端部分）

## Scope

本计划覆盖一期前端接入：
- 曲库数据：首页（心情 + 精选 + 本地继续聆听）、音乐库（歌曲排序 / 专辑 / 歌手 / 歌单）、搜索（防抖 + 快捷入口）、专辑 / 歌单详情、歌手页
- 播放链路：真实音频 URL、封面、Media Session、Audio 播放、播放队列、喜欢 / 收藏（服务端）、播放上报
- 歌词：`getLyricsBySongId` 时间轴、翻译显示（仅源提供时）、空态
- 离线：Service Worker 匹配 `/api/tracks/*/audio`，专辑 / 歌单下载缓存续用 `shiyin-media-v1`
- 清理占位运行时数据

不包含（后续计划）：
- 新建 / 编辑 / 删除歌单、分享菜单、定时关闭、相似歌曲自动播放、跨设备播放队列同步、显式转码
- 头像上传
- 首页 / 搜索运营内容（热搜榜、猜你想听推荐引擎、标签）

## Global Constraints

- 前端只通过 `/api/*` 访问 BFF；音频地址固定 `/api/tracks/:id/audio`，封面地址固定 `/api/cover/{coverArt}?size=`，不带 token / 时间戳，保证 SW 缓存键稳定。
- 不把 Navidrome API key 带入前端；所有请求用同源 Cookie（`apiFetch` 已处理）。
- 所有页面中文，沿用现有设计令牌与组件；不引入新 UI 框架。
- 当前曲目可能为空：播放器 `currentTrack` 可返回 `EMPTY_TRACK` 哨兵但必须导出 `hasCurrentTrack`，所有依赖当前曲目的 UI 在没有曲目时隐藏或显示空态，不能崩溃。
- 喜欢 / 收藏以服务端 `starred` 为准，采用乐观更新，失败回滚并提示；本地 `localStorage` 仅作为离线缓存。
- 播放上报：`start` 发送 `submission=false`；实际播放位置达到 `min(时长 * 50%, 240 秒)` 时发送一次 `submission=true`，`time` 用该次播放开始时间；切换 / 结束时清空会话；网络失败不阻塞播放。
- 歌词 active 定位：同步歌词用每行 `start`（行 `end` 可忽略，用下一行 start 推导），无时间轴时按进度均分；无翻译时隐藏「译」chip；无歌词显示稳定空态。
- 图片加载失败回退到本地 `ArtId` 矢量封面，不出现破图。
- 每个任务后 `npm run typecheck` 通过；涉及测试的任务跑 `npx vitest run ...` 与 `npm test`；有页面改动的任务跑 `npm run build`；提交但不 push。
- 过渡兼容：Task 1-11 期间保留 `src/data/catalog.ts` 的占位数据与 `src/data/media.ts` 供尚未迁移页面使用；Task 12 才移除运行时占位数据与旧播放器兼容分支。每个中间任务仍须保持构建通过。

## Review Focus

1. **空队列 / 无当前曲目**：首次打开、登出后或持久队列为空时，首页、迷你播放器、正在播放、歌词、队列抽屉不能渲染假歌曲或报错；直接打开 `/#/now-playing`、`/#/lyrics` 显示空态并可返回。
2. **远程封面与失败回退**：`coverArt` 为空的歌曲/专辑/歌单显示本地矢量封面；`img` 加载失败也回退；`MediaSession` 封面 URL 可被系统解析。
3. **喜欢 / 收藏乐观更新与回滚**：点击喜欢立即变化；接口失败恢复原状态并提示；登出后清空上一个用户的喜欢缓存；管理员/成员各自看到自己的 starred。
4. **播放上报阈值**：`<50%` 且 `<240s` 不上报完成；达到阈值只上报一次；`submission=false` 每次开始播放一次；切歌/结束不重复上报。
5. **SW Range + 离线**：`/api/tracks/:id/audio` 未缓存时首次以无 Range 拉整首缓存，后续 Range 返回 206；已缓存歌曲离线可播放；缓存键不被 size/token 变化污染。
6. **歌词同步与翻译**：有 `start` 时按时间定位且最后一句可停留；无时间轴时均分；只有存在 `translation` 时才显示「译」和译文；歌词 404/空返回稳定空态。
7. **搜索防抖与请求取消**：连续输入只保留最后一次结果；清空输入立即取消请求并回到快捷入口；无结果不崩溃。

---

### Task 1: 音乐 API 客户端、DTO 类型与媒体 URL 辅助

**Files:**
- Create: `src/lib/art.ts`
- Create: `src/api/music.ts`
- Create: `src/lib/musicMedia.ts`
- Test: `src/api/music.test.ts`, `src/lib/musicMedia.test.ts`

**Interfaces:**
- Consumes: `src/api/client.ts` 的 `apiFetch` / `apiUrl` / `ApiError`
- Produces:
  - `ArtId`、`DEFAULT_ART_ID`（`src/lib/art.ts`；值与现有 8 个一致）
  - DTO：`Track`（含可选过渡字段 `art? / tags? / lyrics?`）、`Album`、`Artist`、`Playlist`、`LyricsLine`、`Lyrics`、`SearchResult`、`Starred`、`Discover`、`Mood`、`LibraryStats`、`ScrobbleSubmission`、`StarType`
  - API 函数：`fetchStats`、`fetchSongs`、`fetchAlbums`、`fetchArtists`、`fetchPlaylists`、`fetchAlbum`、`fetchArtist`、`fetchPlaylist`、`fetchTrack`、`searchMusic`、`fetchDiscover`、`fetchMoods`、`fetchMood`、`fetchLyrics`、`fetchStarred`、`setStar`、`scrobble`
  - `audioUrl(trackId)`、`coverUrl(coverArtId, size?)`、`trackArtworkUrl(track)`、`formatLabel(track)`

- [ ] **Step 1: 写失败测试**

`src/lib/musicMedia.test.ts`（`// @vitest-environment happy-dom`）：
```ts
it('生成同源稳定音频与封面 URL', () => {
  expect(audioUrl('t 1')).toBe(new URL('api/tracks/t%201/audio', document.baseURI).href)
  expect(coverUrl('al-1', 256)).toBe(new URL('api/cover/al-1?size=256', document.baseURI).href)
  expect(coverUrl(undefined)).toBe('')
})
it('formatLabel 按格式与码率生成角标', () => {
  expect(formatLabel({ suffix: 'flac', bitRate: 900 })).toBe('FLAC · 无损')
  expect(formatLabel({ suffix: 'mp3', bitRate: 320000 })).toBe('MP3 · 320k')
  expect(formatLabel({ suffix: 'ogg' })).toBe('OGG')
  expect(formatLabel({})).toBe('音频')
})
```

`src/api/music.test.ts`（`// @vitest-environment happy-dom`）：
```ts
it('searchMusic 编码查询并转发 AbortSignal', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    expect(url.pathname).toMatch(/\/api\/search$/)
    expect(url.searchParams.get('q')).toBe('陈屿')
    expect(url.searchParams.get('type')).toBe('all')
    expect(init?.signal).toBe(signal)
    return new Response(JSON.stringify({ query: '陈屿', tracks: [], albums: [], artists: [], playlists: [], total: 0 }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const signal = new AbortController().signal
  await expect(searchMusic('陈屿', 'all', signal)).resolves.toMatchObject({ query: '陈屿', total: 0 })
})
it('setStar / scrobble 使用 PUT / POST 与正确 body', async () => { /* 断言 /api/star body {id,type,starred}、/api/scrobble body {submissions} */ })
```
（happy-dom 中 `RequestInfo` 类型可能可用；若 vue-tsc 不带 DOM? 前端 tsconfig 有 DOM，`RequestInfo` 可用。测试里可改用 `Parameters<typeof fetch>` 保守处理。）

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/api/music.test.ts src/lib/musicMedia.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/lib/art.ts`：
```ts
export type ArtId = 'night' | 'dusk' | 'tide' | 'lime' | 'rose' | 'mist' | 'amber' | 'neon'
export const DEFAULT_ART_ID: ArtId = 'night'
```

`src/api/music.ts` 字段与 BFF DTO 对齐（`starred` 前端类型可写 `boolean`；过渡用可选字段见上）。`apiFetch` 调用路径使用 `apiUrl` 允许的相对 `api/...` 或 `/api/...`（`apiFetch` 内部已处理前导斜杠）。`fetchSongs` / `fetchAlbums` 使用 `URLSearchParams` 仅附加已提供的参数。`fetchMood(id)` 返回 `data.albums`；`fetchLyrics` 返回 `Lyrics`；`scrobble` 发送 `{ submissions }`；`setStar` 用 `PUT`。

`src/lib/musicMedia.ts`：使用 `apiUrl` 拼绝对同源 URL：
- `audioUrl(trackId) = apiUrl('api/tracks/' + encodeURIComponent(trackId) + '/audio')`
- `coverUrl(coverArtId, size = 512)`：空值返回 `''`；`apiUrl('api/cover/' + encodeURIComponent(id))` + `size` query
- `trackArtworkUrl(track)`：`coverUrl(track.coverArt, 512)`
- `formatLabel`：无损后缀集合 `flac|wav|alac|aiff|aif|ape|dsf|dff` → `SUFFIX · 无损`；否则有 `bitRate` 且 >0 → `${SUFFIX} · ${Math.round(bitRate/1000)}k`；无码率有后缀 → `SUFFIX`；空 → `'音频'`。`suffix` 为空但有 `contentType` 时可取 `/` 后子类型大写（如 `mpeg → MPEG`），否则 `'音频'`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/api/music.test.ts src/lib/musicMedia.test.ts`
Expected: PASS；`npm run typecheck` PASS

- [ ] **Step 5: 提交**

```bash
git add src/lib/art.ts src/api/music.ts src/lib/musicMedia.ts src/api/music.test.ts src/lib/musicMedia.test.ts
git commit -m "feat(web): 添加音乐 API 客户端与媒体 URL 辅助"
```

---

### Task 2: 曲库缓存 store 与全量加载

**Files:**
- Create: `src/stores/catalog.ts`
- Test: `src/stores/catalog.test.ts`

**Interfaces:**
- Consumes: `src/api/music.ts` 函数与 DTO
- Produces:
  - `catalogState` reactive：`tracks` / `albums` / `artists` / `playlists` 按 id 映射；`library { loaded, loading, error, stats, songs, albums, artists, playlists }`；`moods: Mood[]`；`discover: Discover | null`
  - `cacheTracks` / `cacheAlbums` / `cacheArtists` / `cachePlaylists`
  - `trackById(id)` / `albumById(id)` / `artistById(id)` / `playlistById(id)`
  - `loadLibrary(force?)`（自动拉全部页；并发去重）
  - `loadStats(force?)`、`loadMoods(force?)`、`loadMood(id)`、`loadDiscover(force?)`
  - `loadAlbumDetail(id)`、`loadPlaylistDetail(id)`、`loadArtistDetail(id)`
  - `searchLibrary(q, type?, signal?)`

- [ ] **Step 1: 写失败测试**

`src/stores/catalog.test.ts`（`// @vitest-environment happy-dom`，`vi.mock('@/api/music')`）：
```ts
it('loadLibrary 分页拉完歌曲与专辑并缓存映射', async () => {
  // fetchStats → { songs:3, albums:2, artists:1, playlists:1 }
  // fetchSongs 第一次 2 首 total 3，第二次 1 首；fetchAlbums 第一次 2 张（<limit? 若用 limit=500 则一次 2 张 <500 结束）
  await loadLibrary(true)
  expect(catalogState.library.songs.map(s => s.id)).toEqual(['t1','t2','t3'])
  expect(trackById('t3')?.title).toBeTruthy()
  expect(catalogState.library.stats).toMatchObject({ songs: 3, albums: 2 })
})
it('并发 loadLibrary 共享请求；搜索缓存结果；详情缓存曲目', async () => {
  // Promise.all([loadLibrary(true), loadLibrary(true)]) 只调用一次 fetchStats
  // searchLibrary 命中后 trackById 可查；loadAlbumDetail 把 songs 写入缓存
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/stores/catalog.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `loadLibrary(force = false)`：已有 `libraryPromise` 且未 force 时返回同一个 promise；置 `loading=true`、`error=''`；并行 `fetchStats()`、`loadAllSongs()`、`loadAllAlbums()`、`fetchArtists()`、`fetchPlaylists()`。`loadAllSongs` 以 `limit=500` 循环 `offset` 直到收集数量 >= `total` 或返回空页（安全上限 100 页）；`loadAllAlbums` 以 `sort=alphabetical&limit=500` 循环 offset 直到单页 `< 500`（安全上限 100 页）。成功则替换数组、cache 所有实体、更新 stats；失败设 `error = err instanceof ApiError ? err.message : '无法加载音乐库'` 并抛出；`finally` 清 loading/promise。
- `loadAlbumDetail(id)` 调用 `fetchAlbum`，`cacheTracks(songs)`、`cacheAlbums([album])`，返回数据；`loadPlaylistDetail` / `loadArtistDetail` 同理缓存（artist detail 的 albums/songs 都缓存）。
- `searchLibrary(q, type, signal)` 调 `searchMusic`，把返回的 tracks/albums/artists/playlists 写入对应缓存后返回结果。
- `loadMoods(force)` / `loadDiscover(force)` 做简单缓存去重；`loadMood(id)` 每次用 `fetchMood` 并缓存 albums；`loadStats(force)` 调 `fetchStats` 并写入 `library.stats`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/stores/catalog.test.ts`
Expected: PASS；`npm run typecheck` PASS

- [ ] **Step 5: 提交**

```bash
git add src/stores/catalog.ts src/stores/catalog.test.ts
git commit -m "feat(web): 添加按需缓存的曲库 store"
```

---

### Task 3: 远程封面组件、Media Session 与格式角标

**Files:**
- Modify: `src/components/Cover.vue`
- Modify: `src/components/AlbumArt.vue`
- Modify: `src/lib/mediaSession.ts`
- Modify: `src/data/catalog.ts`（仅调整 `lyricsFor` 参数类型，便于过渡）
- Modify: `src/styles/base.css`、`src/styles/light.css`
- Test: `src/components/covers.test.ts`（可选纯逻辑；至少 `npm run typecheck` / `build`）

**Interfaces:**
- Consumes: `ArtId` / `DEFAULT_ART_ID`、`coverUrl`、`trackArtworkUrl`、`Track`（API DTO）
- Produces:
  - `Cover` props：`art?: ArtId`、`coverArt?: string | null`、`src?: string | null`、`size?`、`radius?`、`fluid?`、`alt?`；有远程图时渲染 `<img>`，加载失败或无图时回退 `<AlbumArt :art="art ?? DEFAULT_ART_ID" />`
  - `AlbumArt` props：`art?: ArtId`、`coverArt?: string | null`、`src?: string | null`；同样优先级 `src > coverArt > svg`
  - `mediaSession.setMediaMetadata(track: Track)` 使用 `trackArtworkUrl(track)`；无封面不设置 artwork
  - `lyricsFor(track: { title: string; lyrics?: string[] }): string[]`（临时兼容，Task 12 移除）

- [ ] **Step 1: 实现组件改造**

`Cover.vue`：
- 计算 `requestedSize`：`typeof size === 'number' ? clamp(Math.round(size * 2), 64, 1024) : 512`。
- `imageSrc = computed(() => props.src || (props.coverArt ? coverUrl(props.coverArt, requestedSize.value) : ''))`。
- `failed = ref(false)`；`watch(() => [props.src, props.coverArt], () => { failed.value = false })`。
- 渲染 `<img v-if="imageSrc && !failed" class="cover-img" :src="imageSrc" :alt="alt" loading="lazy" decoding="async" @error="failed = true" />`，否则 `<AlbumArt :art="art ?? DEFAULT_ART_ID" />`。保留 `<slot />`。

`AlbumArt.vue`：同样计算 `imageSrc`（`src || coverUrl(coverArt, 512)`），`failed` 重置逻辑；有图渲染 `<img class="art-img" :src="imageSrc" alt="" @error="failed = true" />`，否则现有 `<svg>`。

CSS：
- `src/styles/base.css`：`.cover > img { width:100%; height:100%; object-fit:cover; display:block; }`；`.ambient-art > img` 复制 `.ambient-art > svg` 的位置/滤镜规则；`.ambient-deep > img`、`.ambient-hero > img` 同理。
- `src/styles/light.css`：为 `.ambient-art > img` 复制浅色滤镜规则。
- 不要改变现有 svg 选择器行为。

`mediaSession.ts`：
- 从 `@/api/music` 引入 `Track`，从 `@/lib/musicMedia` 引入 `trackArtworkUrl`；`setMediaMetadata(track)` 使用 `const art = trackArtworkUrl(track)`。其他函数不变。

`src/data/catalog.ts`：`lyricsFor` 参数改为 `{ title: string; lyrics?: string[] }`，返回值逻辑不变。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS（现有占位页面因为 `art` 变为可选、组件有默认值仍然编译）

- [ ] **Step 3: 提交**

```bash
git add src/components/Cover.vue src/components/AlbumArt.vue src/lib/mediaSession.ts src/data/catalog.ts src/styles/base.css src/styles/light.css
git commit -m "feat(web): 支持远程封面并适配 Media Session"
```

---

### Task 4: 播放器真实音源、空队列、喜欢同步与播放上报

**Files:**
- Create: `src/lib/scrobble.ts`
- Test: `src/lib/scrobble.test.ts`
- Modify: `src/stores/player.ts`
- Modify: `src/lib/offlineAudio.ts`
- Modify: `src/sw.ts`
- Modify: `src/main.ts`
- Modify: `src/data/media.ts`（仅保留过渡用旧占位 URL；不删除，Task 12 清理）

**Interfaces:**
- Consumes: `src/api/music.ts`（`setStar`、`scrobble`、`fetchStarred`）、`src/lib/musicMedia.ts`（`audioUrl`、`trackArtworkUrl`）、`src/stores/catalog.ts`（`cacheTracks`、`trackById`）
- Produces:
  - `createScrobbleTracker({ send, now? })`：`start(trackId, duration)`、`update(position)`、`finish()`；`shouldScrobble(position, duration)` 导出
  - `player.ts`：`hasCurrentTrack`、`playTracks(tracks, startIndex, label, source?)`、`seekTo(seconds)`、`loadStarred()`、`clearLikes()`、异步返回 boolean 的 `toggleLike` / `toggleCollectionLike`；保留 `playQueue(ids, startIndex, label, source?)` 过渡兼容
  - `QueueSource { kind: 'playlist' | 'album'; id: string }`；`playerState.sourceKind/sourceId` 持久化
  - SW 路由匹配 `/api/tracks/:id/audio`（保留 `.mp3` / `audio` destination 兼容）

- [ ] **Step 1: 写失败测试**

`src/lib/scrobble.test.ts`：
```ts
it('start 发 submission=false；达到 min(50%, 240s) 后只发一次 true', () => {
  const send = vi.fn(async () => {})
  const tracker = createScrobbleTracker({ send, now: () => 1000 })
  tracker.start('t1', 200)
  expect(send).toHaveBeenLastCalledWith([{ id: 't1', time: 1000, submission: false }])
  tracker.update(99)
  expect(send).toHaveBeenCalledTimes(1)
  tracker.update(100)
  expect(send).toHaveBeenLastCalledWith([{ id: 't1', time: 1000, submission: true }])
  tracker.update(150)
  expect(send).toHaveBeenCalledTimes(2)
  tracker.finish()
})
it('长歌阈值取 240 秒；新的 start 重置会话；send 失败被吞掉', () => {
  const send = vi.fn(async () => { throw new Error('offline') })
  const tracker = createScrobbleTracker({ send, now: () => 5000 })
  tracker.start('long', 1000)
  tracker.update(239)
  expect(send).toHaveBeenCalledTimes(1)
  tracker.update(240)
  expect(send).toHaveBeenCalledTimes(2)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/scrobble.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 scrobble tracker**

`src/lib/scrobble.ts`：
- `shouldScrobble(position, duration)`：`duration > 0 && position >= Math.min(duration * 0.5, 240)`。
- `createScrobbleTracker({ send, now = Date.now })`：会话 `{ trackId, startedAt, submitted }`；`start(trackId, duration)`：若同一会话 return；否则重置会话，fire-and-forget `send([{ id, time: startedAt, submission: false }])`；`update(position)`：若会话存在且未提交且 `shouldScrobble(position, duration)`，标记提交并发送 `{ id, time: startedAt, submission: true }`；`finish()`：清会话。所有 `send` 用 `.catch(() => {})`（或 try/catch）吞掉失败。

- [ ] **Step 4: 改造播放器 store**

`src/stores/player.ts`：
- 类型改为 `import type { Track } from '@/api/music'`；`EMPTY_TRACK` 常量（id `''`、title/artist/album 空、duration 0、starred false、art `DEFAULT_ART_ID`）。
- 删除 `DEFAULT_QUEUE` / `DEFAULT_SOURCE` / `LIKED_KEY` 里的默认喜欢 `['night-sea']`。
- `PersistedPlayer` 增加 `tracks: Record<string, Track>`、`sourceKind?: 'playlist'|'album'`、`sourceId?: string`；读取时把 `tracks` 值 `cacheTracks`，队列过滤为 `tracks[id]` 存在的 id；无有效队列返回 `null`（`playerState.queue = []`，`index=0`，`currentTrack = EMPTY_TRACK`）。
- `resolveTrack(id)`：先 `trackById(id)`（catalog store），再 `legacyTrackById(id)`（`@/data/catalog`，过渡兼容）。
- `currentTrack = computed<Track>(() => resolveTrack(playerState.queue[playerState.index]) ?? EMPTY_TRACK)`；`hasCurrentTrack = computed(() => currentTrack.value.id !== '')`；`duration` / `progress` / `remaining` 在无当前曲目时为 0。
- `playTracks(tracks, startIndex, label, source?)`：`cacheTracks(tracks)`；过滤有效曲目；设置 queue ids、index、label、sourceKind/sourceId、position=0、isPlaying=true；`syncSource(0)`、`startPlayback()`、`persist()`。`playQueue(ids, ...)` 保留：用 `resolveTrack` 生成 tracks，缺失跳过；空则不播放。
- `syncSource`：无当前曲目时暂停并清空 `audio.src` / `loadedUrl` / `pendingSeek`，不调用 `setMediaMetadata`；有曲目时 `url = track.art ? legacyAudioUrl(track.id) : audioUrl(track.id)`（过渡兼容占位曲目），否则 `audioUrl`。无 URL 时 toast「这首歌没有可播放的音源」。`setMediaMetadata(track)`。
- 新增 `seekTo(seconds)` 导出（调用 `seekAudio`）。
- `startPlayback`：开始时 `scrobbleTracker.start(track.id, track.duration)`；`timeupdate`/`tick` 调用 `scrobbleTracker.update(playerState.position)`；`next` / `prev`（切换前）/ `jumpTo` / `playTracks` / `handleTrackEnd` / stop 媒体动作前调用 `scrobbleTracker.finish()`，新曲目开始后 `start`。
- 喜欢 / 收藏：
  - `loadStarred()`：`const res = await fetchStarred()`，覆盖 `playerState.liked` 与 `likedCollections`（`album:<id>` / `playlist:<id>` / `artist:<id>`），写 localStorage；失败忽略（保留本地缓存）。`clearLikes()` 清空数组与 localStorage。
  - `toggleLike(trackId): Promise<boolean>`：乐观取反写 localStorage；调用 `setStar('song', trackId, next)`；成功更新缓存并返回 true；失败回滚并 `showToast('操作失败，请稍后重试')` 返回 false。`toggleCollectionLike(key): Promise<boolean>` 解析 `kind:id`（key 形如 `album:xx` / `playlist:xx`）调用 `setStar(kind, id, next)`，同样回滚/提示。
  - `isLiked` / `isCollectionLiked` 保持同步读取。
- `src/main.ts`：`watch(() => authState.user?.id, (id) => { if (id) void loadStarred(); else clearLikes() }, { immediate: true })`（引入 `watch` 与 `authState`、`loadStarred`、`clearLikes`）。

- [ ] **Step 5: 离线缓存与 SW**

`src/lib/offlineAudio.ts`：`audioUrl` 改为从 `@/lib/musicMedia` 导入；`cacheTracks` 的 `fetch` 加 `{ credentials: 'same-origin' }`；`absoluteAudioUrl` 保持绝对 URL。

`src/sw.ts`：音频路由匹配条件增加 `/\/api\/tracks\/[^/]+\/audio$/.test(url.pathname)`；首次无 Range 时 `fetch(key, { credentials: 'same-origin' })`；其余缓存 / Range 切片逻辑不变。确保旧 `.mp3` 规则继续有效直到占位素材移除。

- [ ] **Step 6: 运行测试与构建**

Run:
```bash
npx vitest run src/lib/scrobble.test.ts
npm run typecheck
npm run build
```
Expected: PASS（现有占位页面仍能通过过渡兼容编译）

- [ ] **Step 7: 提交**

```bash
git add src/lib/scrobble.ts src/lib/scrobble.test.ts src/stores/player.ts src/lib/offlineAudio.ts src/sw.ts src/main.ts
git commit -m "feat(web): 播放器接入真实音源、喜欢同步与播放上报"
```

---

### Task 5: 首页接入心情、精选与本地继续聆听

**Files:**
- Modify: `src/views/HomeView.vue`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `loadMoods`、`loadMood`、`loadStats`（catalog store）、`hasCurrentTrack`、`currentTrack`、`progress`、`remaining`、`playerState`、`togglePlay`、`playTracks`、`Cover`
- Produces: 心情 chips 来自 `/api/moods`；精选专辑来自 `/api/moods/:id`；继续聆听来自本地播放器持久状态；「全部 N」使用 stats.albums

- [ ] **Step 1: 改造 HomeView**

- 移除 `@/data/catalog` 的运行时导入（类型只保留 `Mood`/`Album` 从 `@/api/music`）。
- `moods = ref<Mood[]>([])`、`mood = ref('foryou')`、`featured = ref<Album[]>([])`、`stats = ref<LibraryStats | null>(null)`、`loading = ref(false)`、`error = ref('')`。
- `loadHome()`：`try { const [ms, s] = await Promise.all([loadMoods(true), loadStats(true)]); moods.value = ms; stats.value = s; if (!ms.some(m => m.id === mood.value)) mood.value = ms[0]?.id ?? 'foryou'; await selectMood(mood.value) } catch (e) { error.value = e instanceof ApiError ? e.message : '无法加载首页' } finally { loading.value = false }`。
- `selectMood(id)`：`mood.value = id; featured.value = await loadMood(id)`（失败显示 error 或 toast；保留旧 featured? 清空并提示）。
- `onMounted(loadHome)`；模板 loading 显示「正在加载…」、error 显示文案 + 重试按钮（用现有 `.q-empty` / `.empty-state` 类）。
- 继续聆听卡片：
  - `continueCard = computed(() => hasCurrentTrack.value ? { track: currentTrack.value, percent: Math.round(progress.value * 100), meta: `已听 ${percent}% · 剩余 ${formatTime(remaining.value)}`, kicker: playerState.sourceLabel, canOpenSource: Boolean(playerState.sourceKind && playerState.sourceId) } : null)`。
  - 若 `!continueCard` 隐藏整个 continue section；有则渲染一张卡（样式沿用 `.continue-card`），封面 `:cover-art="track.coverArt"`；`openSource()`：若 canOpenSource 则 `router.push` 到 playlist/album，否则 `togglePlay()`；播放按钮调用 `togglePlay()`（当前曲目即正在播放）。
- 精选专辑：`v-for="a in featured"`，`<Cover :cover-art="a.coverArt" fluid />`，显示 `a.title`、`a.artist` + `a.year`（可选）；「全部 {{ stats?.albums ?? 0 }}」。
- 头像逻辑保留（`isAvatarId`/`Cover :art`）。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 3: 提交**

```bash
git add src/views/HomeView.vue
git commit -m "feat(web): 首页接入真实心情、精选与本地续播"
```

---

### Task 6: 音乐库接入真实曲库

**Files:**
- Modify: `src/views/LibraryView.vue`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `catalogState`、`loadLibrary`、`playTracks`、`Cover` / `TrackRow`
- Produces: 音乐库从 `/api/library/stats`、`/api/songs`、`/api/albums`、`/api/artists`、`/api/playlists` 加载；排序 / 歌手筛选在前端基于已加载数据

- [ ] **Step 1: 改造 LibraryView**

- 移除占位 catalog 导入；从 `@/stores/catalog` 取 `catalogState`、`loadLibrary`；类型来自 `@/api/music`。
- `onMounted(async () => { if (!catalogState.library.loaded) await loadLibrary().catch(() => {}) })`；`retry = () => loadLibrary(true)`。
- `songs = computed(() => catalogState.library.songs)`；`albums = computed(() => catalogState.library.albums)`（loadLibrary 已按 alphabetical 拉取）；`artists = computed(() => catalogState.library.artists)`；`playlists = computed(() => catalogState.library.playlists)`；`stats = computed(() => catalogState.library.stats)`。
- `artistFilter = ref<{ id: string; name: string } | null>(null)`；`visibleTracks` 过滤 `t.artistId === artistFilter.id`（若 `artistId` 缺失则回退 `t.artist === name`），排序逻辑保持（title `localeCompare zh-Hans-CN`、duration、默认加载顺序）。
- `artistSongCount(artist)`：`songs.value.filter(t => t.artistId === artist.id || t.artist === artist.name).length`；模板显示该数量。
- 歌手行封面：`<Cover :src="ar.imageUrl" :cover-art="ar.coverArt" :size="48" radius="50%" />`；点击 `pickArtist(ar)`；模板中 `ar.id` key。
- 专辑卡：`<Cover :cover-art="a.coverArt" fluid />`；`{{ a.title }}`、`{{ a.artist }}<template v-if="a.year"> · {{ a.year }}</template>`。
- 歌单行：`<Cover :cover-art="p.coverArt" :size="56" :radius="16" />`；`{{ plainTitle(p.title) }}`；`{{ p.songCount }} 首 · {{ p.owner || 'Navidrome' }}`。
- 歌曲行 `TrackRow` 类型使用新 `Track`；`onPlay(track)` 调 `playTracks(visibleTracks.value, index, label)`。
- 模板统计：`stats.songs` / `stats.albums` / `stats.playlists`（加载中显示 `…`）。加载中且无数据时显示「正在加载音乐库…」；`catalogState.library.error` 显示错误 + 重试按钮。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 3: 提交**

```bash
git add src/views/LibraryView.vue
git commit -m "feat(web): 音乐库接入真实曲库与分页加载"
```

---

### Task 7: 搜索接入防抖接口与快捷入口

**Files:**
- Modify: `src/views/SearchView.vue`
- Modify: `src/stores/search.ts`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `searchLibrary`、`loadDiscover`、`playTracks`、`recentSearches`、`Cover` / `TrackRow`
- Produces: 输入 250ms 防抖并取消旧请求；空输入展示历史 + 曲风 chips + 「猜你想听」随机 / 收藏专辑；搜索结果展示歌曲 / 专辑 / 歌单

- [ ] **Step 1: 改造搜索 store**

`src/stores/search.ts`：移除 `defaultRecentSearches` 占位导入；初始值改为 `[]`（本地无记录时显示空提示）。

- [ ] **Step 2: 改造 SearchView**

- 移除 `@/data/catalog` 运行时导入；类型从 `@/api/music`。
- `visibleAlbums = ref<Album[]>([])`、`genres = ref<string[]>([])`、`results = ref<SearchResult | null>(null)`、`searching = ref(false)`、`error = ref('')`；`getDiscover()` 在 `onMounted` 调 `loadDiscover(true)`，设置 `genres`、`visibleAlbums = discover.random.length ? discover.random : discover.starred`（取前 6 张专辑），失败不阻塞搜索（显示空快捷入口）。
- 搜索 watch：
  - `let timer: number | undefined; let controller: AbortController | null = null;`
  - `watch(query, (q) => { clearTimeout(timer); controller?.abort(); const term = q.trim(); if (!term) { results.value = null; searching.value = false; error.value = ''; return } searching.value = true; timer = window.setTimeout(async () => { const c = new AbortController(); controller = c; try { const res = await searchLibrary(term, 'all', c.signal); results.value = res; error.value = '' } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; if (e instanceof ApiError && e.code === 'aborted') return; error.value = e instanceof ApiError ? e.message : '搜索失败，请稍后重试'; results.value = null } finally { if (controller === c) searching.value = false } }, 250) })`；组件卸载 `onBeforeUnmount` 清理定时器并 abort。
  - 注意 `apiFetch` 遇 AbortError 会抛出 DOMException（不会被包装为 ApiError），这里两种都忽略。
- 空输入模板：
  - 历史搜索保留；无历史文案改为「还没有搜索记录，试试下面的曲风吧」。
  - 「曲风」section：`genres` chips，点击 `applySearch(g)`；无 genres 显示「暂无曲风」。
  - 「猜你想听」section：`visibleAlbums` 专辑网格，链接到 album 路由，`Cover :cover-art`。
- 有输入模板：
  - `searching` 显示「正在搜索…」；`error` 显示错误文案；`results.total === 0` 空态提示「没有找到...」+ 曲风 chips 推荐（`genres.slice(0,4)`）。
  - 歌曲列表 `TrackRow`；`playTrack(track)` 调 `playTracks(results.tracks, index, '来自搜索 · ' + results.query)`；`TrackRow` 的 `query` 传 `results.query`。
  - 专辑 / 歌单结果使用 `a.coverArt` / `p.coverArt`、`p.songCount`、`p.owner || 'Navidrome'`。
- 移除 `hotSearches`、`searchCatalog`、`updatedText`、`guessAlbums` 占位逻辑。

- [ ] **Step 3: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 4: 提交**

```bash
git add src/views/SearchView.vue src/stores/search.ts
git commit -m "feat(web): 搜索接入防抖接口与曲风快捷入口"
```

---

### Task 8: 歌单 / 专辑详情接入真实数据与收藏

**Files:**
- Modify: `src/views/CollectionView.vue`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `loadPlaylistDetail`、`loadAlbumDetail`、`playTracks`、`isCollectionLiked`、`toggleCollectionLike`、`allTracksCached`/`cacheTracks`/`removeCachedTracks`
- Produces: 详情页从 `/api/albums/:id` 或 `/api/playlists/:id` 加载，支持 loading / error / 空态；收藏走服务端 star；下载走真实音频 URL

- [ ] **Step 1: 改造 CollectionView**

- 移除占位 catalog 导入；`loading`, `error`, `vm` ref 管理。`loadDetail()` 按 `props.kind` 调 `loadAlbumDetail(id)` 或 `loadPlaylistDetail(id)`；用递增 requestId 防止快速切换 id 时旧响应覆盖；失败设置 error。
- VM 映射：
  - 歌单：`coverArt = playlist.coverArt || tracks[0]?.coverArt`、`title = playlist.title`、`eyebrow = playlist.comment?.trim() || 'PLAYLIST · 歌单'`、`curator = playlist.owner || 'Navidrome'`、`metaTop = `${tracks.length} 首 · ${formatTotalDuration(total)}``、`metaBottom = playlist.public ? '公开歌单' : '私人歌单'`、`label = '来自歌单 · ' + title.replace(/\n/g,' ')`、`likeKey = 'playlist:' + id`。
  - 专辑：`coverArt = album.coverArt || songs[0]?.coverArt`、`title = album.title`、`eyebrow = 'ALBUM' + (album.year ? ' · ' + album.year : '')`、`curator = album.artist`、`metaTop` 同上、`metaBottom = album.year ? `${album.year} 年发行` : (album.genre || '专辑')`、`label = '来自专辑《' + title + '》'`、`likeKey = 'album:' + id`。
  - `fallbackArt` 使用 `'night'`；模板 Cover/AlbumArt 传 `:cover-art="vm.coverArt" :art="'night'"`。
- 模板：`v-if="loading"` 显示加载文案；`v-else-if="error"` 显示错误 + 重试按钮；`v-else-if="vm"` 现有内容；空态保留并调整文案。
- 喜欢 / 收藏：`toggleLikeCollection` 改为 async，`const ok = await toggleCollectionLike(vm.value.likeKey); showToast(ok ? (isCollectionLiked(vm.value.likeKey) ? '已收藏' : '已取消收藏') : '操作失败，请稍后重试')`（失败提示可交给 player 内部，避免重复；二选一保持一致）。`isCollectionLiked` 响应式读取。
- 曲目：`playAt` 调 `playTracks(vm.tracks, index, vm.label, { kind: props.kind, id: props.id })`；`playAll` 同理 index 0；`shuffleAll` 同理；封面 `:cover-art="t.coverArt"`；`currentTrack.id === t.id` 改为 `currentTrack?.id === t.id` 或 `hasCurrentTrack` 守卫（typescript 下 currentTrack 仍非空但 id 可能 `''`；保持 `currentTrack.id === t.id` 可用）。
- 下载逻辑保留；`allTracksCached` / `cacheTracks` 使用 Task 4 的新 URL，`vm.ids` 来自真实 `tracks`。`onMounted` 仍检查缓存；watch id/kind 后重新检查。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 3: 提交**

```bash
git add src/views/CollectionView.vue
git commit -m "feat(web): 详情页接入真实数据、收藏与下载"
```

---

### Task 9: 正在播放、迷你播放器、队列与曲目行适配

**Files:**
- Modify: `src/views/NowPlayingView.vue`
- Modify: `src/components/MiniPlayer.vue`
- Modify: `src/components/QueueSheet.vue`
- Modify: `src/components/TrackRow.vue`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `hasCurrentTrack`、`currentTrack`、`formatLabel`、`Cover` / `AlbumArt`、`toggleLike`、`isLiked`
- Produces: 无当前曲目时隐藏迷你播放器 / 显示播放页空态；封面、环境光、角标使用真实数据；曲目行使用远程封面

- [ ] **Step 1: 改造各组件**

- `NowPlayingView.vue`：
  - 引入 `hasCurrentTrack`、`formatLabel`、`computed`；`formatBadge = computed(() => hasCurrentTrack.value ? formatLabel(currentTrack.value) : '')`。
  - 模板外层内容加 `v-if="hasCurrentTrack"`；否则显示 `.empty-state`（图标/标题「还没有播放中的歌曲」+ 返回首页 `RouterLink` 或 `close` 按钮）。保留顶部收起按钮在两种状态下可用。
  - 封面：`<Cover :cover-art="currentTrack.coverArt" :art="'night'" size="var(--np)" :radius="28"><span class="cover-badge">{{ formatBadge }}</span></Cover>`。
  - 环境光：`<AlbumArt :cover-art="currentTrack.coverArt" :art="'night'" />`。
  - `liked = computed(() => hasCurrentTrack.value && isLiked(currentTrack.value.id))`；点击 `void toggleLike(currentTrack.value.id)`。
  - 保留其余控件/占位 toast；不需要新增功能。
- `MiniPlayer.vue`：根 `<div v-if="hasCurrentTrack" class="mini">`；`Cover :cover-art="currentTrack.coverArt" :art="'night'"`；其余保留。
- `QueueSheet.vue`：`currentTrack` 封面改 coverArt；`currentTrack` 为空时 `v-if="open && hasCurrentTrack"` 或模板外层判断，避免渲染哨兵曲目；`upcoming` item 封面 coverArt。
- `TrackRow.vue`：`Cover :cover-art="track.coverArt" :art="'night'"`；`toggleLike` 调用 `void toggleLike(track.id)`；类型从 `@/api/music` 导入。

- [ ] **Step 2: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 3: 提交**

```bash
git add src/views/NowPlayingView.vue src/components/MiniPlayer.vue src/components/QueueSheet.vue src/components/TrackRow.vue
git commit -m "feat(web): 播放页与曲目组件适配真实曲库与空队列"
```

---

### Task 10: 歌词页接入时间轴、翻译与空态

**Files:**
- Create: `src/lib/lyrics.ts`
- Test: `src/lib/lyrics.test.ts`
- Modify: `src/views/LyricsView.vue`
- Modify: `src/styles/screens.css`（译文样式；如已有可复用）
- Modify: `src/stores/player.ts`（若 Task 4 尚未导出 `seekTo`，本任务补上导出）

**Interfaces:**
- Consumes: `fetchLyrics`、`hasCurrentTrack`、`currentTrack`、`playerState.position`、`duration`、`seekTo`、`currentTrack.coverArt`
- Produces:
  - `activeLyricIndex(lines: LyricsLine[], position: number, duration: number): number`
  - `lyricSeekTime(lines: LyricsLine[], index: number, duration: number): number`
  - 歌词页按当前曲目加载 `/api/tracks/:id/lyrics`；有 `translation` 时展示译文并显示「译」chip，无翻译隐藏；无歌词显示空态

- [ ] **Step 1: 写失败测试**

`src/lib/lyrics.test.ts`：
```ts
it('同步歌词按 start 定位当前句，首句前为 0，末尾停留最后一句', () => {
  const lines = [{ start: 0, text: 'a' }, { start: 5, text: 'b' }, { start: 10, text: 'c' }]
  expect(activeLyricIndex(lines, 0, 20)).toBe(0)
  expect(activeLyricIndex(lines, 4.9, 20)).toBe(0)
  expect(activeLyricIndex(lines, 5, 20)).toBe(1)
  expect(activeLyricIndex(lines, 19, 20)).toBe(2)
})
it('无时间轴时按进度均分；点击定位优先 start 或均分中点', () => {
  const lines = [{ text: 'a' }, { text: 'b' }, { text: 'c' }]
  expect(activeLyricIndex(lines, 3, 30)).toBe(0)
  expect(activeLyricIndex(lines, 15, 30)).toBe(1)
  expect(lyricSeekTime([{ start: 7, text: 'x' }], 0, 30)).toBe(7)
  expect(lyricSeekTime(lines, 1, 30)).toBe(15)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/lyrics.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 helper**

`src/lib/lyrics.ts`：
- `activeLyricIndex`：空数组返回 0；若任意行有有限 `start`，取最后一个 `start <= position` 的索引（首句前返回 0）；否则 `Math.min(n-1, Math.max(0, Math.floor((position / Math.max(duration, 0.001)) * n)))`。
- `lyricSeekTime`：若该行 `start` 是有限数字返回 `start`；否则返回 `((index + 0.5) / n) * duration`（`duration <= 0` 时返回 0）。

- [ ] **Step 4: 改造 LyricsView**

- 移除 `lyricsFor` 占位导入；`lyrics = ref<Lyrics | null>(null)`、`loading`、`error`；`lines = computed(() => lyrics.value?.lines ?? [])`；`hasTranslation = computed(() => lines.value.some(l => typeof l.translation === 'string' && l.translation.length > 0))`。
- `loadLyrics()`：当 `hasCurrentTrack` 时设置 loading，调用 `fetchLyrics(currentTrack.value.id)`；用 requestId 防旧响应覆盖；成功写 lyrics，失败写 error，`finally` loading=false；无当前曲目清空。`watch(() => currentTrack.value.id, loadLyrics, { immediate: true })`。
- `activeIndex = computed(() => activeLyricIndex(lines.value, playerState.position, duration.value))`（导入 `duration` from player）。
- `seekLine(i)`：`seekTo(lyricSeekTime(lines.value, i, duration.value))`。
- 模板：
  - 无当前曲目 / loading / error / 空歌词分别显示稳定文案（如「正在加载歌词…」「歌词加载失败」「这首歌暂时没有歌词」，用现有 `.q-empty` 或 `.lyrics` 区域居中）。
  - 行按钮内：`<span>{{ line.text }}</span>` + `<small v-if="line.translation">{{ line.translation }}</small>`；`key` 可包含 index。
  - 「译」chip 改为 `v-if="hasTranslation"`，否则不渲染。
  - 封面/环境光使用 `:cover-art="currentTrack.coverArt" :art="'night'"`。
- `src/styles/screens.css` 增加译文样式（如 `.ly small { display:block; margin-top:4px; font-family: var(--font-sans); font-size: 12px; color: var(--cream-3); letter-spacing:0; }`，按现有字体变量调整）。

- [ ] **Step 5: 运行测试与构建**

Run:
```bash
npx vitest run src/lib/lyrics.test.ts
npm run typecheck
npm run build
```
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add src/lib/lyrics.ts src/lib/lyrics.test.ts src/views/LyricsView.vue src/styles/screens.css src/stores/player.ts
git commit -m "feat(web): 歌词页接入真实时间轴与翻译"
```

---

### Task 11: 歌手详情页与搜索结果歌手入口

**Files:**
- Create: `src/views/ArtistView.vue`
- Modify: `src/router.ts`
- Modify: `src/views/SearchView.vue`
- Test: `npm run typecheck` / `npm run build`

**Interfaces:**
- Consumes: `loadArtistDetail`（catalog store）、`playTracks`、`Cover`、`TrackRow`
- Produces:
  - 路由 `/artist/:id`（需登录），页面加载 `/api/artists/:id` 返回 `{ artist, albums, songs }`
  - SearchView 增加歌手结果区，点击进入歌手页

- [ ] **Step 1: 创建 ArtistView**

- 使用 `useRoute` 取 `id`，`useOverlay('/')` 返回；`loading`、`error`、`artist`、`albums`、`songs` refs；`load()` 调 `loadArtistDetail(id)`，requestId 防旧响应覆盖；失败显示错误 + 重试；`onMounted` / watch id 加载。
- 模板沿用 `.screen` / `.content` / `.subbar` / `.page-head` 风格：
  - 返回按钮 + 标题/名称。
  - 头部：`<Cover :src="artist.imageUrl" :cover-art="artist.coverArt" :art="'night'" :size="96" radius="50%" />`，显示 `artist.name`、`artist.albumCount` 张专辑、`songs.length` 首歌。
  - 专辑网格：`Cover :cover-art="a.coverArt"`、`a.title`、`a.artist`、`a.year`，链接 album 路由。
  - 歌曲列表：`TrackRow`（`likeButton` 可选 false），点击 `playTracks(songs, index, '来自歌手 · ' + artist.name)`。
  - 加载 / 错误 / 空态使用现有类。

- [ ] **Step 2: 路由与搜索入口**

- `router.ts` 添加 `{ path: '/artist/:id', name: 'artist', component: ArtistView }`。
- `SearchView.vue`：在结果区增加 `artists` section（`results.artists.length` 时）：
  - 每项 `RouterLink` 到 `{ name: 'artist', params: { id: a.id } }`，显示 `Cover :src="a.imageUrl" :cover-art="a.coverArt" :art="'night'" :size="48" radius="50%"`、`a.name`、`a.albumCount` 张专辑。
  - 需要的样式可复用 `.lib-list` / `.lib-row`。

- [ ] **Step 3: 验证**

Run: `npm run typecheck`、`npm run build`
Expected: PASS

- [ ] **Step 4: 提交**

```bash
git add src/views/ArtistView.vue src/router.ts src/views/SearchView.vue
git commit -m "feat(web): 添加歌手详情页与搜索结果歌手入口"
```

---

### Task 12: 移除占位运行时数据、更新文档与整体验证

**Files:**
- Modify: `src/data/catalog.ts`
- Delete: `src/data/media.ts`（确认无引用后）
- Modify: `src/stores/player.ts`（移除过渡性的 legacy `resolveTrack` / 旧音频分支）
- Modify: `src/stores/search.ts`（已无 placeholder）
- Modify: `README.md`
- Test: full suite / typecheck / build

**Interfaces:**
- Consumes: 前序全部任务
- Produces:
  - `src/data/catalog.ts` 仅保留类型兼容导出（`export type { ArtId } from '@/lib/art'` 等），不再包含任何占位数组 / 查询函数
  - 无任何代码引用 `src/data/media.ts`（移除文件）
  - README 更新为真实曲库接入后的现状

- [ ] **Step 1: 清理占位数据与旧媒体模块**

- 确认 `grep -R "from '@/data/catalog'" src` 只剩类型导入（`Track`/`Album`/`Playlist`/`Artist`/`ArtId` 等）；将这些类型导入改为 `@/api/music`（ArtId 改为 `@/lib/art` 或保留 catalog 的 `ArtId` 重导出）。删除 `src/data/catalog.ts` 中的所有数组、`trackById`/`albumById`/`playlistById`/`getArtists`/`lyricsFor`/`searchCatalog`/`hotSearches`/`continueItems`/`moodAlbums`/`moods` 等运行时导出，仅保留必要的类型重导出或彻底删除文件并更新所有导入。
- `grep -R "@/data/media" src` 应为空；删除 `src/data/media.ts`。
- `src/stores/player.ts` 删除 `legacyTrackById`、`legacyAudioUrl` 及 `track.art ? legacyAudioUrl : ...` 分支；`resolveTrack` 只用 catalog store 的 `trackById`；`playQueue(ids, ...)` 兼容包装可以保留但只用 catalog store（若所有调用点已改为 `playTracks`，可移除 `playQueue` 或保留为内部辅助，确认无残留调用）。
- 删除 `src/stores/search.ts` 已无的 placeholder 导入（Task 7 已做，确认）。
- 保留 `src/assets/audio` 与 `src/assets/artwork` 文件不强制删除；确认构建产物中不再包含它们（`media.ts` 不再 import 后 Vite 不会打包）。

- [ ] **Step 2: 更新 README**

- 更新「已实现的页面」：搜索的「热搜榜」改为曲风快捷入口；首页心情与精选来自 Navidrome；新增 `/artist/:id`；收藏与喜欢以服务端 `starred` 为准。
- 更新「PWA 能力」：音频 URL 为 `/api/tracks/:id/audio`，SW 匹配该路径并支持 Range；封面来自 `/api/cover/...`；离线下载仍用 `shiyin-media-v1`。
- 更新「运行」：Navidrome 绑定为使用前提（管理员在用户管理页绑定每个成员）；列出 `npm run dev` 同时启动 BFF 与前端。
- 在「尚未实现」中保留：新建歌单、分享、定时关闭、相似歌曲自动播放、播放队列跨设备同步、显式转码、歌手页以外的运营内容；删除「曲库为占位数据」的过时描述（若保留占位素材说明，写清运行时不再使用）。

- [ ] **Step 3: 全量验证**

Run:
```bash
npm test
npm run typecheck
npm run build
```
Expected: 全部 PASS；`dist` 中不再包含 `src/assets/audio` 的占位 MP3 / 占位封面 PNG（可 `find dist -name '*.mp3' -o -name 'night-*.png'` 等检查，或查看构建输出）。

- [ ] **Step 4: 提交**

```bash
git add -A src README.md
git commit -m "chore(web): 移除占位曲库运行时并更新文档"
```

---

## 后续计划（不在本计划内）

- 歌单新建 / 编辑 / 删除、相似歌曲自动播放、跨设备播放队列同步（`getPlayQueue` / `savePlayQueue`）
- 定时关闭、分享文案 / Web Share、歌词翻译后端补齐、头像上传
- 桌面端 1440 × 900 布局、安装引导 / 更新提示
