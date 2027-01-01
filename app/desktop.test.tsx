import { expect, open, test, type App } from "nsh/test";
import { timeLabelWidth } from "./lib/format";
import { TOKEN, fakeServer, type FakeServer } from "./testFixtures";

const CLOCK_TIME = new Date("2026-12-29T09:00:00Z");

interface TreeNode {
  testID?: string | null;
  frame: { x: number; y: number; width: number; height: number };
  hidden: boolean;
  children: TreeNode[];
}

function findNode(nodes: TreeNode[], testID: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.testID === testID) return node;
    const inner = findNode(node.children, testID);
    if (inner) return inner;
  }
  return undefined;
}

function nodeOf(app: App, testID: string): TreeNode | undefined {
  return findNode(app.layoutTree() as TreeNode[], testID);
}

/** 以桌面窗口（1280 × 900，macOS 平台）打开已登录的应用 */
async function openDesktop(options: { storage?: Record<string, string> | null } = {}): Promise<{
  app: App;
  server: FakeServer;
}> {
  const server = fakeServer();
  const app = await open("./App.tsx", {
    clock: { time: CLOCK_TIME },
    storage: options.storage === undefined ? { "shiyin-token": TOKEN } : options.storage,
    network: server.routes,
    width: 1280,
    height: 900,
    platform: "macos",
  });
  return { app, server };
}

async function startPlayingT1(app: App): Promise<void> {
  await app.waitFor("id:side-nav-library");
  await app.press("id:side-nav-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:dp-open");
}

/* ==========================================================================
   桌面外壳：侧栏 + 底部播放条 + 1024px 断点响应
   ========================================================================== */
test("desktop shell: sidebar and player bar layout, responsive switch at the 1024px breakpoint", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  await app.waitFor("id:mood-foryou");

  // 侧栏 252px 宽、铺满窗口高；底部播放条高 88px，位于内容区下方
  const sidebar = nodeOf(app, "desktop-sidebar");
  expect(sidebar?.frame.width).toBe(252);
  expect(sidebar?.frame.height).toBe(900);
  const bar = nodeOf(app, "desktop-player");
  expect(bar?.frame.width).toBe(1028);
  expect(bar?.frame.height).toBe(88);
  expect(bar?.frame.y).toBe(812);
  // 桌面端不显示手机底部页签栏
  expect(app.shows("id:tab-home")).toBe(false);

  // 侧栏歌单列表来自曲库
  await app.waitFor("id:side-playlist-pl1");
  expect(app.texts("id:side-playlist-pl1").join("")).toContain("深夜电台 Vol.12");

  // 缩到 800 宽（760–1023px）：仍是移动端布局，但铺满窗口并放宽留白
  await app.setViewport(800, 900);
  await app.waitFor("id:tab-home");
  await app.waitFor("id:album-al1");
  expect(app.shows("id:desktop-sidebar")).toBe(false);
  expect(app.shows("id:desktop-player")).toBe(false);
  // 内容铺满窗口：右侧头像紧贴留白（800 - 30 - 42 = 728）
  expect(nodeOf(app, "home-profile")?.frame.x).toBe(728);
  // 专辑网格保持两列，封面封顶 280px：卡片宽 280（网格 2 × 280 + 14 = 574 居中）
  const albumCard = nodeOf(app, "album-al1");
  expect(albumCard !== undefined && albumCard.frame.width > 270 && albumCard.frame.width < 290).toBe(true);

  // 缩到手机宽度：保持单列全屏铺满，留白回到 20px（390 - 20 - 42 = 328）
  await app.setViewport(390, 844);
  await app.waitFor("id:tab-home");
  expect(app.shows("id:desktop-sidebar")).toBe(false);
  expect(app.shows("id:desktop-player")).toBe(false);
  expect(nodeOf(app, "home-profile")?.frame.x).toBe(328);

  // 回到桌面宽度：恢复侧栏与播放条
  await app.setViewport(1280, 900);
  await app.waitFor("id:side-nav-home");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  expect(app.shows("id:desktop-player")).toBe(true);
});

