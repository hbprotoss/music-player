# 歌词页拖动歌词 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 歌词页支持手指/鼠标拖动歌词列表浏览；拖动、滚轮、惯性滚动时暂停自动跟随，松手约 3 秒无操作后平滑滚回当前播放行。

**Architecture:** 保留 NSH 原生 `Scroll` 处理触摸滚动、惯性与滚轮，只补桌面端鼠标拖动（responder 手势 + `scrollTo({ animated: false })`）。用 `followPaused` 信号与 3 秒定时器统一管理暂停/恢复，自动滚动 effect 只在当前行或目标位置真正变化时滚动。

**Tech Stack:** NSH（TSX + 信号式响应）、TypeScript、`nsh test` 无头端到端测试。

**Spec:** `docs/superpowers/specs/2026-12-31-app-lyrics-drag-design.md`

## Global Constraints

- 恢复等待时间固定 `3000` 毫秒（模块常量 `FOLLOW_RESUME_DELAY`）。
- 桌面鼠标拖动仅在 `pointerType === "mouse"` 且纵向移动超过 4px 时接管；触摸拖动仍由原生 `Scroll` 处理。
- `reduceMotion()` 开启时恢复跟随的滚动不做动画。
- 不替换 `Scroll`，不改歌词行点击跳转、译文开关、进度条、返回等既有交互。
- 不自动提交代码（用户未要求提交）。

## Review Focus

- 暂停期间当前行随播放变化：自动滚动 effect 必须跳过，不能把用户浏览的位置拉回。
- 3 秒后恢复跟随：必须真正滚回当前行，即使当前行索引和暂停前相同（恢复时清空去重键）。
- 暂停后点击任意歌词行：立即跳转该句并恢复跟随。
- 桌面鼠标拖动：从歌词行上按下拖动时，行本身的 `onPress` 不能被误触发为跳转（移动超过阈值后 responder 接管，press 应取消）。
- 鼠标拖到内容顶端/底端之外：偏移不能为负，滚动由 `Scroll` 夹在内容范围内。

---

### Task 1: 自动跟随暂停/恢复与自动滚动去重（触摸与滚轮事件）

**Files:**
- Modify: `app/screens/LyricsScreen.tsx`
- Test: `app/flows.test.tsx`

**Interfaces:**
- Consumes: 现有 `scroller`、`layouts`、`boxH`、`lines`、`activeIndex`、`repeatSeek`。
- Produces:
  - 模块常量 `const FOLLOW_RESUME_DELAY = 3000;`
  - `LyricsScreen` 内信号 `followPaused`（`Signal<boolean>`）、`scrollY`（`Signal<number>`）
  - 辅助函数 `clearFollowTimer(): void`、`pauseFollow(): void`、`resumeFollow(): void`
  - 桌面与手机两处 `Scroll` 共用 `onScroll`（写 `scrollY`）、`onScrollDragStart` / `onScrollDragEnd` / `onMomentumStart` / `onMomentumEnd` / `onWheel`（调用 `pauseFollow`）

- [ ] **Step 1: 写失败测试**

在 `app/flows.test.tsx` 的「歌词」分组末尾新增测试。先导入 `LayoutTreeNode` 类型（`import { expect, open, test, type App, type LayoutTreeNode, type Platform, type StubRequest, type StubResponse } from "nsh/test";`），并添加本地辅助：

```ts
function lyricY(app: App, index: number): number {
  const find = (nodes: LayoutTreeNode[]): LayoutTreeNode | undefined => {
    for (const node of nodes) {
      if (node.testID === `lyric-line-${index}`) return node;
      const inner = find(node.children);
      if (inner) return inner;
    }
    return undefined;
  };
  return find(app.layoutTree() as LayoutTreeNode[])?.frame.y ?? Number.NaN;
}
```

测试内容：

