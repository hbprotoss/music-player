# Navidrome 曲库与播放 BFF 接口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已完成的应用账号与 Navidrome 绑定基础上，为 BFF 增加按当前登录用户隔离的 Navidrome 曲库只读、搜索、封面、音频流、歌词、喜欢与播放上报接口。

**Architecture:** 新增通用 `SubsonicClient`（`server/navidrome/subsonic.ts`）与 DTO 映射；用 `requireNavidromeBinding` 中间件解密当前用户的 API key；用按用户隔离、带 60 秒 TTL 的 `CatalogService` 缓存全库（`search3` 空查询分页）以支持排序、统计与「包含」搜索；直接代理 `download` 音频流（转发 Range）与 `getCoverArt`。所有音乐接口挂在 `/api/*` 下并复用现有登录 Cookie、Origin 校验与错误体格式。

**Tech Stack:** Node 24、TypeScript strict、Hono 5、`node:sqlite`、Vitest。复用已完成的 `UserRepo`、`SessionRepo`、`requireAuth`、`decryptSecret`、`AppConfig`、`server/navidrome/client.ts`。

**Spec:** `docs/navidrome-integration-analysis.md`（§2.1–§2.7、§3.1、§4 音乐接口、§5.1–§5.5、§6）

## Scope

本计划只做 BFF 的 Navidrome 曲库与播放接口；前端改造（替换 `catalog.ts` / `media.ts` / 播放器 / 歌词页 / 离线缓存）在紧随其后的前端计划中完成。

包含：
- 只读曲库：stats、歌曲（排序 / 分页 / 按歌手）、专辑列表与详情、歌手与详情、歌单列表与详情、单曲详情
- 搜索（按缓存做「包含」匹配，覆盖歌曲 / 专辑 / 歌手 / 歌单）
- 首页 / 心情用的 discover 与 moods（曲风 + `getAlbumList2`）
- 缩略封面代理
- 原文件音频流代理（转发 Range / 206）
- 歌词（`getLyricsBySongId`，回退 `getLyrics`）
- 喜欢 / 收藏（`star` / `unstar`、`getStarred2`）与播放上报（`scrobble`）

不包含（后续计划）：
- 歌单新建 / 修改 / 删除、相似歌曲、播放队列跨设备同步、显式转码策略（本计划音频统一代理原文件 `download`）
- 前端任何页面或播放器改动
- OpenSubsonic 能力探测（`getOpenSubsonicExtensions`）

## Global Constraints

- BFF 只能使用当前登录用户自己的 Navidrome 凭据（`navidromeUsername` + 解密后的 `navidromeApiKeyEnc`）调用 Subsonic；禁止以管理员凭据代办，禁止跨用户共享缓存。
- `requireAuth` 必须先于 `requireNavidromeBinding`；未登录 401，未绑定 / 绑定失效 409 `navidrome_not_bound`。
- Subsonic 请求参数固定包含 `u`、`apiKey`、`v=1.16.1`、`c=shiyin`、`f=json`；base URL 允许带子路径与尾斜杠。
- 上游 API key 只出现在发往 Navidrome 的 URL 中；任何 BFF 响应、错误信息、日志都不含 `apiKey`。
- 音频流代理上游方法 `download`，透传 `Range`、`If-Range`，返回 `200` / `206` / `416` 及 `Content-Type`、`Content-Length`、`Content-Range`、`Accept-Ranges`、`ETag`、`Last-Modified`；不得把整个文件读入内存。
- 封面代理上游方法 `getCoverArt`，`size` 范围 32–2048（默认 512）；上游 429 需带 `Retry-After` 透传，不缓存错误响应。
- 错误映射：Subsonic `40 / 42 / 43` → 502 `navidrome_auth_failed`；`50` → 403 `navidrome_forbidden`；`70` → 404 `not_found`；网络 / 超时 / HTTP / JSON → 502 `navidrome_unreachable`；其余 failed → 502 `navidrome_error`。不把 Subsonic 错误消息回显给前端。
- 搜索是「包含」匹配（对缓存全库做 case-insensitive includes），空查询返回空结果；单页上限 500。
- 字符串与数组 DTO 字段在源数据缺失时安全回退：字符串默认 `''`（id 例外，必须非空才映射），数字默认 `0`，`starred` 默认 `false`；`duration` 秒。
- 所有接口响应错误体统一 `{ "error": { "code": string, "message": string } }`。
- 测试全部使用 mock `fetchImpl`，不依赖真实 Navidrome；每个任务完成后运行相关测试并提交（不 push）。

## Review Focus

1. **音频 Range 代理**：带 `Range: bytes=100-` 的请求必须把 Range 转发给上游、原样返回 206 与 `Content-Range`，不缓冲整个响应；上游 416 原样透传；无 Range 返回 200。
2. **用户隔离与密钥保密**：两个绑定不同 Navidrome 凭据的用户，各自请求必须使用自己的 `u` / `apiKey`；缓存按 userId 隔离；未绑定 / 解密失败返回 409；响应和错误体不出现 key。
3. **全库分页与缓存**：`search3` 空查询必须按 500 分页拉完歌曲 / 专辑 / 歌手，终止条件正确（不能死循环）；TTL 复用、并发请求共享 in-flight、invalidate 后重新拉取。
4. **Subsonic 错误与状态码**：40/42/43、50、70、网络错误分别映射到规定状态码；音乐接口不能返回 401（避免误触发前端应用登录失效）。
5. **写操作参数与批处理**：star 的 `type` 映射到 `id/albumId/artistId/playlistId`；scrobble 批量校验与 limit 100；校验失败不得调用上游。
6. **歌词解析容忍度**：`getLyricsBySongId` 无结果 / 非同步 / 带翻译时处理正确；回退 `getLyrics`；最终无歌词返回稳定空态。

---

### Task 1: Subsonic 通用客户端

**Files:**
- Create: `server/navidrome/subsonic.ts`
- Test: `server/navidrome/subsonic.test.ts`

