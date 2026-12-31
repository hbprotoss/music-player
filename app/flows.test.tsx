import { expect, open, test, type App, type LayoutTreeNode, type Platform, type StubRequest, type StubResponse } from "nsh/test";
import { BASE, fakeServer, makeUser, TOKEN, type FakeServer, type FakeServerOptions } from "./testFixtures";

const CLOCK_TIME = new Date("2026-12-29T09:00:00Z");

function headerOf(headers: Record<string, string> | undefined, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers ?? {})) {
    if (key.toLowerCase() === lower) return (headers ?? {})[key];
  }
  return undefined;
}

async function openApp(options: { server?: FakeServerOptions; storage?: Record<string, string>; platform?: Platform } = {}): Promise<{
  app: App;
  server: FakeServer;
}> {
  const server = fakeServer(options.server);
  const app = await open("./App.tsx", {
    clock: { time: CLOCK_TIME },
    storage: options.storage ?? null,
    network: server.routes,
    platform: options.platform ?? null,
  });
  return { app, server };
}

async function signIn(app: App, username = "lin", password = "secret", remember = false): Promise<void> {
  await app.waitFor("id:login-submit");
  await app.type("id:login-username", username);
  await app.type("id:login-password", password);
  if (remember) await app.press("id:login-remember");
  await app.press("id:login-submit");
  await app.waitFor("id:tab-home");
}

