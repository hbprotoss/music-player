# 正在播放 → 歌词页共享元素过渡 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 从「正在播放」进入「歌词」时，封面、黑胶、歌曲信息、波形、播放控制、顶栏等元素平滑过渡到歌词页的新位置，返回时反向缩回，并补齐歌词面板等入场动画，对齐 Web 端效果。

**Architecture:** 使用 NSH 内置共享元素页面过渡：歌词页 `NavPage` 设 `animation="shared"`，两侧对应视图使用相同的 `sharedElement` 键与 `sharedTransition` 时长/曲线。额外入场元素（歌词面板、列表、工具栏、环境光）用信号 + `transitionProperty` / `translate` 实现。

**Tech Stack:** NSH（TSX + 信号式响应）、TypeScript。

**Spec:** `docs/superpowers/specs/2026-12-30-now-playing-lyrics-morph-design.md`

## Global Constraints

- 共享元素缓动：`cubic-bezier(0.22, 1, 0.36, 1)`；入场补充缓动：`cubic-bezier(0.22, 0.8, 0.24, 1)`（即 `theme.ts` 的 `EASE`）。
- 时长/延迟严格按 spec 表格与列表：顶栏 360/380ms、封面 560/580ms、黑胶 580ms（仅桌面）、信息 500/520ms、波形 460/480ms、控制行 460/480ms；歌词面板 delay 100ms/480ms、手机列表 delay 110ms/460ms、桌面工具栏 delay 80ms/420ms、环境光 460ms。
- 开启「减少动态效果」（`reduceMotion()`）时直接呈现最终状态，不播放过渡。
- 不改变页面结构、布局尺寸、交互与返回逻辑。

## Review Focus

- 歌词加载较慢时，手机端歌词 Scroll 晚于页面挂载才出现：入场动画仍要触发（用 `onLayout` 触发，而非仅在页面挂载时翻转）。
- 减少动态效果开启时，入场元素不能停留在 `opacity: 0`。
- 手机端歌词页没有黑胶和底部工具栏：`now-disc` 在手机端不应产生配对副作用。
- 桌面端「喜欢/定时」工具栏与正在播放页底部工具栏内容不同，按 Web 做法只做淡入入场，不设为共享元素。
- 返回（`closeLyrics`）时共享元素应缩回正在播放页；正在播放页在栈中保持挂载，不需要额外入场动画。

---

### Task 1: 共享元素属性透传与缓动辅助

**Files:**
- Create: `app/lib/motion.ts`
- Modify: `app/components/Cover.tsx`
- Modify: `app/components/WaveBar.tsx`

**Interfaces:**
- Produces:
  - `app/lib/motion.ts`: `export function morphTransition(duration: number): LayoutAnimationAnimation` — 返回 `{ type: "bezier", duration, bezier: [0.22, 1, 0.36, 1] }`。
  - `Cover` 新增可选 props：`sharedElement?: string`、`sharedTransition?: LayoutAnimationAnimation | null`、`sharedResize?: SharedResize`，透传到根 `<View>`。
  - `WaveBar` 新增同样的三个可选 props，透传到根 `<View>`。

- [ ] **Step 1: 新建 `app/lib/motion.ts`**

```ts
import type { LayoutAnimationAnimation } from "nsh";

/** 共享元素过渡曲线：与 Web 端 morph.ts 的 EASE_OUT 一致 */
const MORPH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function morphTransition(duration: number): LayoutAnimationAnimation {
  return { type: "bezier", duration, bezier: MORPH_EASE };
}
```

- [ ] **Step 2: `Cover.tsx` 透传属性**

从 `nsh` 增加类型导入 `LayoutAnimationAnimation`、`SharedResize`；在 `Cover` 的 props 中加三个可选字段；在根 `<View>` 上加 `sharedElement={props.sharedElement} sharedTransition={props.sharedTransition} sharedResize={props.sharedResize}`。

- [ ] **Step 3: `WaveBar.tsx` 透传属性**