**Interfaces:**
- Consumes: 现有 `server/navidrome/client.ts` 的约定（`u` / `apiKey` / `v=1.16.1` / `c=shiyin` / `f=json`、base 尾斜杠处理）；不修改现有 `pingNavidrome`
- Produces:
  - `SubsonicCredentials { username: string; apiKey: string }`
  - `SubsonicParam = string | number | boolean | undefined`
  - `SubsonicError`（`kind: 'unreachable' | 'failed'; code?: number; message: string`）
  - `SubsonicResponse`（`status: string; error?: { code: number; message?: string }; [key: string]: unknown`）
  - `SubsonicClient`（`constructor(opts: { baseUrl; fetchImpl?; timeoutMs?; apiVersion?; clientName? })`，`buildUrl(method, params, creds)`、`request<T>(method, params, creds)`、`raw(method, params, creds, init?)`）

- [ ] **Step 1: 写失败测试**

`server/navidrome/subsonic.test.ts`：
```ts
import { describe, expect, it, vi } from 'vitest'
import { SubsonicClient, SubsonicError } from './subsonic'

const creds = { username: 'xiaoman', apiKey: 'nds_test_key' }

it('buildUrl 使用 base 子路径并带上认证与固定参数', () => {
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com/sub/' })
  const url = c.buildUrl('getAlbum', { id: 'al-1' }, creds)
  expect(url.pathname).toBe('/sub/rest/getAlbum')
  expect(url.searchParams.get('u')).toBe('xiaoman')
  expect(url.searchParams.get('apiKey')).toBe('nds_test_key')
  expect(url.searchParams.get('v')).toBe('1.16.1')
  expect(url.searchParams.get('c')).toBe('shiyin')
  expect(url.searchParams.get('f')).toBe('json')
  expect(url.searchParams.get('id')).toBe('al-1')
})

it('request 返回 subsonic-response 主体，failed 抛出 code', async () => {
  const fetchImpl = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', album: { id: 'al-1' } } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code: 70, message: 'not found' } } }), { status: 200 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  const ok = await c.request('getAlbum', { id: 'al-1' }, creds)
  expect(ok.album).toEqual({ id: 'al-1' })
  await expect(c.request('getAlbum', { id: 'nope' }, creds)).rejects.toMatchObject({ kind: 'failed', code: 70 })
})

it('网络异常抛 unreachable，raw 不解析响应也不主动设超时', async () => {
  const fetchImpl = vi.fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce(new Response('partial', { status: 206 }))
  const c = new SubsonicClient({ baseUrl: 'https://music.example.com', fetchImpl })
  await expect(c.request('ping', {}, creds)).rejects.toMatchObject({ kind: 'unreachable' })
  const res = await c.raw('download', { id: 't1' }, creds, { headers: { Range: 'bytes=0-10' } })
  expect(res.status).toBe(206)
  expect(fetchImpl.mock.calls[1][1]?.headers).toMatchObject({ Range: 'bytes=0-10' })
})
```
另测：HTTP 非 2xx 的 `request` → `unreachable`；非法 JSON / 缺少 `subsonic-response` → `unreachable`；`params` 不能覆盖 `u` / `apiKey`（credentials 后设置）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/navidrome/subsonic.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`server/navidrome/subsonic.ts`：
- `buildUrl`：`base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/'`；`new URL('rest/' + method, base)`；先写 `params` 中非 `undefined` 的项，再强制写入 `u`、`apiKey`、`v`（默认 `1.16.1`）、`c`（默认 `shiyin`）、`f=json`，确保凭据不可被 params 覆盖。
- `request`：`fetch(url, { signal: AbortSignal.timeout(timeoutMs ?? 10000) })`；`!response.ok`、JSON 异常、缺少对象型 `subsonic-response` 均抛 `SubsonicError({ kind: 'unreachable' })`；`status === 'ok'` 返回该对象；否则抛 `kind: 'failed'`，保留数字 `error.code`，message 只用上游 message 或默认「Navidrome 请求失败」。
- `raw`：只调用 `fetch(url, { headers: init?.headers, signal: init?.signal })`（**不传默认 timeout**，因为音频流可能持续很久）；网络异常抛 `unreachable`；返回原始 `Response`（不检查 `response.ok`，让调用方决定 206 / 416 / 404 / 429 处理）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/navidrome/subsonic.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/navidrome/subsonic.ts server/navidrome/subsonic.test.ts
git commit -m "feat(server): 添加通用 Subsonic 客户端"
```

---

### Task 2: Navidrome 绑定中间件与错误映射

**Files:**
- Create: `server/auth/navidrome.ts`
- Modify: `server/types.ts`
- Test: `server/auth/navidrome.test.ts`

**Interfaces:**
- Consumes: `AppConfig`、`decryptSecret`、`UserRepo`、`requireAuth`、`SubsonicError`
- Produces:
  - `NavidromeCredentials { username: string; apiKey: string }`
  - `AppEnv.Variables.navidrome: NavidromeCredentials`
  - `requireNavidromeBinding(deps: { config: AppConfig }): MiddlewareHandler<AppEnv>`
  - `mapNavidromeError(c: Context<AppEnv>, error: SubsonicError): Response`

- [ ] **Step 1: 写失败测试**

`server/auth/navidrome.test.ts` 用最小 Hono app 验证：
```ts
it('未绑定或解密失败返回 409 navidrome_not_bound', async () => { /* requireAuth 后挂 requireNavidromeBinding，未绑定用户请求 → 409 */ })
it('绑定成功时把解密后的用户名与 apiKey 写入上下文', async () => { /* setNavidromeBinding(encryptSecret('nds_key', config.sessionSecret))；handler 返回 c.get('navidrome') */ })
it('错误映射：43→502 auth_failed、50→403、70→404、unreachable→502', async () => {
  expect(mapNavidromeError(c, new SubsonicError({ kind: 'failed', code: 43, message: 'x' })).status).toBe(502)
  expect(mapNavidromeError(c, new SubsonicError({ kind: 'failed', code: 50, message: 'x' })).status).toBe(403)
  expect(mapNavidromeError(c, new SubsonicError({ kind: 'failed', code: 70, message: 'x' })).status).toBe(404)
  expect(mapNavidromeError(c, new SubsonicError({ kind: 'unreachable', message: 'x' })).status).toBe(502)
})
``` 
（`mapNavidromeError` 测试可直接构造带 `c.json` 的 Hono context，或用测试 app 路由调用 `mapNavidromeError(c, error)` 断言 status / json）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/auth/navidrome.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`server/auth/navidrome.ts`：
- `requireNavidromeBinding({ config })`：从 `c.get('user')` 取用户；要求 `user.navidromeUsername` 非空且 `user.navidromeApiKeyEnc` 非空；用 `decryptSecret(user.navidromeApiKeyEnc, config.sessionSecret)` 解密；失败或缺失返回 409 `{ error: { code: 'navidrome_not_bound', message: '当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定' } }`；成功 `c.set('navidrome', { username, apiKey })` 并 `await next()`。
- `mapNavidromeError` 按 Global Constraints 映射表返回 JSON；`kind === 'unreachable'` → 502 `navidrome_unreachable`「无法连接 Navidrome 服务」；failed 40/42/43 → 502 `navidrome_auth_failed`「Navidrome 凭据无效，请重新绑定」；50 → 403 `navidrome_forbidden`「Navidrome 账号无权限执行此操作」；70 → 404 `not_found`「内容不存在」；其余 → 502 `navidrome_error`「Navidrome 请求失败」。不输出上游 message。

`server/types.ts` 引入 `NavidromeCredentials` 并加入 `Variables`。现有 `AppEnv` 上其他代码不受影响。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/auth/navidrome.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/auth/navidrome.ts server/types.ts server/auth/navidrome.test.ts
git commit -m "feat(server): 添加 Navidrome 绑定中间件与错误映射"
```