function parseStored(app: App, key: string): unknown {
  const raw = app.storage()[key];
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

async function waitStored(app: App, key: string, predicate: (value: unknown) => boolean): Promise<void> {
  await app.waitUntil(() => {
    const raw = app.storage()[key];
    if (raw === undefined) return false;
    try {
      return predicate(JSON.parse(raw) as unknown);
    } catch {
      return false;
    }
  });
}

async function waitStoredRaw(app: App, key: string, expected: string): Promise<void> {
  await app.waitUntil(() => app.storage()[key] === expected);
}

function audioOpens(app: App): string[] {
  return app
    .audio()
    .filter((c) => c.command === "open")
    .map((c) => c.src);
}

function lastAudioOf(app: App, command: string) {
  const calls = app.audio().filter((c) => c.command === command);
  return calls[calls.length - 1];
}

/** 歌词行在窗口中的 y 坐标（随滚动偏移移动） */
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

/* ==========================================================================
   登录 / 会话
   ========================================================================== */
test("login: validation, error message, remember me and bearer auth", async () => {
  const { app } = await openApp();
  await app.waitFor("id:login-submit");

  // 空表单：本地校验，不发请求
  await app.press("id:login-submit");
  await app.waitFor("id:login-error");
  expect(app.texts("id:login-error")).toEqual(["请输入用户名和密码"]);
  expect(app.requests().filter((r) => r.url.endsWith("/api/auth/login")).length).toBe(0);

  // 密码错误：显示后端返回的提示
  await app.type("id:login-username", "lin");
  await app.type("id:login-password", "wrong");
  await app.press("id:login-submit");
  await app.waitFor("text:用户名或密码错误");
  expect(app.shows("id:tab-home")).toBe(false);

  // 正确密码 + 记住我
  await app.clear("id:login-password");
  await app.type("id:login-password", "secret");
  await app.press("id:login-remember");
  await app.press("id:login-submit");
  await app.waitFor("id:tab-home");

  const loginReqs = app.requests().filter((r) => r.method === "POST" && r.url.endsWith("/api/auth/login"));
  expect(loginReqs.length).toBe(2);
  const last = loginReqs[1];
  expect(headerOf(last.headers, "x-session-token")).toBe("1");
  expect(JSON.parse(last.body ?? "{}")).toEqual({ username: "lin", password: "secret", remember: true });

  await waitStoredRaw(app, "shiyin-token", TOKEN);
  await app.waitFor("id:mood-foryou");
  const starred = app.requests().find((r) => r.url.endsWith("/api/starred"));
  expect(headerOf(starred?.headers, "authorization")).toBe(`Bearer ${TOKEN}`);
  expect(app.texts().some((t) => t.includes("阿林"))).toBe(true);
});

test("login: an old server without token support shows a clear error instead of a session loop", async () => {
  const { app } = await openApp({ server: { omitToken: true } });
  await app.waitFor("id:login-submit");
  await app.type("id:login-username", "lin");
  await app.type("id:login-password", "secret");
  await app.press("id:login-remember");
  await app.press("id:login-submit");

  await app.waitFor("id:login-error");
  expect(app.texts("id:login-error")).toEqual(["服务端未返回登录令牌，请更新并重启后端服务"]);
  expect(app.shows("id:tab-home")).toBe(false);
  expect(app.shows("id:login-submit")).toBe(true);
  expect(app.texts()).not.toContain("登录已失效，请重新登录");
  expect(app.storage()["shiyin-token"]).toBeUndefined();
  expect(app.storage()["shiyin-last-user"]).toBeUndefined();
});

test("session: stored token restores the user; revoked token returns to login", async () => {
  const restored = await openApp({ storage: { "shiyin-token": TOKEN } });
  await restored.app.waitFor("id:tab-home");
  expect(restored.app.shows("id:login-submit")).toBe(false);
  const sessionReq = restored.app.requests().find((r) => r.url.endsWith("/api/auth/session"));
  expect(headerOf(sessionReq?.headers, "authorization")).toBe(`Bearer ${TOKEN}`);
  expect(restored.app.requests().some((r) => r.url.endsWith("/api/auth/login"))).toBe(false);
  await restored.app.waitFor("id:mood-foryou");
  expect(restored.app.texts().some((t) => t.includes("阿林"))).toBe(true);

  const revoked = await openApp({ storage: { "shiyin-token": "revoked-token" } });
  await revoked.app.waitFor("id:login-submit");
  await revoked.app.waitUntil(() => revoked.app.storage()["shiyin-token"] === undefined);
  expect(revoked.app.shows("id:tab-home")).toBe(false);
});

test("session: failed session check falls back to the cached last user", async () => {
  const { app } = await openApp({
    server: {
      failure: { match: "/api/auth/session", status: 502, code: "upstream_error", message: "服务暂时不可用" },
    },
    storage: {
      "shiyin-token": TOKEN,
      "shiyin-last-user": JSON.stringify(makeUser({ displayName: "缓存用户" })),
    },
  });
  await app.waitFor("id:tab-home");
  expect(app.shows("id:login-submit")).toBe(false);
  await app.waitFor("id:mood-foryou");
  expect(app.texts().some((t) => t.includes("缓存用户"))).toBe(true);
  // 非 401 的失败不清除本地令牌
  await waitStoredRaw(app, "shiyin-token", TOKEN);
});

test("session: a 401 mid-session clears the session and returns to login", async () => {
  const { app, server } = await openApp();
  await signIn(app);
  server.state.token = "rotated-token";
  await app.press("id:tab-library");
  await app.waitFor("id:login-submit");
  expect(app.texts()).toContain("登录已失效，请重新登录");
  await app.waitUntil(() => app.storage()["shiyin-last-user"] === undefined);
  expect(app.shows("id:tab-home")).toBe(false);
});

test("session: a saved server address is restored on the next launch", async () => {
  // 登录时填写自定义服务器地址（缺少协议、带末尾斜杠）：规范化后保存并用于请求
  const first = await openApp();
  await first.app.waitFor("id:login-submit");
  await first.app.clear("id:login-server");
  await first.app.type("id:login-server", "192.168.1.20:8787/");
  await first.app.type("id:login-username", "lin");
  await first.app.type("id:login-password", "secret");
  await first.app.press("id:login-remember");
  await first.app.press("id:login-submit");
  await first.app.waitFor("id:tab-home");
  expect(first.app.requests().some((r) => r.url === "http://192.168.1.20:8787/api/auth/login")).toBe(true);

  // 重启后：记住的令牌请求发往保存的服务器地址
  const restarted = await openApp({ storage: first.app.storage() });
  await restarted.app.waitFor("id:tab-home");
  const sessionReq = restarted.app.requests().find((r) => r.url.endsWith("/api/auth/session"));
  expect(sessionReq?.url).toBe("http://192.168.1.20:8787/api/auth/session");

  // 未登录时登录页回填保存的服务器地址
  const loggedOut = await openApp({ storage: { "shiyin-server": "http://192.168.1.20:8787" } });
  await loggedOut.app.waitFor("id:login-submit");
  expect(loggedOut.app.value("id:login-server")).toBe("http://192.168.1.20:8787");
});

/* ==========================================================================
   首页 / 资料 / 主题
   ========================================================================== */
test("home: mood chips switch featured albums; profile shows account info and theme switching", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.waitFor("id:mood-foryou");
  expect(app.shows("id:album-al1")).toBe(true);
  expect(app.shows("id:album-al2")).toBe(true);

  await app.press("id:mood-night");
  await app.waitFor("id:album-al2", { state: "gone" });
  expect(app.shows("id:album-al1")).toBe(true);
  expect(app.requests().some((r) => r.url.endsWith("/api/moods/night"))).toBe(true);

  await app.press("id:mood-morning");
  await app.waitFor("id:album-al1", { state: "gone" });
  expect(app.shows("id:album-al2")).toBe(true);

  await app.press("id:home-profile");
  await app.waitFor("id:profile-username");
  expect(app.texts()).toContain("账号资料");
  expect(app.texts("id:profile-username")).toEqual(["lin"]);
  expect(app.texts()).toContain("成员");
  expect(app.texts()).toContain("已绑定");
  expect(app.texts().some((t) => t.includes("lin_nd"))).toBe(true);
  expect(app.shows("id:profile-admin-hint")).toBe(false);

  // 主题偏好保存在本机，并立即切换调色板（主按钮用 accent 色）
  expect((app.viewStyle("id:profile-save")?.backgroundColor ?? "").toLowerCase()).toBe("#b83c0bff");
  await app.press("id:theme-dark");
  await waitStoredRaw(app, "shiyin-theme", "dark");
  expect((app.viewStyle("id:profile-save")?.backgroundColor ?? "").toLowerCase()).toBe("#ff6b3dff");
  await app.press("id:theme-light");
  await waitStoredRaw(app, "shiyin-theme", "light");
  expect((app.viewStyle("id:profile-save")?.backgroundColor ?? "").toLowerCase()).toBe("#b83c0bff");
  await app.press("id:theme-system");
  await waitStoredRaw(app, "shiyin-theme", "system");

  await app.press("id:profile-back");
  await app.waitFor("id:tab-home");
});

