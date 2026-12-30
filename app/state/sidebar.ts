/* ==========================================================================
   拾音 SHIYIN · 桌面端侧栏状态：宽度、折叠与拖拽预览，写入 NSH Storage
   ========================================================================== */
import { signal } from "nsh";
import { getItem, parseJSON, writeJSON } from "../lib/storage";
import {
  clampExpandedWidth,
  parseSidebarState,
  resolveSidebarDrag,
  sidebarActualWidth,
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_DRAG_MIN,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_SNAP_THRESHOLD,
} from "../lib/sidebar";

const SIDEBAR_KEY = "shiyin-sidebar";

/** 展开态宽度（折叠后仍保留，展开时恢复） */
export const sidebarWidth = signal(SIDEBAR_DEFAULT_WIDTH);
export const sidebarCollapsed = signal(false);
export const sidebarDragging = signal(false);
/** 拖动中的实时宽度预览；未拖动时为 null */
export const sidebarDragPreview = signal<number | null>(null);

export function sidebarEffectiveWidth(): number {
  const preview = sidebarDragPreview();
  if (sidebarDragging() && preview !== null) return preview;
  return sidebarActualWidth(sidebarWidth(), sidebarCollapsed());
}

/** 拖拽中越过折叠阈值时立即按图标栏渲染，不等松手 */
export function sidebarEffectiveCollapsed(): boolean {
  if (sidebarDragging()) {
    const preview = sidebarDragPreview();
    if (preview !== null) return preview < SIDEBAR_SNAP_THRESHOLD;
  }
  return sidebarCollapsed();
}

function persist(): void {
  writeJSON(SIDEBAR_KEY, { width: sidebarWidth(), collapsed: sidebarCollapsed() });
}

export async function initSidebarFromStorage(): Promise<void> {
  const state = parseSidebarState(parseJSON(await getItem(SIDEBAR_KEY)));
  sidebarWidth.set(state.width);
  sidebarCollapsed.set(state.collapsed);
}

export function setSidebarWidth(width: number): void {
  sidebarWidth.set(clampExpandedWidth(width));
  persist();
}

export function setSidebarCollapsed(collapsed: boolean): void {
  sidebarCollapsed.set(collapsed);
  persist();
}

export function toggleSidebarCollapsed(): void {
  setSidebarCollapsed(!sidebarCollapsed());
}

export function beginSidebarDrag(): void {
  sidebarDragging.set(true);
}

export function previewSidebarDrag(width: number): void {
  if (width < SIDEBAR_SNAP_THRESHOLD) {
    sidebarDragPreview.set(SIDEBAR_COLLAPSED_WIDTH);
    return;
  }
  sidebarDragPreview.set(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_DRAG_MIN, Math.round(width))));
}

export function cancelSidebarDrag(): void {
  sidebarDragging.set(false);
  sidebarDragPreview.set(null);
}

export function finishSidebarDrag(startWidth: number, dx: number, collapsed: boolean): void {
  const next = resolveSidebarDrag(startWidth, dx, collapsed);
  sidebarWidth.set(next.width);
  sidebarCollapsed.set(next.collapsed);
  sidebarDragging.set(false);
  sidebarDragPreview.set(null);
  persist();
}