---

### Task 3: 曲库 DTO 与 Subsonic 字段映射

**Files:**
- Create: `server/navidrome/dto.ts`
- Test: `server/navidrome/dto.test.ts`

**Interfaces:**
- Consumes: 无（纯映射）
- Produces（Plan B 会按这些字段做前端类型）：
  - `TrackDto { id; title; artist; artistId?; album; albumId?; coverArt?; duration; track?; discNumber?; year?; genre?; suffix?; bitRate?; size?; contentType?; playCount?; starred: boolean; created? }`
  - `AlbumDto { id; title; artist; artistId?; year?; coverArt?; songCount; duration; playCount; starred: boolean; created?; genre? }`
  - `ArtistDto { id; name; albumCount; coverArt?; imageUrl?; starred: boolean }`
  - `PlaylistDto { id; title; comment?; owner?; public: boolean; songCount; duration; changed?; coverArt? }`
  - `LyricsLineDto { start?: number; end?: number; text: string; translation?: string }`
  - `LyricsDto { synced: boolean; lines: LyricsLineDto[] }`
  - `SearchResultDto { query: string; tracks: TrackDto[]; albums: AlbumDto[]; artists: ArtistDto[]; playlists: PlaylistDto[]; total: number }`
  - `StarredDto { tracks: TrackDto[]; albums: AlbumDto[]; artists: ArtistDto[]; playlists: PlaylistDto[] }`
  - `DiscoverDto { newest: AlbumDto[]; frequent: AlbumDto[]; recent: AlbumDto[]; starred: AlbumDto[]; random: AlbumDto[]; genres: string[] }`
  - `MoodDto { id: string; label: string }`
  - `mapTrack(raw: unknown): TrackDto | null`、`mapAlbum`、`mapArtist`、`mapPlaylist`；列表版 `mapTracks` / `mapAlbums` / `mapArtists` / `mapPlaylists`（过滤无效项）
  - `sortAlbumTracks(tracks: TrackDto[]): TrackDto[]`（按 `discNumber ?? 0`、`track ?? 0` 稳定排序；保持原顺序作为最终 tie-breaker）
  - `mapAlbumDetail(rawAlbum: unknown): { album: AlbumDto; songs: TrackDto[] } | null`
  - `mapArtistDetail(rawArtist: unknown): { artist: ArtistDto; albums: AlbumDto[] } | null`
  - `mapPlaylistDetail(rawPlaylist: unknown): { playlist: PlaylistDto; tracks: TrackDto[] } | null`

- [ ] **Step 1: 写失败测试**