test("profile: admin sees the web-only admin hint", async () => {
  const { app } = await openApp({
    server: { user: { username: "root", displayName: "管理员", role: "admin" } },
  });
  await signIn(app, "root");
  await app.press("id:home-profile");
  await app.waitFor("id:profile-admin-hint");
  expect(app.texts().some((t) => t.includes("/admin/users"))).toBe(true);
  expect(app.texts()).toContain("管理员");
  expect(app.shows("text:账号管理控制台")).toBe(false);
});

/* ==========================================================================
   音乐库 / 歌单 / 专辑 / 歌手
   ========================================================================== */
test("library: sorting, album detail, playlist detail, collection like and artist filter", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  expect(app.texts().some((t) => t.includes("3 首歌曲 · 2 张专辑 · 1 个歌单"))).toBe(true);

  // 默认顺序：t1 → t2 → t3
  const y1 = app.layout("id:track-t1")?.y ?? 0;
  const y2 = app.layout("id:track-t2")?.y ?? 0;
  const y3 = app.layout("id:track-t3")?.y ?? 0;
  expect(y1 < y2 && y2 < y3).toBe(true);

  // 排序：最近添加 → 按歌名 → 按时长
  await app.press("id:lib-sort-inline");
  expect(app.shows("text:按歌名")).toBe(true);
  await app.press("id:lib-sort-inline");
  expect(app.shows("text:按时长")).toBe(true);
  const d2 = app.layout("id:track-t2")?.y ?? 0;
  const d1 = app.layout("id:track-t1")?.y ?? 0;
  const d3 = app.layout("id:track-t3")?.y ?? 0;
  expect(d2 < d1 && d1 < d3).toBe(true);

  // 主题切换按钮（浅色 → 深色）
  await app.press("id:lib-theme");
  await waitStoredRaw(app, "shiyin-theme", "dark");
  expect(app.accessibility("id:lib-theme")?.label).toBe("切换到浅色主题");
  await app.press("id:lib-theme");
  await waitStoredRaw(app, "shiyin-theme", "light");

  // 专辑详情
  await app.press("id:lib-tab-albums");
  await app.waitFor("id:album-al1");
  expect(app.shows("id:album-al2")).toBe(true);
  await app.press("id:album-al1");
  await app.waitFor("id:collection-play-all");
  expect(app.texts()).toContain("夜色温柔");
  expect(app.texts()).toContain("ALBUM · 2023");
  expect(app.texts()).toContain("林深处");
  expect(
    app.texts().some((t) => t.includes("2 首 · 8 分钟") && t.includes("2023 年发行")),
  ).toBe(true);
  expect(app.texts()).toContain("专辑");
  expect(app.shows("id:collection-track-0")).toBe(true);
  expect(app.shows("id:collection-track-1")).toBe(true);

  // 收藏 / 取消收藏专辑
  await app.press("id:collection-like");
  await app.waitFor("text:已收藏");
  await waitStored(app, "shiyin-liked-collections", (v) => Array.isArray(v) && v.includes("album:al1"));
  const starReq = app.requests().find((r) => r.method === "PUT" && r.url.endsWith("/api/star"));
  expect(JSON.parse(starReq?.body ?? "{}")).toEqual({ id: "al1", type: "album", starred: true });
  await app.press("id:collection-like");
  await app.waitFor("text:已取消收藏");
  await waitStored(app, "shiyin-liked-collections", (v) => Array.isArray(v) && v.length === 0);

  // 播放专辑第二首 → 进入正在播放页，队列来自专辑
  await app.press("id:collection-track-1");
  await app.waitFor("id:np-play");
  expect(audioOpens(app).some((src) => src.includes("/api/tracks/t3/audio?st=" + TOKEN))).toBe(true);
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { sourceKind?: string; sourceId?: string; sourceLabel?: string; index?: number; queue?: string[] };
    return (
      p.sourceKind === "album" &&
      p.sourceId === "al1" &&
      p.sourceLabel === "来自专辑《夜色温柔》" &&
      p.index === 1 &&
      JSON.stringify(p.queue) === JSON.stringify(["t1", "t3"])
    );
  });
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:collection-play-all");
  expect(app.shows("id:mini-player")).toBe(true);

  // 播放全部 → 第一首
  await app.press("id:collection-play-all");
  await app.waitFor("id:np-play");
  expect(app.texts()).toContain("夜行列车");
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:collection-play-all");
  await app.press("id:collection-back");
  await app.waitFor("id:lib-tab-albums");

  // 歌单详情
  await app.press("id:lib-tab-playlists");
  await app.waitFor("id:playlist-pl1");
  await app.press("id:playlist-pl1");
  await app.waitFor("id:collection-play-all");
  expect(app.texts()).toContain("深夜电台 Vol.12");
  expect(app.texts()).toContain("给失眠的人");
  expect(app.texts()).toContain("lin");
  expect(
    app.texts().some((t) => t.includes("3 首 · 11 分钟") && t.includes("公开歌单")),
  ).toBe(true);
  expect(app.texts()).toContain("歌单");

  // 随机播放歌单
  await app.press("id:collection-shuffle");
  await app.waitFor("id:np-play");
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { sourceKind?: string; sourceId?: string; sourceLabel?: string; shuffle?: boolean };
    return (
      p.sourceKind === "playlist" &&
      p.sourceId === "pl1" &&
      p.sourceLabel === "来自歌单 · 深夜电台 Vol.12" &&
      p.shuffle === true
    );
  });
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:collection-back");
  await app.press("id:collection-back");
  await app.waitFor("id:lib-tab-playlists");

  // 歌手页签 → 点击歌手筛选歌曲 → 清除筛选
  await app.press("id:lib-tab-artists");
  await app.waitFor("id:artist-ar1");
  expect(app.shows("id:artist-ar2")).toBe(true);
  expect(app.texts()).toContain("2 首歌 · 1 张专辑");
  expect(app.texts()).toContain("1 首歌 · 1 张专辑");
  await app.press("id:artist-ar1");
  await app.waitFor("id:track-t1");
  expect(app.texts()).toContain("林深处 的歌曲");
  await app.waitFor("id:track-t2", { state: "gone" });
  expect(app.shows("id:track-t3")).toBe(true);
  await app.press("id:lib-clear-filter");
  await app.waitFor("id:track-t2");
  expect(app.texts()).toContain("全部歌曲");
});

