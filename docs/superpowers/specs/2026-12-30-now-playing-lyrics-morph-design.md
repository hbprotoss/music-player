# 正在播放 → 歌词页共享元素过渡（NSH 客户端）设计

## 目标

参考 Web 端 `web/src/lib/morph.ts` 的效果：从「正在播放」进入「歌词」时，封面、黑胶、歌曲信息、波形、播放控制、顶栏等元素从当前版面位置平滑过渡到歌词页的新位置；返回时反向缩回。手机端与桌面端布局各自对应，同时补齐歌词面板等入场动画。

## 方案

使用 NSH 内置的共享元素页面过渡，而不是手写 FLIP：

- 歌词页 `NavPage` 设置 `animation="shared"`；进入时共享元素从下层正在播放页的对应元素位置展开，返回时缩回。
- 两侧对应元素使用相同的 `sharedElement` 键，并用 `sharedTransition` 指定时长与缓动（`type: "bezier"`，`cubic-bezier(0.22, 1, 0.36, 1)`，对齐 Web 的 `EASE_OUT`）。
- `Cover`、`WaveBar` 透传 `sharedElement` / `sharedTransition` / `sharedResize` 属性到根视图。

### 共享元素映射（对齐 Web morph.ts）

| 键 | 正在播放页 | 歌词页 | 时长（手机 / 桌面） |
|---|---|---|---|
| `now-head` | 顶栏 | 顶栏（桌面 74 高 / 手机 46 高） | 360 / 380ms |
| `now-cover` | 封面 | 手机 chip 小封面 / 桌面左封面 | 560 / 580ms |
| `now-disc` | 黑胶 | 桌面歌词页黑胶（仅桌面） | — / 580ms |
| `now-info` | 标题 + 艺人 | 手机 chip 文本 / 桌面信息区 | 500 / 520ms |
| `now-wave` | 波形 | 波形 | 460 / 480ms |
| `now-controls` | 播放控制行 | 播放控制行 | 460 / 480ms |

桌面端「喜欢 / 定时」工具栏与正在播放页底部工具栏内容不同，按 Web 的 fade 方式处理（不共享，改为入场淡入）。

### 入场补充（对齐 Web extras，使用信号 + `transitionProperty` / `translate`，缓动 `cubic-bezier(0.22, 0.8, 0.24, 1)`）

- 桌面端歌词面板：右侧滑入 26px + 淡入，延迟 100ms，480ms。
- 手机端歌词列表：上移 18px + 淡入，延迟 110ms，460ms。
- 桌面端「喜欢 / 定时」工具栏：上移 10px + 淡入，延迟 80ms，420ms。
- 背景环境光淡入 460ms。
- 系统开启「减少动态效果」时直接呈现最终状态。

## 影响

- 修改 `app/components/Cover.tsx`、`app/components/WaveBar.tsx`（属性透传）、`app/screens/NowPlayingScreen.tsx`（共享元素标记）、`app/screens/LyricsScreen.tsx`（`animation="shared"`、共享元素标记与入场过渡）。
- 不影响页面结构、布局尺寸与既有交互；返回逻辑不变（`closeLyrics`）。