`server/navidrome/dto.test.ts`：
```ts
import { expect, it } from 'vitest'
import { mapAlbum, mapArtist, mapPlaylist, mapTrack, sortAlbumTracks } from './dto'

it('映射 Track，缺失字段安全回退，starred 转 boolean', () => {
  expect(mapTrack({ id: 't1', title: '歌', artist: '人', album: '专', duration: 123, suffix: 'flac', bitRate: 900, size: 12345, starred: '2026-01-01' })).toMatchObject({
    id: 't1', title: '歌', artist: '人', album: '专', duration: 123, suffix: 'flac', bitRate: 900, size: 12345, starred: true,
  })
  expect(mapTrack({ id: '', title: 'x' })).toBeNull()
  expect(mapTrack({ id: 't2' })).toMatchObject({ id: 't2', title: '', artist: '', album: '', duration: 0, starred: false })
})

it('映射 Album / Artist / Playlist 与详情排序', () => {
  expect(mapAlbum({ id: 'a1', name: '专辑', artist: '歌手', songCount: 3, duration: 300, year: 2025 })).toMatchObject({ id: 'a1', title: '专辑', artist: '歌手', songCount: 3, duration: 300, year: 2025, starred: false })
  expect(mapArtist({ id: 'ar1', name: '歌手', albumCount: 2 })).toMatchObject({ id: 'ar1', name: '歌手', albumCount: 2, starred: false })
  expect(mapPlaylist({ id: 'p1', name: '列表', public: true, songCount: 2, duration: 100 })).toMatchObject({ id: 'p1', title: '列表', public: true })
  const sorted = sortAlbumTracks([
    { id: 'b', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 2, starred: false },
    { id: 'a', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 1, starred: false },
    { id: 'c', title: '', artist: '', album: '', duration: 1, discNumber: 2, track: 1, starred: false },
  ] as any)
  expect(sorted.map((t) => t.id)).toEqual(['a', 'b', 'c'])
})
```
另测 `mapTracks` 过滤 null、`mapAlbumDetail` 映射 `song` 数组并排序、`mapArtistDetail` 映射 `album` 数组、`mapPlaylistDetail` 映射 `entry` 数组。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/navidrome/dto.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`server/navidrome/dto.ts`：为 raw 对象写 `record(value): Record<string, unknown> | null` 辅助；字符串读取 `str(v)`（缺失返回 `''`，`id` 为空时映射返回 null）；数字读取 `num(v)`（有限数字否则 0 或省略可选字段）；`starred` 用 `Boolean(raw.starred)`。`created` 保留上游字符串（若为数字则转字符串）。`TrackDto.coverArt` 等只存 coverArt id / URL，不拼接前端地址。映射器不抛错，遇到无效条目返回 `null`，列表函数过滤 `null`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/navidrome/dto.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/navidrome/dto.ts server/navidrome/dto.test.ts
git commit -m "feat(server): 添加 Navidrome DTO 字段映射"
```

---

### Task 4: 全库缓存与分页拉取（CatalogService）

**Files:**
- Create: `server/navidrome/catalog.ts`
- Test: `server/navidrome/catalog.test.ts`

**Interfaces:**
- Consumes: `SubsonicClient`、`TrackDto` / `AlbumDto` / `ArtistDto` / `PlaylistDto` 映射器
- Produces:
  - `CatalogSnapshot { songs: TrackDto[]; albums: AlbumDto[]; artists: ArtistDto[]; playlists: PlaylistDto[] }`
  - `CatalogService`（`constructor({ client, ttlMs?, now?, pageSize? })`，`getLibrary(userId, credentials): Promise<CatalogSnapshot>`，`invalidate(userId): void`）
  - 默认 `ttlMs = 60_000`、`pageSize = 500`

- [ ] **Step 1: 写失败测试**

`server/navidrome/catalog.test.ts` 用 fake client：
```ts
it('search3 空查询分页拉完三种实体，再拉 playlists', async () => {
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (method === 'search3') {
      const songOffset = Number(params.songOffset ?? 0)
      const albumOffset = Number(params.albumOffset ?? 0)
      return {
        status: 'ok',
        searchResult3: {
          song: songOffset === 0 ? [{ id: 't1' }, { id: 't2' }] : songOffset === 2 ? [{ id: 't3' }] : [],
          album: albumOffset === 0 ? [{ id: 'al1' }] : [],
          artist: [{ id: 'ar1' }],
        },
      }
    }
    if (method === 'getPlaylists') return { status: 'ok', playlists: { playlist: [{ id: 'p1' }] } }
    throw new Error('unexpected ' + method)
  })
  const svc = new CatalogService({ client: { request } as any, pageSize: 2 })
  const snap = await svc.getLibrary(1, { username: 'u', apiKey: 'k' })
  expect(snap.songs.map((s) => s.id)).toEqual(['t1', 't2', 't3'])
  expect(snap.albums.map((a) => a.id)).toEqual(['al1'])
  expect(snap.artists.map((a) => a.id)).toEqual(['ar1'])
  expect(snap.playlists.map((p) => p.id)).toEqual(['p1'])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
})