test("app title bar: transparent overlay controls on the content area at every width", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:app-titlebar");

  // 悬浮在内容区顶部（不占布局高度），高 28；桌面端品牌在侧栏顶部
  const bar = nodeOf(app, "app-titlebar");
  expect(bar?.frame.x).toBe(252);
  expect(bar?.frame.y).toBe(0);
  expect(bar?.frame.height).toBe(28);
  expect(bar?.frame.width).toBe(1028);
  expect(app.shows("id:sidebar-titlebar")).toBe(true);
  expect(app.shows("id:title-brand")).toBe(true);
  expect(app.shows("id:window-minimize")).toBe(true);
  expect(app.shows("id:window-maximize")).toBe(true);
  expect(app.shows("id:window-close")).toBe(true);
  expect(nodeOf(app, "window-close")?.frame.x).toBe(1280 - 12 - 24);

  // 手机宽度的窗口同样保留悬浮控制区，否则无法拖动或关闭窗口
  await app.setViewport(390, 844);
  await app.waitFor("id:tab-home");
  expect(app.shows("id:app-titlebar")).toBe(true);
  expect(nodeOf(app, "app-titlebar")?.frame.width).toBe(390);
  expect(nodeOf(app, "window-close")?.frame.x).toBe(390 - 12 - 24);
});

test("album grid: card width never shrinks and is capped at 280px while widening on mobile", async () => {
  const server = fakeServer();
  const app = await open("./App.tsx", {
    clock: { time: CLOCK_TIME },
    storage: { "shiyin-token": TOKEN },
    network: server.routes,
    width: 390,
    height: 900,
    platform: "macos",
  });
  await app.waitFor("id:album-al1");

  let previous = 0;
  for (const width of [390, 480, 560, 639, 640, 700, 759, 760, 800, 879, 880, 950, 1023]) {
    await app.setViewport(width, 900);
    await app.waitFor("id:album-al1");
    const card = nodeOf(app, "album-al1");
    expect(card !== undefined).toBe(true);
    const current = card?.frame.width ?? 0;
    expect(current >= previous).toBe(true);
    expect(current <= 280).toBe(true);
    previous = current;
  }
  // 封面封顶 280px：宽屏移动端加列而不是继续放大封面
  expect(previous).toBe(280);
});

/* ==========================================================================
   首页：编辑精选 + 正在流行 + 搜索入口
   ========================================================================== */
test("desktop home: editor's pick plays an album, trending opens an album, search pill opens search", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:mood-foryou");

  // 编辑精选大卡：当前心情的第一张专辑
  await app.waitFor("id:hero-card");
  expect(app.texts("id:hero-card").join("")).toContain("夜色温柔");
  expect(app.texts("id:hero-card").join("")).toContain("本周编辑精选");

  // 立即播放：加载专辑并开始播放，底部播放条显示当前曲目
  await app.press("id:hero-play");
  await app.waitFor("id:dp-open");
  await app.waitUntil(() => app.audio().some((c) => c.command === "open" && c.src.includes("/t1/audio")));
  expect(app.texts("id:desktop-player").join("")).toContain("夜行列车");

  // 正在流行：点击打开专辑详情
  await app.waitFor("id:trend-al2");
  await app.press("id:trend-al2");
  await app.waitFor("text:海边的房间");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  await app.press("id:collection-back");
  await app.waitFor("id:hero-card");

  // 首页搜索框：进入搜索页并聚焦输入框
  await app.press("id:home-search");
  await app.waitFor("id:search-input");
  expect(app.shows("id:search-cancel")).toBe(false);
  await app.type("id:search-input", "夜");
  await app.submit("id:search-input");
  await app.waitFor("id:track-t1");
});

/* ==========================================================================
   侧栏：导航、歌单、资料与主题切换
   ========================================================================== */