/* ==========================================================================
   搜索 / 歌手详情 / 搜索历史
   ========================================================================== */
test("search: discover blocks, debounced results, artist page, recent history and no-result state", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-search");
  await app.waitFor("text:民谣");
  expect(app.shows("text:流行")).toBe(true);
  expect(app.shows("id:album-al1")).toBe(true);
  expect(app.shows("id:album-al2")).toBe(true);
  expect(app.shows("text:还没有搜索记录，试试下面的曲风吧")).toBe(true);

  // 输入 → 防抖搜索 → 结果分组（回车提交会记入历史）
  await app.type("id:search-input", "夜");
  await app.submit("id:search-input");
  await app.waitFor("id:track-t1");
  await waitStored(app, "shiyin-recent-search", (v) => JSON.stringify(v) === JSON.stringify(["夜"]));
  expect(app.shows("id:track-t3")).toBe(true);
  expect(app.shows("id:track-t2")).toBe(false);
  expect(app.shows("id:album-al1")).toBe(true);
  expect(app.shows("id:search-artist-ar1")).toBe(false);
  const searchUrls = app.requests().filter((r) => r.url.includes("/api/search?"));
  expect(searchUrls.length).toBe(1);
  expect(searchUrls[0].url.includes("type=all")).toBe(true);

  // 清空后搜索歌手 → 点进歌手页 → 播放歌手歌曲
  await app.clear("id:search-input");
  await app.type("id:search-input", "林");
  await app.waitFor("id:search-artist-ar1");
  expect(app.shows("id:track-t1")).toBe(true);
  expect(app.shows("id:track-t3")).toBe(true);
  expect(app.shows("id:album-al1")).toBe(true);
  await app.press("id:search-artist-ar1");
  await app.waitFor("id:artist-back");
  expect(app.texts()).toContain("ARTIST · 歌手");
  expect(app.texts()).toContain("林深处");
  expect(app.texts()).toContain("1 张专辑 · 2 首歌曲");
  expect(app.shows("id:album-al1")).toBe(true);
  expect(app.shows("id:track-t1")).toBe(true);
  expect(app.shows("id:track-t3")).toBe(true);
  await app.press("id:track-t1");
  await app.waitFor("id:np-play");
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { sourceLabel?: string };
    return p.sourceLabel === "来自歌手 · 林深处";
  });
  expect(audioOpens(app).some((src) => src.includes("/api/tracks/t1/audio"))).toBe(true);
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:artist-back");
  await app.press("id:artist-back");
  await app.waitFor("id:search-artist-ar1");

  // 搜索并播放歌曲 → 记入历史（来自搜索）
  await app.clear("id:search-input");
  await app.type("id:search-input", "潮汐");
  await app.waitFor("id:track-t2");
  expect(app.shows("id:track-t1")).toBe(false);
  await app.press("id:track-t2");
  await waitStored(app, "shiyin-recent-search", (v) => JSON.stringify(v) === JSON.stringify(["潮汐", "夜"]));
  await waitStored(app, "shiyin-player", (v) => (v as { sourceLabel?: string }).sourceLabel === "来自搜索 · 潮汐");
  expect(audioOpens(app).some((src) => src.includes("/api/tracks/t2/audio"))).toBe(true);

  // 清空输入 → 历史搜索 → 清空历史
  await app.press("id:search-clear");
  expect(app.value("id:search-input")).toBe("");
  await app.waitFor("id:recent-潮汐");
  expect(app.shows("id:recent-夜")).toBe(true);
  await app.press("id:search-clear-history");
  await app.waitFor("text:还没有搜索记录，试试下面的曲风吧");
  await waitStored(app, "shiyin-recent-search", (v) => JSON.stringify(v) === JSON.stringify([]));

  // 无结果 → 曲风快捷搜索
  await app.type("id:search-input", "zzzz");
  await app.waitFor("text:没有找到「zzzz」");
  expect(app.shows("text:民谣")).toBe(true);
  await app.press("text:民谣");
  await app.waitFor("text:没有找到「民谣」");
  expect(app.value("id:search-input")).toBe("民谣");
  await waitStored(app, "shiyin-recent-search", (v) => Array.isArray(v) && v[0] === "民谣");
});

/* ==========================================================================
   播放控制 / 正在播放页 / 队列抽屉
   ========================================================================== */
