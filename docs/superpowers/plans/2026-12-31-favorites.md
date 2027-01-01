# 我的收藏 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 NSH 客户端新增与「音乐库」同级的「我的收藏」页签，展示收藏的专辑，以及「单独喜欢的歌 + 收藏专辑下的全部歌曲」去重后的歌曲列表。

**Architecture:** 纯前端派生。新增纯函数 `deriveFavorites`（`app/state/favorites.ts`）把曲库快照 `library()` 与收藏状态信号 `liked()` / `likedCollections()` 合并成视图数据；新增 `FavoritesScreen` 渲染专辑网格与曲目列表，并接入顶部页签 / 桌面侧栏 / 路由。不改 BFF，不改 Navidrome star 数据。

**Tech Stack:** NSH（TSX + 信号式响应）、`nsh/test` 无头测试、`nsh check` 类型检查。

**Spec:** `docs/superpowers/specs/2026-12-31-favorites-design.md`

## Global Constraints

- 采用视图规则：收藏专辑不写入单曲「喜欢」状态，只影响收藏页展示与播放。
- 只展示歌曲和专辑；收藏的歌手、歌单不进这个页面。
- 不做收藏页内的单曲移除；取消收藏专辑后由该专辑带入的歌消失，单独喜欢过的保留。
- 不新增后端接口，不改 `server/`。
- 页签与侧栏顺序：首页 / 音乐库 / 我的收藏 / 搜索。
- 固定文案：页签与页标题「我的收藏」；分区标题「收藏的专辑」「歌曲」；专辑带入歌曲副标题 `来自专辑《<专辑名>》`；播放来源标签「来自我的收藏」；空状态标题「还没有收藏」、按钮「去音乐库」。
- 所有命令在仓库根目录运行。

## Review Focus

- 曲库里找不到的已喜欢歌曲 id（快照过期 / 删除）→ 跳过，不崩溃、不渲染空行。
- 同一首歌既单独喜欢又在收藏专辑里 → 只出现一次，按单独喜欢展示（无「来自专辑」标记），取消收藏专辑后保留。
- 收藏的专辑在曲库快照里找不到 → 跳过该专辑，不崩溃。
- 收藏页打开时曲库加载失败 → 显示「加载失败」与重试，而不是误显示空状态。
- 从收藏页进入专辑详情取消收藏后返回 → 专辑卡片与带入歌曲立即消失，单独喜欢的歌仍在。

---

### Task 1: 收藏派生逻辑

**Files:**
- Create: `app/state/favorites.ts`
- Test: `app/unit.test.ts`（追加）

**Interfaces:**
- Consumes: `Track`、`Album`（`app/api/types.ts`，`Track.albumId?: string`、`Track.track?: number`、`Track.discNumber?: number`）
- Produces:
  - `interface FavoriteTrack { track: Track; fromAlbum?: Album }`
  - `interface FavoritesView { albums: Album[]; tracks: FavoriteTrack[] }`
  - `function deriveFavorites(songs: Track[], albums: Album[], likedSongIds: string[], likedCollectionKeys: string[]): FavoritesView`

- [ ] **Step 1: 写失败测试**

在 `app/unit.test.ts` 追加（文件顶部补 `import { deriveFavorites } from "./state/favorites";` 与 `import { ALBUMS, TRACKS } from "./testFixtures";`）：

```ts
test("deriveFavorites: album favorites expand all songs in album order", () => {
  const view = deriveFavorites(TRACKS.slice().reverse(), ALBUMS, [], ["album:al1"]);
  expect(view.albums.map((a) => a.id)).toEqual(["al1"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t1", "t3"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual(["al1", "al1"]);
});

test("deriveFavorites: explicit likes first, dedupe album songs and skip unknown ids", () => {
  const view = deriveFavorites(TRACKS, ALBUMS, ["t3", "t2", "missing"], ["album:al1", "playlist:pl1"]);
  expect(view.albums.map((a) => a.id)).toEqual(["al1"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t3", "t2", "t1"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual([undefined, undefined, "al1"]);
});

test("deriveFavorites: favorite albums sort by title and unknown albums are skipped", () => {
  const albums = [
    { ...ALBUMS[0], id: "b", title: "B Album" },
    { ...ALBUMS[1], id: "a", title: "A Album" },
  ];
  const songs = [
    { ...TRACKS[0], albumId: "a" },
    { ...TRACKS[1], albumId: "b" },
  ];
  const view = deriveFavorites(songs, albums, [], ["album:b", "album:a", "album:missing"]);
  expect(view.albums.map((a) => a.id)).toEqual(["a", "b"]);
  expect(view.tracks.map((f) => f.track.id)).toEqual(["t1", "t2"]);
  expect(view.tracks.map((f) => f.fromAlbum?.id)).toEqual(["a", "b"]);
});

test("deriveFavorites: nothing starred yields empty view", () => {
  expect(deriveFavorites(TRACKS, ALBUMS, [], [])).toEqual({ albums: [], tracks: [] });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `nsh test`
Expected: FAIL —— `Cannot find module './state/favorites'`（或 `deriveFavorites is not a function`）

- [ ] **Step 3: 实现 `app/state/favorites.ts`**

```ts
import type { Album, Track } from "../api/types";