```ts
test("lyrics: dragging the lyric list pauses auto-follow and resumes after a few seconds", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-lyrics");
  await app.press("id:np-lyrics");
  await app.waitFor("id:lyric-line-0");

  const startY = lyricY(app, 0);
  // 手指拖动歌词列表：内容上移约 120px
  await app.scroll("id:lyric-line-0", 120);
  const draggedY = lyricY(app, 0);
  expect(draggedY).toBeLessThan(startY - 60);

  // 暂停跟随期间用进度条跳到后面的歌词行：列表不应被自动拉回
  const wave = app.layout("id:lyrics-wave");
  expect(wave).not.toBeNull();
  if (wave) {
    await app.touch([
      {
        id: 1,
        actions: [
          { type: "down", target: "id:lyrics-wave", position: { x: wave.width * 0.9, y: wave.height * 0.5 } },
          { type: "up" },
        ],
      },
    ]);
  }
  await app.waitUntil(() => app.accessibility("id:lyric-line-3")?.selected === true);
  await app.clock!.runFor(1000);
  expect(Math.abs(lyricY(app, 0) - draggedY) < 2).toBe(true);

  // 约 3 秒无操作后自动滚回当前行
  await app.clock!.runFor(2500);
  await app.waitUntil(() => Math.abs(lyricY(app, 0) - draggedY) > 20);
  expect(app.accessibility("id:lyric-line-3")?.selected).toBe(true);

  // 暂停期间点击歌词行：立即恢复跟随并滚回该句
  await app.scroll("id:lyric-line-3", -80);
  const browsedY = lyricY(app, 0);
  await app.press("id:lyric-line-3");
  await app.waitUntil(() => Math.abs(lyricY(app, 0) - browsedY) > 20);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `nsh test`（或只跑 flows 中该用例的等价命令，按 nsh CLI 支持的方式）
Expected: 新增用例失败——拖动后跳到第 4 句时列表被拉回，`Math.abs(lyricY(app, 0) - draggedY) < 2` 不成立。

- [ ] **Step 3: 实现暂停/恢复与去重**

在 `app/screens/LyricsScreen.tsx` 模块级（`LINE_SHIFT` 附近）加：

```ts
/** 用户手动浏览后恢复自动跟随的等待时间（毫秒） */
const FOLLOW_RESUME_DELAY = 3000;
```

在 `LyricsScreen()` 内、现有信号声明之后加：

```ts
const followPaused = signal(false);
const scrollY = signal(0);
let resumeTimer: ReturnType<typeof setTimeout> | undefined;
let lastScrollKey = "";

const clearFollowTimer = (): void => {
  if (resumeTimer !== undefined) {
    clearTimeout(resumeTimer);
    resumeTimer = undefined;
  }
};
const pauseFollow = (): void => {
  followPaused.set(true);
  clearFollowTimer();
  resumeTimer = setTimeout(() => {
    resumeTimer = undefined;
    followPaused.set(false);
    lastScrollKey = "";
  }, FOLLOW_RESUME_DELAY);
};
const resumeFollow = (): void => {
  clearFollowTimer();
  followPaused.set(false);
  lastScrollKey = "";
};
cleanup(() => clearFollowTimer());
```

将现有自动滚动 effect（`effect(() => { const idx = activeIndex(); ... })`）改为：

```ts
effect(() => {
  const idx = activeIndex();
  const list = lines();
  const lay = layouts()[idx];
  const box = boxH();
  const paused = followPaused();
  if (paused || !list[idx] || !lay || box <= 0) return;
  const y = Math.max(0, lay.y + lay.height / 2 - box / 2);
  const key = `${idx}:${lay.y}:${lay.height}:${box}`;
  if (key === lastScrollKey) return;
  lastScrollKey = key;
  scroller()?.scrollTo({ y, animated: !reduceMotion() });
});
```

切歌时恢复跟随：在自动滚动 effect 附近加一个 effect（用模块内 `let lastTrackKey = ""` 记录）：

```ts
let lastTrackKey = "";
effect(() => {
  const id = hasCurrentTrack() ? currentTrack().id : "";
  if (id === lastTrackKey) return;
  lastTrackKey = id;
  resumeFollow();
});
```

`repeatSeek` 改为先恢复跟随再跳转：

```ts
const repeatSeek = (index: number): void => {
  resumeFollow();
  seekTo(lyricSeekTime(lines(), index, duration()));
};
```

在桌面与手机两处 `<Scroll>` 上添加事件（两处相同）：

```tsx
onScroll={(e) => scrollY.set(e.offset.y)}
onScrollDragStart={pauseFollow}
onScrollDragEnd={pauseFollow}
onMomentumStart={pauseFollow}
onMomentumEnd={pauseFollow}
onWheel={pauseFollow}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `nsh test`
Expected: 新增用例通过，既有歌词用例全部通过；若 `app.scroll` 不触发 `onScrollDragStart` / `onScrollDragEnd`，改用 `onScroll` 偏移变化判断用户滚动并在实现中记录最后交互时间，保证测试通过。

- [ ] **Step 5: 类型检查**

Run: `nsh check`
Expected: 无类型错误。

---

### Task 2: 桌面端鼠标拖动歌词与滚轮暂停

