/* ==========================================================================
   拾音 SHIYIN · 页面栈与路由
   三个底部页签（首页 / 音乐库 / 搜索）构成栈底；详情、正在播放、歌词、资料
   作为新页面压栈，返回即出栈。
   ========================================================================== */
import { createNavStack } from "nsh/base";
import { queueSheetOpen } from "./state/ui";

export type TabName = "home" | "library" | "search";

export type Route =
  | { name: "home" }
  | { name: "library" }
  | { name: "search" }
  | { name: "playlist"; id: string }
  | { name: "album"; id: string }
  | { name: "artist"; id: string }
  | { name: "now-playing" }
  | { name: "lyrics" }
  | { name: "profile" };

export const HOME_ROUTE: Route = { name: "home" };
export const LIBRARY_ROUTE: Route = { name: "library" };
export const SEARCH_ROUTE: Route = { name: "search" };

const TAB_ROUTES: Record<TabName, Route> = {
  home: HOME_ROUTE,
  library: LIBRARY_ROUTE,
  search: SEARCH_ROUTE,
};

export const nav = createNavStack<Route>([HOME_ROUTE]);

export function topRoute(): Route | undefined {
  const routes = nav.routes();
  return routes[routes.length - 1];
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

/** 打开正在播放页；openQueue 为 true 时同时展开播放队列抽屉 */
export function openNowPlaying(openQueue = false): void {
  queueSheetOpen.set(openQueue);
  if (topRoute()?.name === "now-playing") return;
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
  nav.push({ name: "lyrics" });
}

/** 从歌词页返回：回到正在播放页（若栈里没有则替换为正在播放） */
export function closeLyrics(): void {
  const routes = nav.routes();
  const below = routes[routes.length - 2];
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