同样在 `WaveBar` 的 props 中加三个可选字段，并在根 `<View>` 上透传。

- [ ] **Step 4: 类型检查**

Run: `nsh check`
Expected: 无类型错误。

- [ ] **Step 5: 提交**

```bash
git add app/lib/motion.ts app/components/Cover.tsx app/components/WaveBar.tsx
git commit -m "feat(app): 共享元素过渡属性透传与缓动辅助"
```

---

### Task 2: 正在播放页共享元素标记

**Files:**
- Modify: `app/screens/NowPlayingScreen.tsx`

**Interfaces:**
- Consumes: `morphTransition(duration)`（Task 1）；`Cover` / `WaveBar` 的共享元素 props（Task 1）。
- Produces: 共享元素键 `now-head`、`now-cover`、`now-disc`、`now-info`、`now-wave`、`now-controls`（供 Task 3 配对）。

- [ ] **Step 1: 加标记**

在 `NowPlayingScreen` 中：
- 顶栏 `<View>`（含 `np-close` / `np-more`）：`sharedElement="now-head"`，`sharedTransition={morphTransition(isDesktop() ? 380 : 360)}`。
- 黑胶 `<View style={discStyle()}>`：`sharedElement={isDesktop() ? "now-disc" : undefined}`，`sharedTransition={morphTransition(580)}`。
- 封面 `<Cover>`：`sharedElement="now-cover"`，`sharedTransition={morphTransition(isDesktop() ? 580 : 560)}`。
- 标题+艺人所在 `<View style={{ flex: 1, minWidth: 0 }}>`：`sharedElement="now-info"`，`sharedTransition={morphTransition(isDesktop() ? 520 : 500)}`。
- 波形 `<WaveBar>`：`sharedElement="now-wave"`，`sharedTransition={morphTransition(isDesktop() ? 480 : 460)}`。
- 播放控制行 `<View>`（含 `np-shuffle` … `np-repeat`）：`sharedElement="now-controls"`，`sharedTransition={morphTransition(isDesktop() ? 480 : 460)}`。
- 底部工具栏不设共享元素。

- [ ] **Step 2: 类型检查**

Run: `nsh check`
Expected: 无类型错误。

- [ ] **Step 3: 提交**

```bash
git add app/screens/NowPlayingScreen.tsx
git commit -m "feat(app): 正在播放页添加共享元素标记"
```

---

### Task 3: 歌词页共享元素过渡

**Files:**
- Modify: `app/screens/LyricsScreen.tsx`

**Interfaces:**
- Consumes: `morphTransition`（Task 1）、Task 2 的键。
- Produces: `LyricsScreen` 的 `NavPage` 使用 `animation="shared"`。

- [ ] **Step 1: 页面动画与桌面端标记**

- 根 `<NavPage headerVisible={false} ...>` 加 `animation="shared"`。
- 桌面端顶栏 `<View>`（高 74）：`sharedElement="now-head"`，`sharedTransition={morphTransition(380)}`。
- 桌面端黑胶 `<View>`（340 尺寸）：`sharedElement="now-disc"`，`sharedTransition={morphTransition(580)}`。
- 桌面端封面 `<Cover size={340}>`：`sharedElement="now-cover"`，`sharedTransition={morphTransition(580)}`。
- 桌面端歌曲信息 `<View style={{ marginTop: 30, ... }}>`：`sharedElement="now-info"`，`sharedTransition={morphTransition(520)}`。
- 桌面端波形 `<WaveBar testID="lyrics-wave">`：`sharedElement="now-wave"`，`sharedTransition={morphTransition(480)}`。
- 桌面端控制行 `<View>`（含 `lyrics-shuffle` … `lyrics-timer`）：`sharedElement="now-controls"`，`sharedTransition={morphTransition(480)}`。

- [ ] **Step 2: 手机端标记**

