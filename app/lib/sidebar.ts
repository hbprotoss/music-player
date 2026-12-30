/* ==========================================================================
   拾音 SHIYIN · 桌面端侧栏宽度（纯函数便于单测）
   展开态 200–400px（默认 252px），折叠为 72px 图标栏。
   ========================================================================== */

export const SIDEBAR_DEFAULT_WIDTH = 252;
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 400;
export const SIDEBAR_COLLAPSED_WIDTH = 72;
/** 展开态拖到低于该宽度时吸附为折叠 */
export const SIDEBAR_SNAP_THRESHOLD = 140;
/** 折叠态向右拖过该位移后展开 */
export const SIDEBAR_EXPAND_DRAG = 60;
/** 拖动中的实时预览下限（松手后吸附折叠或夹紧回 200） */
export const SIDEBAR_DRAG_MIN = 100;

export function clampExpandedWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

export function sidebarActualWidth(width: number, collapsed: boolean): number {
  return collapsed ? SIDEBAR_COLLAPSED_WIDTH : clampExpandedWidth(width);
}

export function resolveSidebarDrag(
  startWidth: number,
  dx: number,
  collapsed: boolean,
): { width: number; collapsed: boolean } {
  const base = clampExpandedWidth(startWidth);
  if (collapsed) {
    return { width: base, collapsed: dx < SIDEBAR_EXPAND_DRAG };
  }
  const raw = startWidth + dx;
  if (raw < SIDEBAR_SNAP_THRESHOLD) return { width: base, collapsed: true };
  return { width: clampExpandedWidth(raw), collapsed: false };
}

export function parseSidebarState(raw: unknown): { width: number; collapsed: boolean } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false };
  }
  const record = raw as Record<string, unknown>;
  const width = typeof record.width === "number" ? clampExpandedWidth(record.width) : SIDEBAR_DEFAULT_WIDTH;
  const collapsed = record.collapsed === true;
  return { width, collapsed };
}
