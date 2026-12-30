/* ==========================================================================
   拾音 SHIYIN · 布局断点（与 Web 版 useDesktop 的 1024px 一致，纯函数便于单测）
   ========================================================================== */

export const DESKTOP_BREAKPOINT = 1024;
/** 窄桌面（1024–1240px）：与 Web 版一致，收紧播放条（隐藏音量条） */
export const NARROW_DESKTOP_BREAKPOINT = 1240;

/** 宽度是否使用桌面端布局 */
export function isDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT;
}

/** 宽度是否窄桌面（1024–1240px） */
export function isNarrowDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT && width < NARROW_DESKTOP_BREAKPOINT;
}