- 手机端顶栏 `<View>`（高 46）：`sharedElement="now-head"`，`sharedTransition={morphTransition(360)}`。
- 手机端 chip 内 `<Cover size={46} radius={13}>`：`sharedElement="now-cover"`，`sharedTransition={morphTransition(560)}`。
- 手机端 chip 文本 `<View style={{ flex: 1, minWidth: 0 }}>`：`sharedElement="now-info"`，`sharedTransition={morphTransition(500)}`。
- 手机端底部 `<WaveBar testID="lyrics-wave">`：`sharedElement="now-wave"`，`sharedTransition={morphTransition(460)}`。
- 手机端控制行 `<View>`（含 `lyrics-shuffle` … `lyrics-timer`）：`sharedElement="now-controls"`，`sharedTransition={morphTransition(460)}`。

- [ ] **Step 3: 类型检查**

Run: `nsh check`
Expected: 无类型错误。

- [ ] **Step 4: 提交**

```bash
git add app/screens/LyricsScreen.tsx
git commit -m "feat(app): 歌词页共享元素过渡"
```

---

### Task 4: 歌词页入场补充动画

**Files:**
- Modify: `app/screens/LyricsScreen.tsx`

**Interfaces:**
- Consumes: `EASE`（`theme.ts`）、`reduceMotion`（`nsh`）。

- [ ] **Step 1: 加进入状态与样式辅助**

在 `LyricsScreen` 内：

```ts
const entered = signal(false);
const markEntered = (): void => {
  if (entered() || reduceMotion()) {
    entered.set(true);
    return;
  }
  requestAnimationFrame(() => entered.set(true));
};
```

模块级辅助：

```ts
function enterStyle(entered: boolean, opts: { x?: number; y?: number; delay?: number; duration?: number }): ViewStyle {
  if (reduceMotion()) return {};
  const { x = 0, y = 0, delay = 0, duration = 440 } = opts;
  return {
    opacity: entered ? 1 : 0,
    translate: entered ? [0, 0] : [x, y],
    transitionProperty: "opacity, transform",
    transitionDuration: duration,
    transitionDelay: delay,
    transitionTimingFunction: EASE,
  };
}
```

- [ ] **Step 2: 应用到各元素**

- 环境光容器 `<View>`（含 ambient 图片与遮罩）：合并 `{ opacity: entered() ? 1 : 0, transitionProperty: "opacity", transitionDuration: 460, transitionTimingFunction: EASE }`，并加 `onLayout={markEntered}`。
- 桌面端歌词面板 `<View>`（`width: 504, ...`）：合并 `...enterStyle(entered(), { x: 26, delay: 100, duration: 480 })`，加 `onLayout={markEntered}`。
- 桌面端「喜欢/定时」工具栏 `<View>`（`marginTop: 24, ...`）：合并 `...enterStyle(entered(), { y: 10, delay: 80, duration: 420 })`，加 `onLayout={markEntered}`。
- 手机端歌词 `<Scroll>`：合并 `...enterStyle(entered(), { y: 18, delay: 110, duration: 460 })`；在已有 `onLayout` 中调用 `markEntered()`（保留 `boxH.set(...)`）。

- [ ] **Step 3: 类型检查与测试**

Run: `nsh check && nsh test`
Expected: 类型检查通过，全部测试通过。

- [ ] **Step 4: 提交**

```bash
git add app/screens/LyricsScreen.tsx
git commit -m "feat(app): 歌词页面板与列表入场动画"
```

---

### Task 5: 整体验证

- [ ] **Step 1: 完整检查**

Run: `nsh check && nsh test`
Expected: 全部通过。

- [ ] **Step 2: 目视验证（Web 目标）**

Run: `nsh run --target web`，打开浏览器登录并播放歌曲，在正在播放页点击「歌词」，观察封面/黑胶/信息/波形/控制行过渡与歌词面板入场；点击返回观察反向缩回。确认桌面宽度与手机宽度两种布局均正常。

- [ ] **Step 3: 提交（如无代码改动可跳过）**
