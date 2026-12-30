/* ==========================================================================
   拾音 SHIYIN · 界面状态：轻提示 / 搜索历史 / 队列抽屉开关
   ========================================================================== */
import { signal } from "nsh";
import { getItem, isStringArray, parseJSON, writeJSON } from "../lib/storage";

/* ---------- 轻提示 ---------- */
export const toastMessage = signal("");
let toastTimer: number | undefined;

export function showToast(message: string): void {
  toastMessage.set(message);
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastMessage.set("");
    toastTimer = undefined;
  }, 1900);
}

/* ---------- 播放队列抽屉（正在播放页内的底部弹层） ---------- */
export const queueSheetOpen = signal(false);

/* ---------- 搜索框聚焦请求（桌面端 Mod+K / 首页搜索入口） ---------- */
export const searchFocusTick = signal(0);

export function requestSearchFocus(): void {
  searchFocusTick.set(searchFocusTick() + 1);
}

/* ---------- 搜索历史（本地存储） ---------- */
const RECENT_KEY = "shiyin-recent-search";
const MAX_RECENT = 8;

export const recentSearches = signal<string[]>([]);

export function hydrateRecentSearches(raw: string | null): void {
  const parsed = parseJSON(raw);
  recentSearches.set(isStringArray(parsed) ? parsed.filter((s) => s.trim()).slice(0, MAX_RECENT) : []);
}

export async function initRecentSearches(): Promise<void> {
  hydrateRecentSearches(await getItem(RECENT_KEY));
}

export function addRecentSearch(raw: string): void {
  const q = raw.trim();
  if (!q) return;
  const lower = q.toLowerCase();
  const next = [q, ...recentSearches().filter((s) => s.toLowerCase() !== lower)].slice(0, MAX_RECENT);
  recentSearches.set(next);
  writeJSON(RECENT_KEY, next);
}

export function clearRecentSearches(): void {
  recentSearches.set([]);
  writeJSON(RECENT_KEY, []);
}
