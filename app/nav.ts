/* ==========================================================================
   拾音 SHIYIN · 页面栈与路由
   四个底部页签（首页 / 音乐库 / 我的收藏 / 搜索）构成栈底；详情、正在播放、歌词、资料
   作为新页面压栈，返回即出栈。
   ========================================================================== */
import { reduceMotion, signal } from "nsh";
import { createNavStack } from "nsh/base";
import { queueSheetOpen } from "./state/ui";

export type TabName = "home" | "library" | "favorites" | "search";

export type Route =
  | { name: "home" }
  | { name: "library" }
  | { name: "favorites" }
  | { name: "search" }
  | { name: "playlist"; id: string }
  | { name: "album"; id: string }
  | { name: "artist"; id: string }
  | { name: "now-playing" }
  | { name: "lyrics" }
  | { name: "profile" };

export const HOME_ROUTE: Route = { name: "home" };
export const LIBRARY_ROUTE: Route = { name: "library" };
export const FAVORITES_ROUTE: Route = { name: "favorites" };
export const SEARCH_ROUTE: Route = { name: "search" };

const TAB_ROUTES: Record<TabName, Route> = {
  home: HOME_ROUTE,
  library: LIBRARY_ROUTE,
  favorites: FAVORITES_ROUTE,
  search: SEARCH_ROUTE,
};

export const nav = createNavStack<Route>([HOME_ROUTE]);

export function topRoute(): Route | undefined {
  const routes = nav.routes();
  return routes[routes.length - 1];
}

/** 沉浸页（正在播放 / 歌词）：桌面端整窗覆盖，侧栏与底部播放条让出 */
export function isImmersive(): boolean {
  const name = topRoute()?.name;
  return name === "now-playing" || name === "lyrics";
}

export function back(): void {
  if (nav.routes().length > 1) nav.pop();
}

export function resetNav(): void {
  nav.setRoutes([HOME_ROUTE]);
}

/** 底部页签切换：以目标页签作为新的栈底 */
export function switchTab(tab: TabName): void {
  const top = topRoute();
  if (top && top.name === tab) return;
  nav.setRoutes([TAB_ROUTES[tab]]);
}

export function openLibrary(): void {
  switchTab("library");
}

export function openAlbum(id: string): void {
  if (!id) return;
  nav.push({ name: "album", id });
}

export function openPlaylist(id: string): void {
  if (!id) return;
  nav.push({ name: "playlist", id });
}

export function openArtist(id: string): void {
  if (!id) return;
  nav.push({ name: "artist", id });
}

export function openProfile(): void {
  if (topRoute()?.name === "profile") return;
  nav.push({ name: "profile" });
}

/** 打开当前沉浸页之前的顶层路由名：从主界面进入时上滑，正在播放 ⇄ 歌词 走共享元素过渡 */
let previousTopName: Route["name"] | null = null;

/** 当前进入的沉浸页是否应自底部上滑入场（从另一个沉浸页切换时由共享元素接管） */
export function immersiveEnterSlide(): boolean {
  return previousTopName !== "now-playing" && previousTopName !== "lyrics";
}

/** 正在播放页下滑收起动画进行中 */
export const nowPlayingClosing = signal(false);

/** 沉浸叠加层下方主界面的变暗遮罩（进入后点亮，收起时淡出） */
export const immersiveScrim = signal(false);

/** 正在播放页拖动封面下滑：当前位移（0 为未拖动）与是否正在拖动 */
export const nowPlayingDragY = signal(0);
export const nowPlayingDragging = signal(false);

/** 收起当前沉浸页：正在播放先播放下滑动画再出栈，歌词直接返回正在播放 */
export function requestCloseImmersive(): void {
  const name = topRoute()?.name;
  if (name === "lyrics") {
    closeLyrics();
    return;
  }
  if (name !== "now-playing" || nowPlayingClosing()) return;
  if (reduceMotion()) {
    immersiveScrim.set(false);
    collapseNowPlaying();
    return;
  }
  immersiveScrim.set(false);
  nowPlayingClosing.set(true);
  setTimeout(() => {
    nowPlayingClosing.set(false);
    collapseNowPlaying();
  }, 320);
}

/** 打开正在播放页；openQueue 为 true 时同时展开播放队列抽屉 */
export function openNowPlaying(openQueue = false): void {
  queueSheetOpen.set(openQueue);
  if (topRoute()?.name === "now-playing") return;
  previousTopName = topRoute()?.name ?? null;
  nav.push({ name: "now-playing" });
}

/** 收起正在播放页：回到来时的页面，没有则回到首页 */
export function collapseNowPlaying(): void {
  if (nav.routes().length > 1) nav.pop();
  else nav.replace(HOME_ROUTE);
}

export function openLyrics(): void {
  queueSheetOpen.set(false);
  if (topRoute()?.name === "lyrics") return;
  previousTopName = topRoute()?.name ?? null;
  nav.push({ name: "lyrics" });
}

/** 从歌词页返回：回到正在播放页（若栈里没有则替换为正在播放） */
export function closeLyrics(): void {
  const routes = nav.routes();
  const below = routes[routes.length - 2];
  previousTopName = "lyrics";
  if (below && below.name === "now-playing") nav.pop();
  else nav.replace({ name: "now-playing" });
}

/** 去首页（替换整个栈） */
export function goHome(): void {
  nav.setRoutes([HOME_ROUTE]);
}

/** 去搜索页（替换整个栈） */
export function goSearch(): void {
  nav.setRoutes([SEARCH_ROUTE]);
}