it('同一用户 TTL 内复用缓存；不同用户/失效后重新拉取；并发共享 in-flight', async () => {
  let now = 0; let calls = 0
  const request = vi.fn(async (method: string) => { if (method === 'search3') { calls++; return { status: 'ok', searchResult3: { song: [], album: [], artist: [] } } } return { status: 'ok', playlists: { playlist: [] } } })
  const svc = new CatalogService({ client: { request } as any, now: () => now })
  await Promise.all([svc.getLibrary(1, c), svc.getLibrary(1, c)])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(1)
  now = 61_000
  await svc.getLibrary(1, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
  await svc.getLibrary(2, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(3)
  svc.invalidate(1)
  await svc.getLibrary(1, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(4)
})
```
`c = { username: 'u', apiKey: 'k' }`。另测请求失败后不留下 in-flight / 缓存、之后可重试。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/navidrome/catalog.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`CatalogService` 内部 `Map<number, { expiresAt: number; snapshot: CatalogSnapshot }>` 与 `Map<number, Promise<CatalogSnapshot>>`：
- `getLibrary` 命中未过期缓存直接返回；有 in-flight 返回同一个 Promise；否则创建 `fetchLibrary()`，在 `finally` 中清除 in-flight，成功后写缓存（`expiresAt = now() + ttlMs`）。
- `fetchLibrary`：
  - 循环 `page = 0..MAX_PAGES`（如 1000）调用 `client.request('search3', { query: '', songCount: pageSize, songOffset: songPage * pageSize, albumCount: pageSize, albumOffset: albumPage * pageSize, artistCount: pageSize, artistOffset: artistPage * pageSize }, creds)`，取 `searchResult3.song/album/artist` 映射。每个实体独立维护 offset：返回数量 === pageSize 则继续该实体翻页，否则视为该实体结束；三个实体都结束时退出。用独立 offsets/counts，不要假设三者长度相等。若全部返回 0 且仍有实体未结束需避免死循环（返回 < pageSize 即结束）。
  - `client.request('getPlaylists', {}, creds)` 映射 `playlists.playlist`。
  - 返回 `{ songs, albums, artists, playlists }`。
- `invalidate(userId)` 删除缓存项（in-flight 也删除，允许旧请求结果在下一次 getLibrary 重新拉取；不要写回被失效用户的旧 in-flight 缓存，可在 fetch 完成时检查 generation 或简单不写缓存如果 key 已被删除——测试至少覆盖 invalidate 后重新拉取）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/navidrome/catalog.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/navidrome/catalog.ts server/navidrome/catalog.test.ts
git commit -m "feat(server): 添加按用户隔离的曲库缓存"
```

---

### Task 5: 音乐路由基础与曲库只读接口

**Files:**
- Create: `server/routes/music.ts`
- Modify: `server/app.ts`
- Modify: `server/test/helpers.ts`
- Test: `server/routes/music.test.ts`

**Interfaces:**
- Consumes: `SubsonicClient`、`CatalogService`、`requireAuth`、`requireNavidromeBinding`、`mapNavidromeError`、`mapTracks` / `mapAlbums` / `mapArtists` / `mapPlaylists`、`mapTrack`
- Produces:
  - `MusicRouteDeps { config; userRepo; sessionRepo; fetchImpl?; now?; catalog? }`
  - `createMusicRoutes(deps): Hono<AppEnv>`（内部 `routes.use('*', requireAuth, requireNavidromeBinding)`；在 `app.ts` 中最后 `app.route('/api', createMusicRoutes(...))`，并修改 `app.ts` 的全局 `onError`：`error instanceof SubsonicError` 时返回 `mapNavidromeError(c, error)`，否则保持现有 500）
  - `bindTestNavidrome(db, config, userId = 1, username = 'admin', apiKey = 'nds_test_key')`（测试 helper；用 `encryptSecret` + `UserRepo.setNavidromeBinding`）
  - 接口：
    - `GET /api/library/stats` → `{ songs: number; albums: number; artists: number; playlists: number }`
    - `GET /api/songs?sort=recent|title|duration&order=asc|desc&offset=&limit=&artistId=` → `{ songs: TrackDto[]; total: number; offset: number; limit: number }`
    - `GET /api/albums?sort=newest|recent|frequent|starred|alphabetical|random&offset=&limit=` → `{ albums: AlbumDto[]; offset: number; limit: number }`（调用上游 `getAlbumList2`，`size=limit`、`offset`）
    - `GET /api/artists` → `{ artists: ArtistDto[] }`
    - `GET /api/playlists` → `{ playlists: PlaylistDto[] }`
    - `GET /api/tracks/:id` → `{ track: TrackDto }`

- [ ] **Step 1: 写失败测试**

`server/test/helpers.ts` 添加：
```ts
export function bindTestNavidrome(db: DatabaseSync, config: AppConfig, userId = 1, username = 'admin', apiKey = 'nds_test_key') {
  const apiKeyEnc = encryptSecret(apiKey, config.sessionSecret)
  new UserRepo(db).setNavidromeBinding(userId, { username, apiKeyEnc })
}
```

`server/routes/music.test.ts`：
```ts
it('未绑定 Navidrome 的用户访问音乐接口返回 409 navidrome_not_bound', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/library/stats', { headers: { cookie } })
  expect(res.status).toBe(409)
  expect(await res.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
})

it('stats / songs / artists / playlists 从缓存快照返回，songs 支持排序过滤分页', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/search3')) {
      return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', searchResult3: {
        song: [
          { id: 't1', title: 'B', artist: '甲', artistId: 'ar1', album: 'A1', duration: 10, created: '2026-01-02', starred: true },
          { id: 't2', title: 'A', artist: '乙', artistId: 'ar2', album: 'A2', duration: 30, created: '2026-01-01' },
        ],
        album: [{ id: 'a1', name: 'A1', artist: '甲', songCount: 1, duration: 10 }],
        artist: [{ id: 'ar1', name: '甲', albumCount: 1 }, { id: 'ar2', name: '乙', albumCount: 1 }],
      } } }), { status: 200 })
    }
    if (url.pathname.endsWith('/rest/getPlaylists')) return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', playlists: { playlist: [{ id: 'p1', name: '列表', songCount: 1, duration: 10 }] } } }), { status: 200 })
    if (url.pathname.endsWith('/rest/getSong')) return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', song: { id: 't1', title: 'B', artist: '甲', album: 'A1', duration: 10 } } }), { status: 200 })
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const stats = await (await app.request('/api/library/stats', { headers: { cookie } })).json()
  expect(stats).toEqual({ songs: 2, albums: 1, artists: 2, playlists: 1 })
  const songs = await (await app.request('/api/songs?sort=title&order=asc&limit=1&offset=0', { headers: { cookie } })).json()
  expect(songs).toMatchObject({ total: 2, offset: 0, limit: 1 })
  expect(songs.songs.map((s: any) => s.id)).toEqual(['t2'])
  const filtered = await (await app.request('/api/songs?artistId=ar1', { headers: { cookie } })).json()
  expect(filtered.songs.map((s: any) => s.id)).toEqual(['t1'])
  const track = await (await app.request('/api/tracks/t1', { headers: { cookie } })).json()
  expect(track.track.id).toBe('t1')
})
```
另测 `/api/albums?sort=frequent&limit=5&offset=10` 调用 `getAlbumList2` 参数 `type=frequent&size=5&offset=10`、返回映射结果；非法 sort / limit / offset 返回 400；`/api/auth/login` 在音乐路由挂载后仍可用（验证路由顺序）；未登录访问音乐接口返回 401。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/music.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`server/routes/music.ts`：
- 解析 query 辅助函数（固定范围：`offset` 0–1e9，`limit` 1–500 默认 50，`sort` / `order` 白名单）。
- `GET /songs`：`snapshot = await catalog.getLibrary(user.id, creds)`；`artistId` 过滤 `t.artistId === artistId`；排序：`title` 用 `localeCompare(b, 'zh-Hans-CN')`，`duration` 数值，`recent` 用 `created ?? ''`；`order` 缺省为 `sort === 'recent' ? 'desc' : 'asc'`；`total = list.length`；切片返回。
- `GET /albums`：映射 sort：`newest→newest`、`recent→recent`、`frequent→frequent`、`starred→starred`、`alphabetical→alphabeticalByName`、`random→random`；`client.request('getAlbumList2', { type, size: limit, offset }, creds)`；结果 `albumList2.album` → `mapAlbums`。
- `GET /artists`、`GET /playlists`、`GET /library/stats` 从 snapshot 返回。
- `GET /tracks/:id`：`client.request('getSong', { id }, creds)`，`mapTrack(res.song)`；null 返回 404 `not_found`。
- 错误处理：在 `app.ts` 的全局 `onError` 中，若 `error instanceof SubsonicError` 返回 `mapNavidromeError(c, error)`，否则保持现有 500 JSON（Hono `route()` 不保证子 app 的 `onError` 生效，必须挂在根 app）。
- `app.ts` 在现有 auth/me/admin 路由之后挂载 `app.route('/api', createMusicRoutes(...))`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/music.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/music.ts server/app.ts server/test/helpers.ts server/routes/music.test.ts
git commit -m "feat(server): 添加曲库只读与统计接口"
```

---

### Task 6: 搜索、首页发现与心情接口

**Files:**
- Modify: `server/routes/music.ts`
- Test: `server/routes/musicSearch.test.ts`

**Interfaces:**
- Consumes: `CatalogService`、`SubsonicClient`、DTO 映射器
- Produces:
  - `GET /api/search?q=&type=all|song|album|artist|playlist` → `SearchResultDto`（空 `q` 返回空结果；`type` 默认 `all`；非法 type 400）
  - `GET /api/discover` → `DiscoverDto`（`getAlbumList2` newest / frequent / recent / starred / random 各 20 张 + `getGenres`）
  - `GET /api/moods` → `{ moods: MoodDto[] }`（`foryou` 为你推荐 + 每个曲风 `genre:<value>`）
  - `GET /api/moods/:id` → `{ albums: AlbumDto[] }`（`foryou` 用 `getAlbumList2?type=random&size=12`；`genre:<name>` 用 `type=byGenre&genre=<name>&size=12`；未知 id 404）

- [ ] **Step 1: 写失败测试**

`server/routes/musicSearch.test.ts`（复用 Task 5 的 mock fetch 结构或 helper）：
```ts
it('search 对缓存全库做包含匹配，支持中文和大小写', async () => { /* 缓存含「night sea」「陈屿」等；q=sea 命中 song；q=陈 命中 artist/album/song；type=album 只返回 albums；空 q 返回全空 */ })
it('search 非法 type 返回 400', async () => { /* /api/search?q=x&type=bad → 400 invalid_request */ })
it('discover 调用五种 getAlbumList2 与 getGenres', async () => { /* 断言返回 newest/frequent/recent/starred/random 与 genres；检查某次 url 参数 type=newest&size=20 */ })
it('moods 列出 foryou + 曲风；moods/:id 根据 genre 调 getAlbumList2 byGenre', async () => { /* ...；未知 id → 404 */ })
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/musicSearch.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `GET /search`：`q = c.req.query('q')?.trim() ?? ''`；`type` 白名单；`q === ''` 返回 `{ query: '', tracks: [], albums: [], artists: [], playlists: [], total: 0 }`。`snapshot = catalog.getLibrary(user.id, creds)`。`hit(s) = s.toLowerCase().includes(q.toLowerCase())`；歌曲查 title/artist/album/genre，专辑查 title/artist/genre，歌手查 name，歌单查 title/comment/owner。按 type 过滤；`total` 为返回项计数之和。
- `GET /discover`：并行请求 `getAlbumList2`（`newest`、`frequent`、`recent`、`starred`、`random`，`size: 20`）与 `getGenres`（`{}`）；分别映射；`genres = res.genres.genre.map(g => g.value)`（过滤字符串）。
- `GET /moods`：请求 `getGenres`；`moods = [{ id: 'foryou', label: '为你推荐' }, ...genres.map(g => ({ id: `genre:${g}`, label: g }))]`。
- `GET /moods/:id`：`id === 'foryou'` → `getAlbumList2({ type: 'random', size: 12 })`；以 `genre:` 开头 → `genre = id.slice(6)`，空则 404，调用 `getAlbumList2({ type: 'byGenre', genre, size: 12 })`；其他 404 `not_found`；返回 `{ albums: mapAlbums(...) }`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/musicSearch.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/music.ts server/routes/musicSearch.test.ts
git commit -m "feat(server): 添加搜索、发现与心情接口"
```

---

### Task 7: 专辑 / 歌手 / 歌单详情与歌词接口

**Files:**
- Modify: `server/routes/music.ts`
- Test: `server/routes/musicDetail.test.ts`

**Interfaces:**
- Consumes: `SubsonicClient`、`CatalogService`、`mapAlbumDetail` / `mapArtistDetail` / `mapPlaylistDetail`、`parseLyrics`
- Produces:
  - `GET /api/albums/:id` → `{ album: AlbumDto; songs: TrackDto[] }`
  - `GET /api/artists/:id` → `{ artist: ArtistDto; albums: AlbumDto[]; songs: TrackDto[] }`
  - `GET /api/playlists/:id` → `{ playlist: PlaylistDto; tracks: TrackDto[] }`
  - `GET /api/tracks/:id/lyrics` → `LyricsDto`（`{ synced: boolean; lines: LyricsLineDto[] }`）

- [ ] **Step 1: 写失败测试**

`server/routes/musicDetail.test.ts`：
```ts
it('album 详情映射 song 并按 disc/track 排序', async () => { /* getAlbum 返回含 album.song 两首乱序；断言排序 */ })
it('artist 详情返回 albums，并用缓存快照聚合该歌手歌曲', async () => { /* getArtist 返回 album；search3 缓存含 artistId 匹配歌曲 */ })
it('playlist 详情映射 entry 数组', async () => { /* getPlaylist 返回 entry[2]；断言 tracks */ })
it('lyrics 优先 getLyricsBySongId，解析 start 与 translation', async () => {
  // getLyricsBySongId → structuredLyrics[0] = { synced: true, line: [{ start: 0.5, value: '第一句', translation: 'one' }, { start: 2, value: '第二句' }] }
  // 断言 lines[0] = { start: 0.5, text: '第一句', translation: 'one' }，synced true
})
it('无同步歌词时回退 getLyrics，最终无歌词返回空数组', async () => {
  // getLyricsBySongId 返回空 structuredLyrics；getSong 返回 title/artist；getLyrics 返回 { lyrics: { value: 'a\n\nb' } }
  // 断言 lines = [{ text:'a' }, { text:'b' }], synced false
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/musicDetail.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `GET /albums/:id`：`client.request('getAlbum', { id }, creds)` → `mapAlbumDetail(res.album)`；null 404 `not_found`；返回 `{ album, songs }`。
- `GET /artists/:id`：`client.request('getArtist', { id }, creds)` → `mapArtistDetail(res.artist)`；同时 `snapshot = await catalog.getLibrary(...)`，`songs = snapshot.songs.filter(s => s.artistId === id)`（保持顺序）；返回 `{ artist, albums, songs }`；找不到 404。
- `GET /playlists/:id`：`client.request('getPlaylist', { id }, creds)` → `mapPlaylistDetail(res.playlist)`；返回 `{ playlist, tracks }`；找不到 404。
- 歌词解析辅助（可在 `music.ts` 或 `dto.ts` 导出 `parseLyricsBySongId(raw): LyricsDto | null` / `splitPlainLyrics`）：
  - 从 `lyricsList.structuredLyrics` 选一个有非空 `line` 的条目（优先第一个）；`lines = line.map(...)`：文本取 `value`（或 `text`），`start`/`end` 仅当有限数字时保留，`translation` 仅当 `typeof === 'string' && length > 0`。`synced = Boolean(entry.synced)`；若 `synced` 但行无 start 仍保持原值。无有效行返回 null。
  - `GET /tracks/:id/lyrics`：先 `getLyricsBySongId({ id })`；有结果返回。否则 `getSong({ id })` 取 title/artist（若失败让错误映射处理）；调用 `getLyrics({ artist, title })`；解析 `lyrics`：若对象取 `value`；若 `value` 为字符串，按换行分割、trim、过滤空行，返回 `{ synced: false, lines: [{ text }...] }`；若没有返回 `{ synced: false, lines: [] }`。
  - 注意 `getLyrics` 的上游失败（如 70）是否应作为空态而不是报错？在本任务中「无歌词」返回空态；如果 `getLyrics` 抛出 SubsonicError code 70，可视为无歌词返回空；其他错误继续抛出。该行为写入实现并在测试中覆盖。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/musicDetail.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/music.ts server/navidrome/dto.ts server/routes/musicDetail.test.ts
git commit -m "feat(server): 添加详情与歌词接口"
```

---

### Task 8: 封面与音频流代理（Range）

**Files:**
- Modify: `server/routes/music.ts`
- Test: `server/routes/musicMedia.test.ts`

**Interfaces:**
- Consumes: `SubsonicClient.raw`、`SubsonicError`
- Produces:
  - `GET /api/cover/:coverArtId?size=` → 二进制图片；`size` 默认 512、范围 32–2048；成功带 `Content-Type`、`Content-Length`、`Cache-Control: private, max-age=86400`；上游 429 返回 429 + `Retry-After`；上游 404 → 404 `not_found`；其他失败 → 502 `navidrome_error`
  - `GET /api/tracks/:id/audio` → 代理原文件 `download`；透传 `Range` / `If-Range`，返回上游状态（200 / 206 / 416）与 `Content-Type`、`Content-Length`、`Content-Range`、`Accept-Ranges`、`ETag`、`Last-Modified`

- [ ] **Step 1: 写失败测试**

`server/routes/musicMedia.test.ts`：
```ts
it('audio 转发 Range 并原样返回 206 与 Content-Range', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/download')
    expect(url.searchParams.get('id')).toBe('t1')
    expect(new Headers(init?.headers).get('range')).toBe('bytes=100-199')
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 206,
      headers: { 'content-type': 'audio/flac', 'content-range': 'bytes 100-199/1000', 'accept-ranges': 'bytes', 'content-length': '3' },
    })
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const res = await app.request('/api/tracks/t1/audio', { headers: { cookie, range: 'bytes=100-199' } })
  expect(res.status).toBe(206)
  expect(res.headers.get('content-range')).toBe('bytes 100-199/1000')
  expect(res.headers.get('accept-ranges')).toBe('bytes')
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
})

it('audio 无 Range 返回 200；上游 416 原样透传', async () => { /* ... */ })
it('cover 传 size 并设置私有缓存；size 非法返回 400；429 透传 Retry-After', async () => { /* ... */ })
```
注意测试 mock 的 fetch 收到 URL `https://music.example.com/rest/download?...`（`baseUrl` 无子路径），Headers 大小写不敏感读取。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/musicMedia.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- 音频路由：
  - 取 `range = c.req.header('range')`、`ifRange = c.req.header('if-range')`，构造 `headers: Headers`，有则设置小写/原样值（fetch headers 不区分大小写）。
  - `const upstream = await client.raw('download', { id }, creds, { headers })`；
  - `if (upstream.status === 416) return new Response(upstream.body, { status: 416, headers: copySelected(upstream, ['content-range', 'accept-ranges']) })`
  - `if (!upstream.ok && upstream.status !== 416)`：404 → JSON 404 `not_found`；429 → 429 `rate_limited` + retry-after（如有）；其他 → 502 `navidrome_error`；成功：`new Response(upstream.body, { status: upstream.status, headers: copySelected(...) })`，其中 copy 列表为 `content-type`, `content-length`, `content-range`, `accept-ranges`, `etag`, `last-modified`，并设置 `Cache-Control: private, max-age=0`（或不设；计划保持一致：`Cache-Control: private, max-age=0`）。
  - 不能先 `await upstream.arrayBuffer()`。
- 封面路由：
  - `sizeRaw = c.req.query('size')`；缺省 512；必须 `/^\d+$/` 且 32–2048 否则 400 `invalid_request`。
  - `client.raw('getCoverArt', { id: c.req.param('coverArtId'), size }, creds, { signal: AbortSignal.timeout(5000) })`
  - 429 → `c.header('Retry-After', upstream.headers.get('retry-after') ?? '5')`，返回 429 `{ error: { code: 'rate_limited', message: '封面请求过于频繁，请稍后重试' } }`；404 → 404 JSON；其他非 2xx → 502 JSON；成功：复制 `content-type`、`content-length`，设置 `Cache-Control: private, max-age=86400`，`new Response(upstream.body, { status: 200, headers })`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/musicMedia.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/music.ts server/routes/musicMedia.test.ts
git commit -m "feat(server): 添加封面与音频流代理"
```

---

### Task 9: 喜欢 / 收藏与播放上报

**Files:**
- Modify: `server/routes/music.ts`
- Test: `server/routes/musicState.test.ts`

**Interfaces:**
- Consumes: `SubsonicClient`、`CatalogService.invalidate`、DTO 映射
- Produces:
  - `PUT /api/star` body `{ id: string; type: 'song' | 'album' | 'artist' | 'playlist'; starred: boolean }` → `{ ok: true; starred: boolean }`；上游 `star` / `unstar`，对应参数 `id` / `albumId` / `artistId` / `playlistId`；成功后 `catalog.invalidate(user.id)`（不返回 500 若用户无缓存）
  - `GET /api/starred` → `StarredDto`
  - `POST /api/scrobble` body `{ submissions: { id: string; time?: number; submission?: boolean }[] }` → `{ ok: true; count: number }`；最多 100 条，`time` 默认 `now()`（毫秒），`submission` 默认 `true`；按顺序对每条调用上游 `scrobble`

- [ ] **Step 1: 写失败测试**

`server/routes/musicState.test.ts`：
```ts
it('star 按 type 映射上游参数并支持 unstar', async () => { /* PUT {id:'x', type:'album', starred:true} → getAlbumList? no: url rest/star, albumId=x, 无 id；starred:false → rest/unstar */ })
it('star 非法 body 返回 400 且不调用上游', async () => { /* type='bad' / id 空 → 400 */ })
it('starred 映射 getStarred2 的 song/album/artist/playlist', async () => { /* ... */ })
it('scrobble 批量转发，默认 time/submission，超过 100 条返回 400', async () => {
  // POST { submissions: [{ id:'t1' }, { id:'t2', time: 123, submission: false }] }
  // 断言两次上游 rest/scrobble：第一次 time 为 now()（注入 now=1000 → 1000）、submission=true；第二次 time=123、submission=false
})
```
另测未登录 401 / 未绑定 409（可复用现有 middleware 行为，至少一条）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/musicState.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- 解析 body 用严格校验函数；`type` 白名单；`starred` 必须 boolean；`scrobble` body 必须对象且 `submissions` 为 1–100 个对象的数组，每项 `id` 非空字符串、`time` 有限数字或省略、`submission` boolean 或省略。任何不合法返回 400 `invalid_request`，不得先发上游请求。
- `PUT /star`：params 按 type；`await client.request(starred ? 'star' : 'unstar', params, creds)`；`catalog.invalidate(user.id)`；返回 `{ ok: true, starred }`。
- `GET /starred`：`const res = await client.request('getStarred2', {}, creds)`；从 `res.starred2` 取 `song`/`album`/`artist`/`playlist`，映射后返回 `{ tracks, albums, artists, playlists }`。
- `POST /scrobble`：按顺序 `for (const item of submissions) await client.request('scrobble', { id: item.id, time: item.time ?? now(), submission: item.submission ?? true }, creds)`；返回 `{ ok: true, count: submissions.length }`。`now = deps.now ?? (() => Date.now())`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/musicState.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/music.ts server/routes/musicState.test.ts
git commit -m "feat(server): 添加收藏与播放上报接口"
```

---

### Task 10: 多用户隔离集成测试、文档与整体验证

**Files:**
- Create: `server/routes/musicIntegration.test.ts`
- Modify: `README.md`
- Test: full suite

**Interfaces:**
- Consumes: 前序全部任务
- Produces:
  - 集成测试证明每个用户的音乐请求使用自己的 Navidrome 凭据、缓存隔离、管理员不能借用他人凭据
  - README「Navidrome 曲库与播放接口」小节

- [ ] **Step 1: 写集成测试**

`server/routes/musicIntegration.test.ts`：
- 用 `makeTestApp({}, { fetchImpl })`，绑定 admin（`nds_admin`）并创建第二个成员（通过 `POST /api/admin/users` 或 UserRepo + `bindTestNavidrome`，用户名 `xiaoman`，key `nds_xiaoman`）。
- mock fetch 记录每次请求的 `u` 与 `apiKey` 并按 key 返回不同曲库（如 admin 的 search3 一首歌 `admin-song`，成员一首歌 `member-song`）；分别登录两个用户请求 `/api/library/stats` 和 `/api/songs`，断言各自看到的歌曲不同且每次上游请求的 `apiKey` 对应各自 key；断言含 `admin` 凭据的请求没有用于成员请求。
- 验证未绑定用户访问音乐接口 → 409；Subsonic code 70 → 404、43 → 502 `navidrome_auth_failed`、50 → 403；网络异常 → 502 `navidrome_unreachable`；登录、/api/me、/api/auth/session 在挂载音乐路由后仍正常（路由顺序回归）。
- 确认响应 JSON 不包含 `nds_`。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/musicIntegration.test.ts`
Expected: FAIL（测试文件尚未实现，按 TDD 先写断言；实际上若前面的实现已满足则可能直接通过——该步骤用于锁定跨任务契约，若通过则记录为已验证）。

- [ ] **Step 3: 更新 README**

在 README 增加「Navidrome 曲库与播放接口（BFF）」小节：
- 说明音乐接口需要登录且该应用账号已绑定 Navidrome 凭据（未绑定返回 409）；管理员不能访问其他成员的凭据或曲库。
- 列出本计划实现的接口路径（stats、songs、albums、artists、playlists、search、discover、moods、tracks、lyrics、cover、audio、star、starred、scrobble），并注明音频代理原文件支持 Range、搜索为 BFF 缓存全库的「包含」匹配、封面/音频使用稳定同源 URL。
- 注明：本阶段前端仍使用占位曲库，下一步前端计划会接入这些接口；转码、歌单写、播放队列同步、相似歌曲尚未实现。

- [ ] **Step 4: 全量验证**

Run:
```bash
npm test
npm run typecheck
npm run build
```
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add server/routes/musicIntegration.test.ts README.md
git commit -m "test(server): 添加多用户曲库隔离集成测试与接口文档"
```

---

## 后续计划（不在本计划内）

- 前端接入：替换 `src/data/catalog.ts` / `src/data/media.ts`，新增音乐 API/曲库 store，改造首页、音乐库、搜索、歌单/专辑详情、正在播放、歌词页、播放器（音频 URL、喜欢/播放上报）、离线下载（`shiyin-media-v1` 匹配 `/api/tracks/*/audio`）与 Service Worker。
- 歌单写操作、相似歌曲、播放队列跨设备同步、歌词翻译、显式转码。
