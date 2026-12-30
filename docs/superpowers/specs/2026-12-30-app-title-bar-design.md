# 应用内标题栏（NSH 桌面端）设计

## 目标

原生桌面端（macOS / Windows / Linux）不再使用系统标题栏，改为在应用内绘制窗口控制区与拖动区。浏览器、iOS、Android 保持现状。

## 方案（A：悬浮融合式）

- `<Window id="main" titleBar={{ style: "hidden", controls: "app", height: 28 }}>`：隐藏系统标题栏与系统窗口按钮，保留系统边框、阴影与原生缩放。
- 内容区顶部悬浮一层 28px 高的透明 `<TitleBar>`（绝对定位、无底色、无分隔线），右侧为三个 24px 圆形窗口按钮：最小化、最大化（还原）、关闭。按钮默认 `text2` 色、悬停 `hover` 底色；关闭按钮悬停 `dangerSoft` 底色 + `danger` 图标。
- 三个按钮用 `desktop={{ windowControl: "minimize" | "maximize" | "close" }}` 声明为系统窗口按钮，由平台执行点击行为（Windows 11 贴靠布局、辅助功能可用）。
- 侧栏顶部恢复原品牌区，并包在 `<TitleBar>` 中兼作拖拽区；内容区悬浮层只负责窗口按钮与拖动。
- 仅当 `nsh/desktop` 的 `isAvailable` 为真且窗口不在全屏时显示；浏览器与移动端不渲染。
- 页面顶部留白通过 `topPadding(base)` 统一让出悬浮标题栏（至少 28 + 4px）；NowPlaying / Lyrics 的沉浸页头部额外加 `titleBarInset()`，避免与窗口按钮重叠。
- 悬浮层叠在页面背景上，沉浸页的模糊封面背景直接透出，没有横条切割画面。

## 影响

- 桌面布局不再减少 40px 高度：侧栏仍为 900 高、播放条 y = 812（1280×900 测试窗口）；队列抽屉（原生 Dialog 层）保持整窗高度。
- 页面顶部内容起始位置：桌面常规页由 28px 调整为 32px（`topPadding`），移动端由 14px 调整为 32px。
- `app/desktop.test.tsx` 覆盖悬浮标题栏位置（桌面内容区 x=252、宽 1028；手机宽度宽 390）与窗口按钮坐标。
