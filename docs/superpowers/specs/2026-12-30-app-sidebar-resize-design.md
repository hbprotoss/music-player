# 桌面端侧栏可调整宽度与收缩到图标（NSH 原生客户端）设计

## 目标

原生桌面端（≥ 1024px）左侧栏（品牌 / 首页、音乐库、搜索导航 / 我的歌单 / 账号与主题）不再固定 252px：

- 右缘可拖动调整宽度（展开态 200–400px，默认 252px）；
- 可收缩为只显示图标的窄栏（72px），再展开恢复原宽度；
- 宽度与折叠状态写入本地存储，下次启动恢复；
- 仅改 `app/`（NSH 原生客户端），Web 端与移动端布局不变。

## 方案（A：拖拽分隔条 + 折叠按钮）

### 状态与持久化

新增 `app/state/sidebar.ts`：

- `sidebarWidth` 信号：展开态宽度，默认 252，范围 `SIDEBAR_MIN_WIDTH = 200` 到 `SIDEBAR_MAX_WIDTH = 400`。
- `sidebarCollapsed` 信号：是否收缩为图标栏，默认 `false`。
- `SIDEBAR_COLLAPSED_WIDTH = 72`、`SIDEBAR_SNAP_THRESHOLD = 140`（拖动松手时低于此值吸附为折叠）；`SIDEBAR_EXPAND_DRAG = 60`（折叠态向右拖过此位移恢复展开）。
- `sidebarActualWidth()`：折叠时 72，否则为 `sidebarWidth`。
- 持久化：NSH Storage 键 `shiyin-sidebar`，JSON `{ width, collapsed }`；在 `bootstrapApp` 中与播放器、搜索历史一起初始化（`initSidebarFromStorage`），读取时校验并夹紧到合法范围；每次宽度/折叠变化写入。

### 拖拽调整大小

- 侧栏右缘放一条 6px 宽的透明拖拽条（`testID="sidebar-resize"`，`cursor: col-resize`），视觉上贴边、悬停时显示一条细高亮线。
- 用 responder 事件（与正在播放页下滑返回同款 `onResponderGrant/Move/Release/Terminate`）：按下记录起始宽度，移动时按 `pageX` 增量实时更新宽度；拖动过程中不做宽度过渡动画。
- 展开态拖动夹紧在 200–400px；松手时若宽度低于 140px 则吸附为折叠（折叠后记录拖动前的展开宽度，便于再展开），否则保持当前宽度。
- 折叠态拖动：按住向右拖，松手时位移超过 60px 即展开并恢复之前的展开宽度；否则保持折叠。
- 拖拽条双击切换折叠/展开。
- 拖动中在窗口上覆盖 `cursor: col-resize` 的可选做法不实现，仅依赖拖拽条本身的手型光标。

### 折叠按钮

- 侧栏顶部品牌行右侧放折叠按钮（`testID="side-collapse"`，`accessibilityLabel` 为「收起侧栏」/「展开侧栏」），图标 `chev-left`（展开态）/ `chev-right`（折叠态）。
- 折叠后品牌区只留 38px 标志块，按钮居中排在标志块下方；点击展开恢复上次的展开宽度。

### 各区域的折叠态

- 主导航：只显示图标并居中（44px 高、整行可点），隐藏文字；`tooltip` 与 `accessibilityLabel` 保留名称。
- 「我的歌单」标题、跳转按钮与歌单列表：折叠时整体隐藏。
- 底部账号卡片：折叠时只显示居中头像（36px）与下方的主题切换按钮；隐藏用户名与角色文字。
- 折叠态侧栏横向内边距收紧为 8px，各图标按钮宽度撑满 56px 可用宽度。

### 布局联动

- `DesktopSidebar` 宽度改用 `sidebarActualWidth()`，主内容区与底部播放条位于 `flex: 1` 的右侧列，随侧栏宽度自动重排；悬浮标题栏仍在内容区顶部铺满。
- 窗口尺寸变化时侧栏宽度按 200–400px 夹紧（窗口本身最小宽度 360px，桌面断点 ≥ 1024px 时 400px 上限安全）。

## 测试（`app/desktop.test.tsx`）

- 默认 252px；折叠后 72px、导航文字隐藏但图标可点、歌单区隐藏、内容区 x 变为 72；再展开恢复 252px。
- 拖动 `sidebar-resize` 后宽度变化并夹紧在 200–400px；拖到低于吸附阈值后变为折叠。
- 折叠 / 展开与宽度写入 `shiyin-sidebar`，带该存储重启后恢复。
- 移动端宽度（< 1024px）不渲染侧栏，行为不变。

## 影响

- 现有桌面测试中断言侧栏 252px 与内容区 x=252 的用例保持成立（默认值不变）。
- README 的 NSH 客户端说明补充侧栏可拖拽 / 可收缩。