test("now playing: audio commands, like, shuffle/repeat, wave seek, queue sheet and home continue card", async () => {
  const { app, server } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t2");
  await app.press("id:track-t2");
  await app.waitFor("id:mini-player");

  const firstOpen = app.audio()[0];
  expect(firstOpen.command).toBe("open");
  expect(firstOpen.src).toBe(`${BASE}/api/tracks/t2/audio?st=${TOKEN}`);
  expect(firstOpen.volume).toBe(0.8);
  expect(app.audio().some((c) => c.command === "resume")).toBe(true);

  // 迷你播放器：暂停 / 继续
  await app.press("id:mini-toggle");
  expect(lastAudioOf(app, "pause")).toBeTruthy();
  expect(app.accessibility("id:mini-toggle")?.label).toBe("播放");
  await app.press("id:mini-toggle");
  await app.waitUntil(() => app.audio().filter((c) => c.command === "resume").length >= 2);
  expect(app.accessibility("id:mini-toggle")?.label).toBe("暂停");

  // 打开正在播放页
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");
  expect(app.texts()).toContain("正在播放");
  expect(app.texts()).toContain("来自音乐库");
  expect(app.texts()).toContain("潮汐来信");
  expect(app.texts()).toContain("苏晚 · 专辑《海边的房间》");
  expect(app.texts()).toContain("MP3 · 320k");

  // 喜欢 / 取消喜欢
  await app.press("id:np-like");
  await waitStored(app, "shiyin-liked", (v) => JSON.stringify(v) === JSON.stringify(["t2"]));
  const starReq = app.requests().find((r) => r.method === "PUT" && r.url.endsWith("/api/star"));
  expect(JSON.parse(starReq?.body ?? "{}")).toEqual({ id: "t2", type: "song", starred: true });
  expect(server.state.starred.song).toEqual(["t2"]);
  expect(app.accessibility("id:np-like")?.pressed).toBe("true");
  await app.press("id:np-like");
  await waitStored(app, "shiyin-liked", (v) => JSON.stringify(v) === JSON.stringify([]));
  expect(app.accessibility("id:np-like")?.pressed).toBe("false");

  // 下一首 / 上一首
  await app.press("id:np-next");
  await app.waitUntil(() => audioOpens(app).some((src) => src.includes("/api/tracks/t3/audio")));
  expect(app.texts()).toContain("城市微光");
  expect(app.texts()).toContain("FLAC · 无损");
  await app.press("id:np-prev");
  await app.waitUntil(() => audioOpens(app).filter((src) => src.includes("/api/tracks/t2/audio")).length >= 2);
  expect(app.texts()).toContain("潮汐来信");

  // 随机 / 循环
  await app.press("id:np-shuffle");
  await waitStored(app, "shiyin-player", (v) => (v as { shuffle?: boolean }).shuffle === true);
  await app.press("id:np-shuffle");
  await waitStored(app, "shiyin-player", (v) => (v as { shuffle?: boolean }).shuffle === false);

  expect(app.accessibility("id:np-repeat")?.label).toBe("列表循环");
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("单曲循环");
  expect(app.accessibility("id:np-repeat")?.pressed).toBe("true");
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("不循环");
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("列表循环");

  // 播放 / 暂停
  await app.press("id:np-play");
  expect(app.accessibility("id:np-play")?.label).toBe("播放");
  const pausesBefore = app.audio().filter((c) => c.command === "pause").length;
  expect(pausesBefore).toBeGreaterThanOrEqual(2);
  await app.press("id:np-play");
  expect(app.accessibility("id:np-play")?.label).toBe("暂停");

  // 按住波形中间 → 跳到一半（滑块用 responder 手势）
  const wave = app.layout("id:np-wave");
  expect(wave).not.toBeNull();
  if (wave) {
    await app.touch([
      {
        id: 1,
        actions: [
          { type: "down", target: "id:np-wave", position: { x: wave.width * 0.5, y: wave.height * 0.5 } },
          { type: "up" },
        ],
      },
    ]);
    const seek = lastAudioOf(app, "seek");
    expect(seek).toBeTruthy();
    expect(Math.abs((seek?.position ?? 0) - 30) < 3).toBe(true);
  }

  // 音量滑块：点击 50% 处 → 音频音量与本地存储同步
  const npVolume = app.layout("id:np-volume");
  expect(npVolume).not.toBeNull();
  if (npVolume) {
    await app.touch([
      {
        id: 1,
        actions: [
          { type: "down", target: "id:np-volume", position: { x: npVolume.width * 0.5, y: npVolume.height * 0.5 } },
          { type: "up" },
        ],
      },
    ]);
    await app.waitUntil(() => app.accessibility("id:np-volume")?.value === "50%");
    expect(lastAudioOf(app, "set")?.volume).toBe(0.5);
    await waitStored(app, "shiyin-volume", (v) => v === 0.5);
  }

  // 队列抽屉：列出接下来播放、点播、编辑移除、随机与相似开关
  await app.press("id:np-queue");
  await app.waitFor("id:queue-sheet");
  await app.waitFor("id:queue-item-2");
  expect(app.shows("id:queue-item-0")).toBe(true);
  await app.press("id:queue-item-2");
  await app.waitFor("id:queue-sheet", { state: "gone" });
  await app.waitUntil(() => audioOpens(app).some((src) => src.includes("/api/tracks/t3/audio")));
  expect(app.texts()).toContain("城市微光");

  await app.press("id:np-queue");
  await app.waitFor("id:queue-sheet");
  await app.waitFor("id:queue-item-1");
  await app.press("id:queue-edit");
  await app.waitFor("id:queue-remove-0");
  await app.press("id:queue-remove-0");
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { queue?: string[]; index?: number };
    return JSON.stringify(p.queue) === JSON.stringify(["t2", "t3"]) && p.index === 1;
  });
  await app.press("id:queue-shuffle");
  await waitStored(app, "shiyin-player", (v) => (v as { shuffle?: boolean }).shuffle === true);
  expect(app.accessibility("id:queue-similar")?.checked).toBe("true");
  await app.press("id:queue-similar");
  expect(app.accessibility("id:queue-similar")?.checked).toBe("false");
  await app.press("id:queue-close");
  await app.waitFor("id:queue-sheet", { state: "gone" });

  // 关闭随机，收起播放页回到音乐库
  await app.press("id:np-shuffle");
  await waitStored(app, "shiyin-player", (v) => (v as { shuffle?: boolean }).shuffle === false);
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:mini-player");
  expect(app.texts()).toContain("城市微光");

  // 首页「继续聆听」卡片
  await app.press("id:tab-home");
  await app.waitFor("id:continue-play");
  expect(app.texts()).toContain("继续聆听");
  await app.press("id:continue-play");
  expect(app.accessibility("id:continue-play")?.label).toBe("播放 城市微光");
  await app.press("id:continue-play");
  expect(app.accessibility("id:continue-play")?.label).toBe("暂停 城市微光");
  await app.press("id:continue-open");
  expect(app.accessibility("id:continue-play")?.label).toBe("播放 城市微光");
});

