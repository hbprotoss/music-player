/* ==========================================================================
   拾音 SHIYIN · 布局断点（与 Web 版 useDesktop 的 1024px 一致，纯函数便于单测）
   ========================================================================== */

export const DESKTOP_BREAKPOINT = 1024;
/** 窄桌面（1024–1240px）：与 Web 版一致，收紧播放条（隐藏音量条） */
export const NARROW_DESKTOP_BREAKPOINT = 1240;
/** 宽屏移动端断点（760–1023px）：移动端布局铺满窗口并放宽留白、增加列数 */
export const WIDE_MOBILE_BREAKPOINT = 760;

/** 宽度是否使用桌面端布局 */
export function isDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT;
}

/** 宽度是否窄桌面（1024–1240px） */
export function isNarrowDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT && width < NARROW_DESKTOP_BREAKPOINT;
}

/** 宽度是否宽屏移动端（760–1023px）：移动端布局铺满窗口，按宽度增加列数 */
export function isWideMobileWidth(width: number): boolean {
  return width >= WIDE_MOBILE_BREAKPOINT && width < DESKTOP_BREAKPOINT;
}

/** 专辑网格列数：手机两列，随窗口变宽增至三 / 四列（桌面端同样是四列） */
export function albumColumnCount(width: number): number {
  if (width >= 880) return 4;
  if (width >= 640) return 3;
  return 2;
}