**Files:**
- Modify: `app/screens/LyricsScreen.tsx`
- Test: `app/desktop.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `pauseFollow`、`scrollY`、`scroller`。
- Produces: `LyricsScreen` 内 `mouseDrag` 状态（`{ startOffset: number; startPageY: number } | null`）与桌面 `Scroll` 上的 responder 手势属性（`onMoveShouldSetResponder`、`onResponderGrant`、`onResponderMove`、`onResponderRelease`、`onResponderTerminate`）。

- [ ] **Step 1: 写失败测试**

在 `app/desktop.test.tsx` 的桌面歌词测试后新增（复用现有 `nodeOf`）：

```ts
test("desktop lyrics: mouse drag and wheel scroll the list and pause auto-follow", async () => {
  const { app } = await openDesktop();
  await startPlayingT1(app);
  await app.press("id:dp-lyrics");
  await app.waitFor("id:lyric-line-0");

  const yOf = (index: number): number => nodeOf(app, `lyric-line-${index}`)?.frame.y ?? Number.NaN;

  // 鼠标向上拖动歌词列表 → 内容上移
  const startY = yOf(0);
  await app.drag("id:lyric-line-0", { x: 0, y: -140 });
  const draggedY = yOf(0);
  expect(draggedY).toBeLessThan(startY - 60);

  // 滚轮继续向下浏览
  const beforeWheel = yOf(0);
  await app.wheel("id:lyric-line-1", { y: 120 });
  await app.waitUntil(() => yOf(0) < beforeWheel - 20);

  // 拖动 / 滚轮后暂停跟随：跳到后面的歌词行，列表不被拉回
  const wave = app.layout("id:lyrics-wave");
  expect(wave).not.toBeNull();
  if (wave) {
    await app.touch([
      {
        id: 1,
        actions: [
          { type: "down", target: "id:lyrics-wave", position: { x: wave.width * 0.9, y: wave.height * 0.5 } },
          { type: "up" },
        ],
      },
    ]);
  }
  await app.waitUntil(() => app.accessibility("id:lyric-line-3")?.selected === true);
  const browsedY = yOf(0);
  await app.clock!.runFor(1000);
  expect(Math.abs(yOf(0) - browsedY) < 2).toBe(true);

  // 约 3 秒后自动滚回当前行
  await app.clock!.runFor(2500);
  await app.waitUntil(() => Math.abs(yOf(0) - browsedY) > 20);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `nsh test`
Expected: 新增桌面用例失败——鼠标拖动不滚动（`draggedY` 与 `startY` 接近）或滚轮后列表被自动拉回。

- [ ] **Step 3: 实现鼠标拖动**

在 `app/screens/LyricsScreen.tsx` 的 `nsh` 类型导入中加入 `GestureResponderEvent`、`ResponderGestureState`。

在 `LyricsScreen()` 内加：

```ts
let mouseDrag: { startOffset: number; startPageY: number } | null = null;

const onMouseDragGrant = (e: GestureResponderEvent): boolean => {
  if (e.pointerType !== "mouse") return false;
  mouseDrag = { startOffset: scrollY(), startPageY: e.pageY };
  pauseFollow();
  return true;
};
const onMouseDragMove = (e: GestureResponderEvent): void => {
  if (!mouseDrag) return;
  const y = Math.max(0, mouseDrag.startOffset - (e.pageY - mouseDrag.startPageY));
  scroller()?.scrollTo({ y, animated: false });
};
const onMouseDragEnd = (): void => {
  if (!mouseDrag) return;
  mouseDrag = null;
  pauseFollow();
};
const onMouseDragStart = (e: GestureResponderEvent, g: ResponderGestureState): boolean =>
  e.pointerType === "mouse" && Math.abs(g.dy) > 4 && Math.abs(g.dy) >= Math.abs(g.dx);
```

在桌面与手机两处 `<Scroll>` 上添加：

```tsx
onMoveShouldSetResponder={onMouseDragStart}
onResponderGrant={onMouseDragGrant}
onResponderMove={onMouseDragMove}
onResponderRelease={onMouseDragEnd}
onResponderTerminate={onMouseDragEnd}
```

若 `onWheel` 监听导致滚轮不再原生滚动（Task 2 测试的滚轮断言失败），改为在 `onWheel` 中按 `e.delta` 手动调用 `scrollTo({ y: scrollY() + delta, animated: false })`（`deltaMode === "lines"` 时乘以 16）并保留 `pauseFollow()`。

- [ ] **Step 4: 运行测试确认通过**

Run: `nsh test`
Expected: 新增桌面用例与 Task 1 用例通过，既有桌面歌词用例通过。

- [ ] **Step 5: 类型检查**

Run: `nsh check`
Expected: 无类型错误。