test("desktop sidebar: navigation, playlist, profile and theme toggle", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  expect(app.texts("id:desktop-sidebar").join("")).toContain("阿林");

  // 主导航
  await app.press("id:side-nav-library");
  await app.waitFor("id:lib-tab-all");
  expect(app.accessibility("id:side-nav-library")?.selected).toBe(true);
  expect(app.accessibility("id:side-nav-home")?.selected).toBe(false);

  // 我的收藏在侧栏中位于音乐库之后
  const navY = (id: string): number => nodeOf(app, id)?.frame.y ?? Number.NaN;
  expect(navY("side-nav-library") < navY("side-nav-favorites")).toBe(true);
  expect(navY("side-nav-favorites") < navY("side-nav-search")).toBe(true);
  await app.press("id:side-nav-favorites");
  await app.waitFor("id:favorites-empty");
  expect(app.accessibility("id:side-nav-favorites")?.selected).toBe(true);
  await app.press("id:side-nav-library");
  await app.waitFor("id:lib-tab-all");

  // 桌面端专辑网格为四列：每张专辑卡片宽度约为内容区四分之一
  await app.press("id:lib-tab-albums");
  await app.waitFor("id:album-al1");
  const card = nodeOf(app, "album-al1");
  expect(card !== undefined && card.frame.width > 180 && card.frame.width < 260).toBe(true);

  // 侧栏歌单打开详情
  await app.waitFor("id:side-playlist-pl1");
  await app.press("id:side-playlist-pl1");
  await app.waitFor("text:给失眠的人");
  await app.press("id:collection-back");
  await app.waitFor("id:lib-tab-all");

  // 资料页
  await app.press("id:side-profile");
  await app.waitFor("id:profile-username");
  await app.press("id:profile-back");
  await app.waitFor("id:lib-tab-all");

  // 主题切换：标签在「切换到浅色主题 / 切换到深色主题」之间翻转
  const themeLabel = (): string | null | undefined => app.accessibility("id:side-theme")?.label;
  const themeBefore = themeLabel();
  expect(themeBefore === "切换到浅色主题" || themeBefore === "切换到深色主题").toBe(true);
  await app.press("id:side-theme");
  await app.waitUntil(() => themeLabel() !== themeBefore);
  expect(themeLabel() === "切换到浅色主题" || themeLabel() === "切换到深色主题").toBe(true);
});

/* ==========================================================================
   底部播放条：控制、喜欢、音量、队列右侧抽屉与沉浸式正在播放
   ========================================================================== */