export interface FavoriteTrack {
  track: Track;
  /** 仅因所在专辑被收藏而出现时记录来源专辑；单独喜欢的歌为 undefined */
  fromAlbum?: Album;
}

export interface FavoritesView {
  albums: Album[];
  tracks: FavoriteTrack[];
}

export function deriveFavorites(
  songs: Track[],
  albums: Album[],
  likedSongIds: string[],
  likedCollectionKeys: string[],
): FavoritesView
```

实现要点：
- 收藏专辑 id = `likedCollectionKeys` 中以 `album:` 开头的键去掉前缀；`albums` 中按 id 命中者保留，按 `title.localeCompare(b.title, "zh-Hans-CN")` 排序。
- 歌曲：先按 `likedSongIds` 顺序取 `songs` 中对应歌曲（找不到跳过，`fromAlbum` 不设），记入 `seen` 集合；再按排序后的收藏专辑顺序，取 `songs` 中 `albumId === album.id` 的歌，按 `(discNumber ?? 0)` 再按 `(track ?? 0)` 升序，跳过已在 `seen` 中的 id，`fromAlbum` 设为该专辑。

- [ ] **Step 4: 运行测试确认通过**

Run: `nsh test`
Expected: PASS（新增 4 个 `deriveFavorites` 用例通过，其余用例不变）

- [ ] **Step 5: Commit**

```bash
git add app/state/favorites.ts app/unit.test.ts
git commit -m "feat(app): 收藏页派生逻辑：单独喜欢与收藏专辑歌曲去重合并"
```

---

### Task 2: 收藏页骨架与导航接入

**Files:**
- Create: `app/screens/FavoritesScreen.tsx`
- Modify: `app/nav.ts`、`app/App.tsx`、`app/components/TabBar.tsx`、`app/components/DesktopSidebar.tsx`
- Test: `app/flows.test.tsx`（追加）、`app/desktop.test.tsx`（在既有侧栏用例中追加）

**Interfaces:**
- Consumes: `deriveFavorites`（Task 1）、`library()`、`loadLibrary(force?: boolean)`（`app/state/catalog.ts`）、`liked`、`likedCollections`（`app/state/player.ts`）、`Dock`（`app/components/Dock.tsx`）、`EmptyState`（`app/components/ui.tsx`）、`eyebrowStyle`（`app/components/forms.tsx`）、`topPadding` / `mobileGutter` / `isDesktop` / `isWideMobile`（`app/state/layout.ts`）、`openLibrary`（`app/nav.ts`）
- Produces:
  - `nav.ts`：`TabName` 增加 `"favorites"`；`Route` 增加 `{ name: "favorites" }`；导出 `FAVORITES_ROUTE`；`TAB_ROUTES.favorites = FAVORITES_ROUTE`
  - `FavoritesScreen` 组件（`testID`：空状态 `favorites-empty`）

- [ ] **Step 1: 写失败测试**

在 `app/flows.test.tsx` 追加：

```tsx
test("favorites: tab opens the favorites page with an empty state and library navigation", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-favorites");
  await app.waitFor("id:favorites-empty");
  expect(app.texts()).toContain("还没有收藏");
  expect(app.accessibility("id:tab-favorites")?.selected).toBe(true);
  await app.press("text:去音乐库");
  await app.waitFor("id:lib-tab-all");
});

