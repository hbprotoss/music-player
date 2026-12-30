/* ==========================================================================
   拾音 SHIYIN · 桌面端侧栏状态：宽度、折叠与拖拽预览，写入 NSH Storage
   ========================================================================== */
import { LayoutAnimation, signal, type LayoutAnimationConfig } from "nsh";
import { getItem, parseJSON, writeJSON } from "../lib/storage";
import {
  clampExpandedWidth,
  parseSidebarState,
  resolveSidebarDrag,
  sidebarActualWidth,
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_DRAG_MIN,
  SIDEBAR_EXPAND_DRAG,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_SNAP_THRESHOLD,
} from "../lib/sidebar";

const SIDEBAR_KEY = "shiyin-sidebar";

/** 折叠 / 展开时侧栏宽度、内边距与文字显隐的过渡：布局帧滑向新位置，文字淡出淡入 */
const COLLAPSE_ANIMATION: LayoutAnimationConfig = {
  duration: 220,
  create: { type: "easeOut", property: "opacity", duration: 160 },
  update: { type: "bezier", bezier: [0.22, 0.8, 0.24, 1], duration: 220 },
  delete: { type: "easeIn", property: "opacity", duration: 140 },
};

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
  if (collapsed !== sidebarCollapsed()) LayoutAnimation.configureNext(COLLAPSE_ANIMATION);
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
    // 拖动越过折叠阈值时，给宽度与图标栏切换补一段过渡，而不是瞬间跳变
    if (!sidebarEffectiveCollapsed()) LayoutAnimation.configureNext(COLLAPSE_ANIMATION);
    sidebarDragPreview.set(SIDEBAR_COLLAPSED_WIDTH);
    return;
  }
  sidebarDragPreview.set(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_DRAG_MIN, Math.round(width))));
}

/** 折叠态拖动预览：向右拖过展开阈值时立即展开（恢复展开宽度），不等松手 */
export function previewSidebarCollapsedDrag(width: number, dx: number): void {
  if (dx >= SIDEBAR_EXPAND_DRAG) {
    if (sidebarEffectiveCollapsed()) LayoutAnimation.configureNext(COLLAPSE_ANIMATION);
    sidebarDragPreview.set(clampExpandedWidth(width));
    return;
  }
  if (!sidebarEffectiveCollapsed()) LayoutAnimation.configureNext(COLLAPSE_ANIMATION);
  sidebarDragPreview.set(SIDEBAR_COLLAPSED_WIDTH);
}

export function cancelSidebarDrag(): void {
  sidebarDragging.set(false);
  sidebarDragPreview.set(null);
}

export function finishSidebarDrag(startWidth: number, dx: number, collapsed: boolean): void {
  const next = resolveSidebarDrag(startWidth, dx, collapsed);
  // 松手后宽度 / 折叠态与拖动预览不同（吸附折叠、夹紧回最小宽度、折叠态拖开）时补一段过渡
  if (
    sidebarEffectiveWidth() !== sidebarActualWidth(next.width, next.collapsed) ||
    sidebarEffectiveCollapsed() !== next.collapsed
  ) {
    LayoutAnimation.configureNext(COLLAPSE_ANIMATION);
  }
  sidebarWidth.set(next.width);
  sidebarCollapsed.set(next.collapsed);
  sidebarDragging.set(false);
  sidebarDragPreview.set(null);
  persist();
}