test("now playing: dragging the wave scrubs continuously between bars", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t2");
  await app.press("id:track-t2");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");

  const wave = app.layout("id:np-wave");
  expect(wave).not.toBeNull();
  if (!wave) return;
  const ratios = [0.137, 0.251, 0.433, 0.617];
  const y = wave.height * 0.5;
  await app.touch([
    {
      id: 1,
      actions: [
        { type: "down", target: "id:np-wave", position: { x: wave.width * ratios[0], y } },
        ...ratios.slice(1).map((r) => ({ type: "move" as const, position: { x: wave.width * r, y } })),
        { type: "up" },
      ],
    },
  ]);
  // 每次移动都按连续比例跳转，而不是吸附到波形条（54 条时每条约 1.85%）
  const seeks = app
    .audio()
    .filter((c) => c.command === "seek")
    .map((c) => c.position ?? 0);
  expect(seeks.length).toBe(ratios.length);
  for (let i = 0; i < ratios.length; i++) {
    expect(Math.abs(seeks[i] - ratios[i] * 60)).toBeLessThan(0.5);
  }
  expect(app.accessibility("id:np-wave")?.value).toBe("62%");
});

test("now playing: overlay slides over the main page which stays visible behind it", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");

  // 入场动画过程中底层主界面保持可见（整窗叠加层，主界面不变黑），并由遮罩变暗
  app.clock?.pause();
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");
  expect(app.shows("id:lib-tab-all")).toBe(true);
  expect(app.shows("id:mini-player")).toBe(true);
  expect(app.shows("id:immersive-scrim")).toBe(true);
  app.clock?.resume();

  // 收起动画结束后仍在原主界面
  await app.press("id:np-close");
  await app.waitUntil(() => !app.shows("id:np-play"));
  expect(app.shows("id:lib-tab-all")).toBe(true);
  expect(app.shows("id:mini-player")).toBe(true);
  expect(app.shows("id:immersive-scrim")).toBe(false);
});

test("queue sheet: on the web build the sheet plays its slide-out before it is removed", async () => {
  const { app } = await openApp({ platform: "web" });
  await app.waitFor("id:login-submit");
  // 网页版默认与站点同源：无头环境里没有站点地址，显式填写测试服务器
  await app.type("id:login-server", BASE);
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");
  await app.press("id:np-queue");
  await app.waitFor("id:queue-sheet");
  // 入场滑入结束后弹层完全可见
  await app.waitUntil(() => app.viewStyle("id:queue-sheet")?.effectiveOpacity === 1);

  // 点击弹层外（遮罩左上角）收起：先播放与入场相反的下滑动画，动画期间抽屉仍在，播完才移除
  await app.press("id:queue-backdrop", { position: { x: 10, y: 10 } });
  expect(app.shows("id:queue-sheet")).toBe(true);
  expect(app.viewStyle("id:queue-sheet")?.effectiveOpacity).toBe(0);
  await app.waitFor("id:queue-sheet", { state: "gone" });
});

test("now playing: dragging the cover down past the threshold closes it, otherwise it snaps back", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");

  // 小幅拖动：松手后回弹，仍停留在正在播放页
  await app.drag("id:np-cover-drag", { x: 0, y: 40 });
  expect(app.shows("id:np-play")).toBe(true);

  // 拖动超过阈值：松手后收起返回主界面
  await app.drag("id:np-cover-drag", { x: 0, y: 300 });
  await app.waitUntil(() => !app.shows("id:np-play"));
  expect(app.shows("id:lib-tab-all")).toBe(true);
  expect(app.shows("id:mini-player")).toBe(true);
});

/* ==========================================================================
   歌词
   ========================================================================== */