test("desktop player bar: controls, like, volume, queue drawer and immersive now playing", async () => {
  const { app } = await openDesktop();
  await startPlayingT1(app);
  expect(app.texts("id:dp-info").join("")).toContain("夜行列车");
  expect(app.accessibility("id:dp-play")?.label).toBe("暂停");

  // 播放 / 暂停
  await app.press("id:dp-play");
  await app.waitUntil(() => app.accessibility("id:dp-play")?.label === "播放");
  await app.press("id:dp-play");
  await app.waitUntil(() => app.accessibility("id:dp-play")?.label === "暂停");

  // 喜欢
  expect(app.accessibility("id:dp-like")?.pressed).toBe("false");
  await app.press("id:dp-like");
  await app.waitUntil(() => app.accessibility("id:dp-like")?.pressed === "true");

  // 音量滑块：点击 25% 处
  const volume = nodeOf(app, "dp-volume");
  expect(volume !== undefined).toBe(true);
  await app.press("id:dp-volume", { position: { x: 24, y: 7 } });
  await app.waitUntil(() => app.accessibility("id:dp-volume")?.value === "25%");
  // 按住拖动：连续跟随指针（从中点 48 拖到 28 → 29%），不会在旧值与 0 之间横跳
  await app.drag("id:dp-volume", { x: -20, y: 0 });
  await app.waitUntil(() => app.accessibility("id:dp-volume")?.value === "29%");

  // 队列：桌面端为右侧抽屉（宽 404）；底部播放条可见时抽屉停在播放条上方，不遮挡控制条
  await app.press("id:dp-queue");
  await app.waitFor("id:queue-sheet");
  const sheet = nodeOf(app, "queue-sheet");
  expect(sheet?.frame.width).toBe(404);
  expect(sheet?.frame.height).toBe(812);
  expect(sheet?.frame.x).toBe(876);
  expect(sheet?.frame.y).toBe(0);
  // 遮罩同样让出侧栏与播放条，只覆盖内容区
  expect(nodeOf(app, "queue-backdrop")?.frame).toEqual({ x: 252, y: 0, width: 1028, height: 812 });
  // 队列打开时播放条仍可操作，且不会因此收起队列
  await app.press("id:dp-play");
  await app.waitUntil(() => app.accessibility("id:dp-play")?.label === "播放");
  expect(app.shows("id:queue-sheet")).toBe(true);
  await app.press("id:dp-play");
  await app.waitUntil(() => app.accessibility("id:dp-play")?.label === "暂停");
  // 侧栏同样不在遮罩内：队列打开时仍可收起侧栏，遮罩左边界跟随侧栏宽度
  await app.press("id:side-collapse");
  await app.waitUntil(() => nodeOf(app, "queue-backdrop")?.frame.x === 72);
  await app.press("id:side-collapse");
  await app.waitUntil(() => nodeOf(app, "queue-backdrop")?.frame.x === 252);
  // 点遮罩收起队列，退场动画播完才移除
  await app.press("id:queue-backdrop", { position: { x: 20, y: 20 } });
  expect(app.shows("id:queue-sheet")).toBe(true);
  await app.waitUntil(() => !app.shows("id:queue-sheet"));
  // 再次打开：Esc 同样收起
  await app.press("id:dp-queue");
  await app.waitFor("id:queue-sheet");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:queue-sheet"));
  // 再打开一次，验证关闭按钮的退场动画
  await app.press("id:dp-queue");
  await app.waitFor("id:queue-sheet");
  await app.waitUntil(() => app.viewStyle("id:queue-sheet")?.effectiveOpacity === 1);
  // 收起时先播放与入场相反的下滑退场，动画期间抽屉仍在，播完才移除
  await app.press("id:queue-close");
  expect(app.shows("id:queue-sheet")).toBe(true);
  expect(app.viewStyle("id:queue-sheet")?.effectiveOpacity).toBe(0);
  await app.waitUntil(() => !app.shows("id:queue-sheet"));

  // 打开正在播放：整窗覆盖在主界面之上，侧栏与播放条保留在底层（动画过程中主界面不变黑）
  await app.press("id:dp-open");
  await app.waitFor("id:np-play");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  expect(app.shows("id:desktop-player")).toBe(true);
  expect(nodeOf(app, "np-play")?.frame.width).toBeGreaterThan(0);

  // 正在播放页的音量滑块：位于播放控制与底部工具栏之间，与播放条共享音量
  expect(app.accessibility("id:np-volume")?.value).toBe("29%");
  const npVolume = nodeOf(app, "np-volume");
  expect(npVolume !== undefined).toBe(true);
  expect((npVolume?.frame.y ?? 0) > (nodeOf(app, "np-play")?.frame.y ?? 0)).toBe(true);
  expect((npVolume?.frame.y ?? 0) < (nodeOf(app, "np-lyrics")?.frame.y ?? 0)).toBe(true);
  await app.press("id:np-volume", { position: { x: (npVolume?.frame.width ?? 0) * 0.5, y: 16 } });
  await app.waitUntil(() => app.accessibility("id:np-volume")?.value === "50%");
  expect(app.accessibility("id:dp-volume")?.value).toBe("50%");

  // 正在播放页内打开队列：沉浸页盖住了播放条，抽屉保持整窗满高
  await app.press("id:np-queue");
  await app.waitFor("id:queue-sheet");
  const npSheet = nodeOf(app, "queue-sheet");
  expect(npSheet?.frame.height).toBe(900);
  expect(npSheet?.frame.y).toBe(0);
  expect(nodeOf(app, "queue-backdrop")?.frame).toEqual({ x: 0, y: 0, width: 1280, height: 900 });
  await app.press("id:queue-close");
  await app.waitUntil(() => !app.shows("id:queue-sheet"));

  // 收起正在播放：回到音乐库，侧栏与播放条恢复
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:lib-tab-all");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  expect(app.shows("id:desktop-player")).toBe(true);
});