test("favorites: library load failure shows an error with retry instead of the empty state", async () => {
  const { app } = await openApp({
    server: { failure: { match: "/api/songs", status: 500, code: "upstream_error", message: "曲库暂时不可用" } },
  });
  await signIn(app);
  await app.press("id:tab-favorites");
  await app.waitFor("text:加载失败");
  expect(app.texts()).toContain("曲库暂时不可用");
  expect(app.shows("id:favorites-empty")).toBe(false);
});
```

在 `app/desktop.test.tsx` 的 `desktop sidebar: navigation, playlist, profile and theme toggle` 用例中，紧跟「主导航」断言之后追加（使用该文件已有的 `nodeOf` 辅助）：

```tsx
  // 我的收藏在侧栏中位于音乐库之后
  const navY = (id: string): number => nodeOf(app, id)?.frame.y ?? Number.NaN;
  expect(navY("side-nav-library") < navY("side-nav-favorites")).toBe(true);
  expect(navY("side-nav-favorites") < navY("side-nav-search")).toBe(true);
  await app.press("id:side-nav-favorites");
  await app.waitFor("id:favorites-empty");
  expect(app.accessibility("id:side-nav-favorites")?.selected).toBe(true);
  await app.press("id:side-nav-library");
  await app.waitFor("id:lib-tab-all");
```

- [ ] **Step 2: 运行测试确认失败**

Run: `nsh test`
Expected: FAIL —— 找不到 `tab-favorites` / `side-nav-favorites`

- [ ] **Step 3: 接入路由与导航**

- `app/nav.ts`：`TabName` 加 `"favorites"`；`Route` 加 `| { name: "favorites" }`；`export const FAVORITES_ROUTE: Route = { name: "favorites" };`；`TAB_ROUTES` 加 `favorites: FAVORITES_ROUTE`。
- `app/App.tsx`：`renderRoute` 加 `case "favorites": return <FavoritesScreen />;` 并 import。
- `app/components/TabBar.tsx`：`TABS` 在 `library` 之后加 `{ id: "favorites", label: "我的收藏", icon: "heart" }`。
- `app/components/DesktopSidebar.tsx`：`NAV_ITEMS` 在 `library` 之后加 `{ id: "favorites", label: "我的收藏", icon: "heart" }`；`isActive` 在 `search` 兜底分支之前加 `if (id === "favorites") return r.name === "favorites";`。

- [ ] **Step 4: 实现 `FavoritesScreen` 骨架（`app/screens/FavoritesScreen.tsx`）**

- `const view = computed<FavoritesView>(() => deriveFavorites(library().songs, library().albums, liked(), likedCollections()));`
- 挂载时若 `!library().loaded` 调用 `loadLibrary().catch(() => {})`（用 `kick`，与 `LibraryScreen` 一致）。
- 结构：`NavPage headerVisible={false}` → 带 `backgroundImage: t().glow` 的容器 → `Scroll`（内边距同 `LibraryScreen`：`paddingHorizontal: isDesktop() ? 36 : mobileGutter()`，`paddingTop: topPadding(isDesktop() || isWideMobile() ? 28 : Math.max(safeArea().top, 10) + 4)`）→ 页头（`eyebrowStyle()` 文本 `FAVORITES`、衬线标题「我的收藏」、计数副标题 `${view().albums.length} 张专辑 · ${view().tracks.length} 首歌曲`）。
- 状态：`library().error` 非空 → `EmptyState title="加载失败" message={error} actionLabel="重试" onAction={() => void loadLibrary(true).catch(() => {})}`；`library().loading && !library().loaded` → 文本「正在加载收藏…」；`view().albums.length === 0 && view().tracks.length === 0`（且非加载/非错误）→ `EmptyState testID="favorites-empty" title="还没有收藏" message="在歌曲或专辑上点收藏，它们会出现在这里。" actionLabel="去音乐库" onAction={openLibrary}`。
- 底部 `<Dock active="favorites" />`。

- [ ] **Step 5: 运行测试确认通过**

Run: `nsh test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add app/nav.ts app/App.tsx app/components/TabBar.tsx app/components/DesktopSidebar.tsx app/screens/FavoritesScreen.tsx app/flows.test.tsx app/desktop.test.tsx
git commit -m "feat(app): 我的收藏页签与空状态页面"
```

---

### Task 3: 专辑与歌曲分区渲染、播放

**Files:**
- Modify: `app/screens/FavoritesScreen.tsx`、`app/components/TrackRow.tsx`
- Test: `app/flows.test.tsx`（追加）

**Interfaces:**
- Consumes: `AlbumGrid` / `AlbumCard`（`app/components/AlbumCard.tsx`）、`TrackRow`（新增可选 prop `subtitle?: string`）、`SectionTitle`（`app/components/ui.tsx`）、`playTracks(tracks: Track[], startIndex: number, label: string)`（`app/state/player.ts`）、`toggleLike` / `toggleCollectionLike`（收藏页通过 TrackRow / 专辑详情触发）
- Produces: `TrackRow` props 增加 `subtitle?: string`，提供时替代默认的 `${artist} · ${album}` 副标题

- [ ] **Step 1: 写失败测试**

在 `app/flows.test.tsx` 追加：

```tsx
test("favorites: starred album expands its songs, dedupes explicit likes and unfavoriting removes derived songs", async () => {
  const { app, server } = await openApp();
  server.state.starred.album = ["al1"];
  server.state.starred.song = ["t2"];
  await signIn(app);
  await app.press("id:tab-favorites");
  await app.waitFor("id:fav-album-al1");

  // 专辑区只有收藏的专辑
  expect(app.shows("id:fav-album-al2")).toBe(false);

  // 歌曲区：单独喜欢的 t2 在前，专辑带入的 t1、t3 按曲序在后；t1 只出现一次且不是单独喜欢
  expect(app.shows("id:track-t2")).toBe(true);
  expect(app.shows("id:track-t1")).toBe(true);
  expect(app.shows("id:track-t3")).toBe(true);
  expect(app.texts().filter((s) => s === "夜行列车").length).toBe(1);
  expect(app.texts()).toContain("来自专辑《夜色温柔》");
  expect(app.accessibility("id:track-like-t1")?.pressed).toBe("false");

  // 播放：以收藏歌曲列表为队列
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  expect(audioOpens(app).some((src) => src.includes("/api/tracks/t1/audio?st=" + TOKEN))).toBe(true);
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { sourceLabel?: string; index?: number; queue?: string[] };
    return (
      p.sourceLabel === "来自我的收藏" &&
      p.index === 1 &&
      JSON.stringify(p.queue) === JSON.stringify(["t2", "t1", "t3"])
    );
  });
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");
  expect(app.texts()).toContain("来自我的收藏");
  await app.press("id:np-close");
  await app.waitFor("id:track-like-t1");

  // 专辑带入的歌点心形变为单独喜欢
  await app.press("id:track-like-t1");
  await waitStored(app, "shiyin-liked", (v) => Array.isArray(v) && v.includes("t1"));

  // 进入专辑取消收藏后返回：带入的 t3 消失，单独喜欢的 t1、t2 保留
  await app.press("id:fav-album-al1");
  await app.waitFor("id:collection-like");
  await app.press("id:collection-like");
  await app.waitFor("text:已取消收藏");
  await app.press("id:collection-back");
  await app.waitFor("id:track-t2");
  expect(app.shows("id:fav-album-al1")).toBe(false);
  expect(app.shows("id:track-t3")).toBe(false);
  expect(app.shows("id:track-t1")).toBe(true);
  expect(app.texts()).not.toContain("来自专辑《夜色温柔》");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `nsh test`