test("lyrics: synced lines highlight, translation toggle, tap-to-seek and empty lyrics", async () => {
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

  expect(app.shows("text:夜色漫过站台")).toBe(true);
  expect(app.shows("text:灯火一盏盏亮起来")).toBe(true);
  expect(app.shows("text:我们沿着铁轨慢慢走")).toBe(true);
  expect(app.shows("text:风把远方吹得很近")).toBe(true);
  expect(app.shows("text:Night spills over the platform")).toBe(true);
  expect(app.shows("text:We walk slowly along the rails")).toBe(true);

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

  // 点击第三句 → 跳到 10s，并高亮该句
  await app.press("id:lyric-line-2");
  await app.waitUntil(() => app.accessibility("id:lyric-line-2")?.selected === true);
  expect(app.accessibility("id:lyric-line-0")?.selected).toBe(false);
  const seek = lastAudioOf(app, "seek");
  expect(seek?.position).toBe(10);

  // 下一首（t2 没有歌词）→ 空歌词提示
  await app.press("id:lyrics-next");
  await app.waitFor("text:这首歌暂时没有歌词");
  expect(app.texts().some((t) => t.includes("潮汐来信"))).toBe(true);

  // 返回正在播放页
  await app.press("id:lyrics-close");
  await app.waitFor("id:np-play");
  expect(app.texts()).toContain("潮汐来信");
});

test("lyrics: mobile lyric list animates in even when lyrics load after the page is shown", async () => {
  const server = fakeServer();
  let releaseLyrics: (() => void) | undefined;
  const lyricsGate = new Promise<void>((resolve) => {
    releaseLyrics = resolve;
  });
  const network: Record<string, (req: StubRequest) => StubResponse | Promise<StubResponse>> = {};
  for (const [key, route] of Object.entries(server.routes)) {
    network[key] = (req) => {
      if (req.method === "GET" && req.url.includes("/api/tracks/t1/lyrics")) {
        return lyricsGate.then(() => route(req));
      }
      return route(req);
    };
  }
  const app = await open("./App.tsx", { clock: { time: CLOCK_TIME }, storage: null, network });
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-lyrics");

  // 暂停时钟：页面与歌词列表各自等待下一帧才开始入场
  app.clock?.pause();
  await app.press("id:np-lyrics");
  await app.waitFor("id:lyrics-close");
  releaseLyrics?.();
  await app.waitFor("id:lyric-line-0");

  // 歌词晚于页面首帧到达：列表首次出现时仍是隐藏状态，下一帧才开始入场
  expect(app.viewStyle("id:lyric-line-0")?.effectiveOpacity).toBe(0);
  app.clock?.resume();
  await app.wait(700);
  expect(app.viewStyle("id:lyric-line-0")?.effectiveOpacity).toBe(1);
});

test("lyrics: load failure shows the message and retry", async () => {
  const { app } = await openApp({
    server: {
      failure: { match: "/api/tracks/t1/lyrics", status: 500, code: "upstream_error", message: "歌词服务暂时不可用" },
    },
  });
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t1");
  await app.press("id:track-t1");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-lyrics");
  await app.press("id:np-lyrics");
  await app.waitFor("text:歌词加载失败");
  expect(app.shows("text:歌词服务暂时不可用")).toBe(true);
  expect(app.shows("id:lyrics-retry")).toBe(true);
  await app.press("id:lyrics-retry");
  await app.waitUntil(
    () => app.requests().filter((r) => r.url.includes("/api/tracks/t1/lyrics")).length >= 2,
  );
  expect(app.shows("text:歌词加载失败")).toBe(true);
});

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

test("lyrics: auto-follow resumes after the pause even when the active line did not change", async () => {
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

  // 暂停播放，播放进度不再推进
  await app.press("id:lyrics-play");
  await app.waitUntil(() => app.accessibility("id:lyrics-play")?.label === "播放");
  const startY = lyricY(app, 0);
  await app.scroll("id:lyric-line-0", 120);
  const draggedY = lyricY(app, 0);
  expect(draggedY).toBeLessThan(startY - 60);

  // 当前行没有变化，3 秒后仍要滚回当前行
  await app.clock!.runFor(3200);
  await app.waitUntil(() => Math.abs(lyricY(app, 0) - startY) < 2);
});

/* ==========================================================================
   资料保存 / 退出登录
   ========================================================================== */
test("profile: save display name and avatar; logout clears session and returns to login", async () => {
  const { app, server } = await openApp();
  await signIn(app);
  await app.press("id:home-profile");
  await app.waitFor("id:profile-username");

  // 空显示名：本地校验
  await app.clear("id:profile-display-name");
  await app.press("id:profile-save");
  await app.waitFor("id:profile-error");
  expect(app.texts("id:profile-error")).toEqual(["显示名不能为空"]);
  expect(app.requests().some((r) => r.method === "PUT" && r.url.endsWith("/api/me"))).toBe(false);

  // 保存新显示名与头像
  await app.type("id:profile-display-name", "夜航");
  await app.press("id:avatar-mist");
  expect(app.accessibility("id:avatar-mist")?.selected).toBe(true);
  expect(app.accessibility("id:avatar-dusk")?.selected).toBe(false);
  await app.press("id:profile-save");
  await app.waitFor("text:已保存");
  const meReq = app.requests().find((r) => r.method === "PUT" && r.url.endsWith("/api/me"));
  expect(JSON.parse(meReq?.body ?? "{}")).toEqual({ displayName: "夜航", avatar: "mist" });
  expect(server.state.user.displayName).toBe("夜航");
  expect(server.state.user.avatar).toBe("mist");
  expect(app.value("id:profile-display-name")).toBe("夜航");

  // 返回首页：问候语已更新
  await app.press("id:profile-back");
  await app.waitFor("id:tab-home");
  expect(app.texts().some((t) => t.includes("夜航"))).toBe(true);

  // 退出登录
  await app.press("id:home-profile");
  await app.waitFor("id:profile-logout");
  await app.press("id:profile-logout");
  await app.waitFor("id:login-submit");
  expect(app.texts()).toContain("已退出登录");
  expect(app.requests().some((r) => r.method === "POST" && r.url.endsWith("/api/auth/logout"))).toBe(true);
  await app.waitUntil(
    () =>
      app.storage()["shiyin-last-user"] === undefined &&
      app.storage()["shiyin-token"] === undefined &&
      app.storage()["shiyin-player"] === undefined,
  );
  expect(parseStored(app, "shiyin-liked")).toEqual([]);
});