test("desktop player bar: time labels keep a fixed slot so the waveform never resizes as playback advances", async () => {
  const { app } = await openDesktop();
  await startPlayingT1(app);
  await app.waitFor("id:dp-wave");

  // 无头播放器把音频当作 1 分钟：时间文案最长 4 个字符（如 0:54），标签预留固定宽度
  const slot = timeLabelWidth(60);
  const wave = nodeOf(app, "dp-wave");
  const cur = nodeOf(app, "dp-time-cur");
  const rem = nodeOf(app, "dp-time-rem");
  expect(wave !== undefined && cur !== undefined && rem !== undefined).toBe(true);
  expect(cur?.frame.width).toBe(slot);
  expect(rem?.frame.width).toBe(slot);
  // 两个标签贴着波形两侧，间距固定 12
  expect(wave!.frame.x - (cur!.frame.x + cur!.frame.width)).toBe(12);
  expect(rem!.frame.x - (wave!.frame.x + wave!.frame.width)).toBe(12);

  // 拖动进度条：文字从 0:00 不断变化，波形与标签的位置、宽度都不能变
  let before = app.texts("id:dp-time-cur").join("");
  for (const ratio of [0.1, 0.5, 0.9, 0.02]) {
    await app.touch([
      {
        id: 1,
        actions: [
          { type: "down", target: "id:dp-wave", position: { x: wave!.frame.width * ratio, y: 9 } },
          { type: "up" },
        ],
      },
    ]);
    await app.waitUntil(() => app.texts("id:dp-time-cur").join("") !== before);
    before = app.texts("id:dp-time-cur").join("");
    expect(nodeOf(app, "dp-wave")?.frame).toEqual(wave!.frame);
    expect(nodeOf(app, "dp-time-cur")?.frame).toEqual(cur!.frame);
    expect(nodeOf(app, "dp-time-rem")?.frame).toEqual(rem!.frame);
  }
});

/* ==========================================================================
   桌面端沉浸歌词：左侧播放区 + 右侧毛玻璃歌词面板
   ========================================================================== */
test("desktop lyrics: immersive two-column page, translation toggle and tap-to-seek", async () => {
  const { app } = await openDesktop();
  await startPlayingT1(app);
  await app.press("id:dp-lyrics");
  await app.waitFor("id:lyrics-translation");
  await app.waitFor("id:lyric-line-0");

  // 沉浸全幅：整窗覆盖在主界面之上，侧栏与播放条保留在底层
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  expect(app.shows("id:desktop-player")).toBe(true);
  expect(app.shows("text:夜色漫过站台")).toBe(true);
  expect(app.shows("text:Night spills over the platform")).toBe(true);
  // 左侧播放控制与工具
  expect(app.shows("id:lyrics-like")).toBe(true);
  expect(app.accessibility("id:lyrics-play")?.label).toBe("暂停");
  // 当前句高亮
  expect(app.accessibility("id:lyric-line-0")?.selected).toBe(true);
  expect(app.accessibility("id:lyric-line-1")?.selected).toBe(false);

  // 译文开关
  expect(app.accessibility("id:lyrics-translation")?.pressed).toBe("true");
  await app.press("id:lyrics-translation");
  expect(app.shows("text:Night spills over the platform")).toBe(false);
  expect(app.accessibility("id:lyrics-translation")?.pressed).toBe("false");
  await app.press("id:lyrics-translation");
  expect(app.shows("text:Night spills over the platform")).toBe(true);

  // 点击第三句 → 跳到 10s 并高亮
  await app.press("id:lyric-line-2");
  await app.waitUntil(() => app.accessibility("id:lyric-line-2")?.selected === true);
  expect(app.accessibility("id:lyric-line-0")?.selected).toBe(false);
  const seek = app.audio().filter((c) => c.command === "seek");
  expect(seek[seek.length - 1]?.position).toBe(10);

  // 返回按钮：回到正在播放（整窗覆盖），再收起回音乐库
  await app.press("id:lyrics-close");
  await app.waitFor("id:np-play");
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:lib-tab-all");
});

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
          { type: "down", target: "id:lyrics-wave", position: { x: wave.width * 0.15, y: wave.height * 0.5 } },
          { type: "up" },
        ],
      },
    ]);
  }
  await app.waitUntil(() => app.accessibility("id:lyric-line-1")?.selected === true);
  const browsedY = yOf(0);
  await app.clock!.runFor(1000);
  expect(Math.abs(yOf(0) - browsedY) < 2).toBe(true);

  // 约 3 秒后自动滚回当前行
  await app.clock!.runFor(2500);
  await app.waitUntil(() => Math.abs(yOf(0) - browsedY) > 20);
});