Expected: FAIL —— `fav-album-al1` / `track-t1` 未渲染

- [ ] **Step 3: 实现**

`app/components/TrackRow.tsx`：props 增加 `subtitle?: string`；副标题 `<Highlight text={props.subtitle ?? `${props.track.artist} · ${props.track.album}`} query={props.query} />`。

`app/screens/FavoritesScreen.tsx` 内容区（有内容时）：
- 专辑区：`SectionTitle title="收藏的专辑" en="Albums"`，下方 `<AlbumGrid>` 内 `<Each of={view().albums} key={(a) => a.id}>{(a) => <AlbumCard album={a()} testID={`fav-album-${a().id}`} />}</Each>`。
- 歌曲区：`SectionTitle title="歌曲" en="Songs"`，下方 `<Each of={view().tracks} key={(f) => f().track.id}>{(f) => <TrackRow track={f().track} subtitle={f().fromAlbum ? `来自专辑《${f().fromAlbum.title}》` : undefined} likeButton divider onPlay={onPlay} />}</Each>`。
- `onPlay(track)`：`const list = view().tracks.map((f) => f.track); const idx = list.findIndex((tr) => tr.id === track.id); playTracks(list, Math.max(0, idx), "来自我的收藏");`

- [ ] **Step 4: 运行测试确认通过**

Run: `nsh test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add app/screens/FavoritesScreen.tsx app/components/TrackRow.tsx app/flows.test.tsx
git commit -m "feat(app): 我的收藏展示收藏专辑与歌曲列表并支持播放"
```

---

### Task 4: 文档与全量验证

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 更新 README**

- 「NSH 原生客户端 → 范围」一行补上「我的收藏」。
- 「NSH 原生客户端 → 测试」一段补上收藏页流程用例（收藏专辑带入歌曲、去重、取消收藏专辑后移除、单独喜欢保留、空状态）。

- [ ] **Step 2: 全量验证**

Run: `nsh check`
Expected: 无类型错误

Run: `nsh test`
Expected: 全部用例通过

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: 补充我的收藏功能与测试说明"
```