/* ==========================================================================
   曲终行为
   ========================================================================== */
test("playback: a restored position is not seeked before playback starts", async () => {
  const saved = {
    queue: ["t1"],
    index: 0,
    position: 24,
    shuffle: false,
    repeat: "list",
    sourceLabel: "来自音乐库",
    tracks: {
      t1: {
        id: "t1",
        title: "夜行列车",
        artist: "林深处",
        album: "夜色温柔",
        duration: 214,
        starred: false,
      },
    },
  };
  const { app } = await openApp({
    storage: { "shiyin-token": TOKEN, "shiyin-player": JSON.stringify(saved) },
  });
  await app.waitFor("id:mini-player");
  expect(app.texts()).toContain("夜行列车");

  await app.press("id:mini-toggle");
  await app.waitUntil(() => app.audio().some((c) => c.command === "resume"));
  // 续播位置要等真正开始播放（progress）后再跳转：加载完成时 seek 会中止 Windows 上的初始解码
  expect(app.audio().some((c) => c.command === "seek")).toBe(false);
  expect(app.audio().some((c) => c.command === "open" && c.src.includes("/t1/audio"))).toBe(true);
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");
  expect(app.texts()).toContain("0:24");
});

test("playback: track end follows repeat mode (one / off / list)", async () => {
  const { app } = await openApp();
  await signIn(app);
  await app.press("id:tab-library");
  await app.waitFor("id:track-t2");
  await app.press("id:track-t2");
  await app.waitFor("id:mini-player");
  await app.press("id:mini-open");
  await app.waitFor("id:np-play");

  // 单曲循环：播完从头再播同一首（不换源）
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("单曲循环");
  const resumesBefore = app.audio().filter((c) => c.command === "resume").length;
  await app.endAudio();
  await app.waitUntil(() => app.audio().filter((c) => c.command === "resume").length > resumesBefore);
  expect(audioOpens(app).filter((src) => src.includes("/t2/audio")).length).toBe(1);
  expect(app.texts()).toContain("潮汐来信");

  // 不循环：切到最后一首，播完停在结尾
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("不循环");
  await app.press("id:np-next");
  await app.waitUntil(() => audioOpens(app).some((src) => src.includes("/t3/audio")));
  expect(app.texts()).toContain("城市微光");
  await app.endAudio();
  await app.waitUntil(() => app.accessibility("id:np-play")?.label === "播放");
  expect(app.texts()).toContain("城市微光");

  // 列表循环：播完最后一首绕回队首
  await app.press("id:np-repeat");
  expect(app.accessibility("id:np-repeat")?.label).toBe("列表循环");
  await app.press("id:np-play");
  await app.waitUntil(() => app.accessibility("id:np-play")?.label === "暂停");
  await app.endAudio();
  await app.waitUntil(() => audioOpens(app).some((src) => src.includes("/t1/audio")));
  expect(app.texts()).toContain("夜行列车");
});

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

test("favorites: library load failure shows an error instead of the empty state", async () => {
  const { app } = await openApp({
    server: { failure: { match: "/api/songs", status: 500, code: "upstream_error", message: "曲库暂时不可用" } },
  });
  await signIn(app);
  await app.press("id:tab-favorites");
  await app.waitFor("text:加载失败");
  expect(app.texts()).toContain("曲库暂时不可用");
  expect(app.shows("id:favorites-empty")).toBe(false);
});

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
  expect(app.texts().filter((s) => s === "来自专辑《夜色温柔》").length).toBe(2);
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
  await app.waitUntil(() => !app.shows("id:np-play"));
  await app.waitFor("id:track-like-t1");

  // 专辑带入的歌点心形变为单独喜欢
  await app.press("id:track-like-t1");
  await waitStored(app, "shiyin-liked", (v) => Array.isArray(v) && v.includes("t1"));
  expect(app.texts()).toContain("林深处 · 夜色温柔");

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

test("favorites: play all plays the favorites song list from the top", async () => {
  const { app, server } = await openApp();
  server.state.starred.album = ["al1"];
  server.state.starred.song = ["t2"];
  await signIn(app);
  await app.press("id:tab-favorites");
  await app.waitFor("id:favorites-play-all");

  await app.press("id:favorites-play-all");
  await app.waitFor("id:mini-player");
  expect(audioOpens(app)[0]).toBe(`${BASE}/api/tracks/t2/audio?st=${TOKEN}`);
  await waitStored(app, "shiyin-player", (v) => {
    const p = v as { sourceLabel?: string; index?: number; queue?: string[] };
    return (
      p.sourceLabel === "来自我的收藏" &&
      p.index === 0 &&
      JSON.stringify(p.queue) === JSON.stringify(["t2", "t1", "t3"])
    );
  });
});