test("desktop lyrics: holding a mouse drag longer than the resume delay stays paused until release", async () => {
  const { app } = await openDesktop();
  await startPlayingT1(app);
  await app.press("id:dp-lyrics");
  await app.waitFor("id:lyric-line-0");

  const yOf = (index: number): number => nodeOf(app, `lyric-line-${index}`)?.frame.y ?? Number.NaN;
  const startY = yOf(0);
  await app.dragAndHold("id:lyric-line-0", { x: 0, y: -140 });
  const heldY = yOf(0);
  expect(heldY).toBeLessThan(startY - 60);

  // 按住超过 3 秒：仍保持暂停，不因布局变化而抢滚动
  await app.clock!.runFor(3500);
  expect(yOf(0)).toBe(heldY);
  await app.press("id:lyrics-translation");
  await app.clock!.runFor(500);
  expect(yOf(0)).toBe(heldY);

  // 松手后约 3 秒才恢复跟随并滚回当前行
  await app.drop();
  await app.clock!.runFor(3200);
  await app.waitUntil(() => Math.abs(yOf(0) - heldY) > 20);
});

/* ==========================================================================
   搜索快捷键：Mod + K
   ========================================================================== */
test("desktop search shortcut: mod+k opens the search page from home", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:mood-foryou");
  await app.keyboard.press("mod+k");
  await app.waitFor("id:search-input");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  await app.type("id:search-input", "潮汐");
  await app.submit("id:search-input");
  await app.waitFor("id:track-t2");
});

/* ==========================================================================
   桌面端登录页：独立全幅（无侧栏与播放条），登录后进入桌面外壳
   ========================================================================== */
test("desktop login: standalone full-window page, then the desktop shell after sign-in", async () => {
  const { app } = await openDesktop({ storage: null });
  await app.waitFor("id:login-submit");
  expect(app.shows("id:desktop-sidebar")).toBe(false);
  expect(app.shows("id:desktop-player")).toBe(false);

  await app.type("id:login-username", "lin");
  await app.type("id:login-password", "secret");
  await app.press("id:login-remember");
  await app.press("id:login-submit");
  await app.waitFor("id:side-nav-home");
  expect(app.shows("id:desktop-sidebar")).toBe(true);
  expect(app.shows("id:desktop-player")).toBe(true);
});

/* ==========================================================================
   桌面端侧栏：折叠为图标栏并恢复
   ========================================================================== */
test("desktop sidebar: collapses to icons and expands back", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  await app.waitFor("id:side-playlist-pl1");

  // 展开态：252px，显示文字与歌单
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
  expect(app.texts("id:side-nav-home").join("")).toContain("首页");
  expect(app.shows("id:side-playlist-pl1")).toBe(true);

  // 收起：只剩 72px 图标栏，文字与歌单隐藏，导航仍可点、无障碍名称保留
  await app.press("id:side-collapse");
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);
  expect(app.texts("id:side-nav-home").join("")).not.toContain("首页");
  expect(app.shows("id:side-playlist-pl1")).toBe(false);
  expect(app.shows("id:side-profile")).toBe(true);
  expect(app.shows("id:side-theme")).toBe(true);
  expect(app.accessibility("id:side-nav-home")?.label).toBe("首页");
  expect(app.accessibility("id:side-collapse")?.label).toBe("展开侧栏");
  // 内容区（悬浮标题栏左边界）与播放条跟随侧栏
  expect(nodeOf(app, "app-titlebar")?.frame.x).toBe(72);
  expect(nodeOf(app, "desktop-player")?.frame.x).toBe(72);
  expect(nodeOf(app, "desktop-player")?.frame.width).toBe(1280 - 72);

  // 折叠态导航仍可切换页面
  await app.press("id:side-nav-library");
  await app.waitFor("id:track-t1");

  // 再展开：恢复 252px
  await app.press("id:side-collapse");
  await app.waitFor("id:side-playlist-pl1");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
  expect(app.texts("id:side-nav-home").join("")).toContain("首页");
  expect(app.accessibility("id:side-collapse")?.label).toBe("收起侧栏");
});

/* ==========================================================================
   桌面端侧栏：右缘拖动调整宽度、吸附折叠、持久化恢复
   ========================================================================== */
test("desktop sidebar: drag to resize, clamp, snap collapse and expand", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);

  // 向右拖 60 → 312
  await app.drag("id:sidebar-resize", { x: 60, y: 0 });
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(312);
  expect(nodeOf(app, "app-titlebar")?.frame.x).toBe(312);
  expect(nodeOf(app, "desktop-player")?.frame.x).toBe(312);

  // 拖到超过上限 → 夹紧 400
  await app.drag("id:sidebar-resize", { x: 400, y: 0 });
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(400);

  // 拖到低于吸附阈值 → 折叠为 72，并记住 400 作为展开宽度
  await app.drag("id:sidebar-resize", { x: -360, y: 0 });
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);

  // 折叠态向右拖 80 → 展开恢复 400
  await app.drag("id:sidebar-resize", { x: 80, y: 0 });
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(400);

  // 持久化：宽度写入 shiyin-sidebar
  await app.waitUntil(() => {
    const raw = app.storage()["shiyin-sidebar"];
    return raw !== undefined && JSON.parse(raw).width === 400 && JSON.parse(raw).collapsed === false;
  });
});

test("desktop sidebar: restores width and collapsed state from storage", async () => {
  const { app } = await openDesktop({
    storage: { "shiyin-token": TOKEN, "shiyin-sidebar": JSON.stringify({ width: 320, collapsed: false }) },
  });
  await app.waitFor("id:side-nav-home");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(320);
  expect(nodeOf(app, "desktop-player")?.frame.x).toBe(320);
});

test("desktop sidebar: restores collapsed state from storage", async () => {
  const { app } = await openDesktop({
    storage: { "shiyin-token": TOKEN, "shiyin-sidebar": JSON.stringify({ width: 320, collapsed: true }) },
  });
  await app.waitFor("id:side-nav-home");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);
  // 折叠态再展开恢复存储的 320
  await app.press("id:side-collapse");
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(320);
});

test("desktop sidebar: malformed stored state falls back to defaults", async () => {
  const { app } = await openDesktop({
    storage: { "shiyin-token": TOKEN, "shiyin-sidebar": "{not json" },
  });
  await app.waitFor("id:side-nav-home");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
});

test("desktop sidebar: unmounting mid-drag does not leave a preview width", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  // 按住拖拽条向左拖 100px，预览 152px 时不松手
  await app.dragAndHold("id:sidebar-resize", { x: -100, y: 0 });
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(152);
  // 拖拽中缩到移动端宽度：侧栏卸载
  await app.setViewport(800, 900);
  await app.waitFor("id:tab-home");
  // 回到桌面宽度：恢复保存的 252px，而不是停在临时预览宽度
  await app.setViewport(1280, 900);
  await app.waitFor("id:side-nav-home");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
});

test("desktop sidebar: dragging past the collapse boundary shows the icon rail before release", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  await app.waitFor("id:side-playlist-pl1");

  // 按住向左拖过吸附阈值：鼠标未松开时已切换为 72px 图标栏
  await app.dragAndHold("id:sidebar-resize", { x: -160, y: 0 });
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);
  expect(app.texts("id:side-nav-home").join("")).not.toContain("首页");
  expect(app.shows("id:side-playlist-pl1")).toBe(false);

  // 松开鼠标后保持折叠
  await app.drop();
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);
  expect(app.texts("id:side-nav-home").join("")).not.toContain("首页");
});

test("desktop sidebar: dragging from the icon rail expands live before release", async () => {
  const { app } = await openDesktop();
  await app.waitFor("id:side-nav-home");
  await app.waitFor("id:side-playlist-pl1");

  // 先折叠为图标栏
  await app.press("id:side-collapse");
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);

  // 折叠态按住向右拖 40px（未过 60px 阈值）：仍保持图标栏
  await app.dragAndHold("id:sidebar-resize", { x: 40, y: 0 });
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(72);
  expect(app.texts("id:side-nav-home").join("")).not.toContain("首页");
  await app.drop();
  await app.waitFor("id:desktop-sidebar");

  // 再按住向右拖 80px（越过阈值）：鼠标未松开就已展开并显示文字
  await app.dragAndHold("id:sidebar-resize", { x: 80, y: 0 });
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
  expect(app.texts("id:side-nav-home").join("")).toContain("首页");
  expect(app.shows("id:side-playlist-pl1")).toBe(true);
  expect(app.accessibility("id:side-collapse")?.label).toBe("收起侧栏");

  // 松开鼠标后保持展开
  await app.drop();
  await app.waitFor("id:desktop-sidebar");
  expect(nodeOf(app, "desktop-sidebar")?.frame.width).toBe(252);
  expect(app.shows("id:side-playlist-pl1")).toBe(true);
});
