/* ==========================================================================
   拾音 SHIYIN · 布局断点（与 Web 版 useDesktop 的 1024px 一致，纯函数便于单测）
   ========================================================================== */

export const DESKTOP_BREAKPOINT = 1024;
/** 窄桌面（1024–1240px）：与 Web 版一致，收紧播放条（隐藏音量条） */
export const NARROW_DESKTOP_BREAKPOINT = 1240;
/** 宽屏移动端断点（760–1023px）：移动端布局铺满窗口并放宽留白 */
export const WIDE_MOBILE_BREAKPOINT = 760;

/** 宽度是否使用桌面端布局 */
export function isDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT;
}

/** 宽度是否窄桌面（1024–1240px） */
export function isNarrowDesktopWidth(width: number): boolean {
  return width >= DESKTOP_BREAKPOINT && width < NARROW_DESKTOP_BREAKPOINT;
}

/** 宽度是否宽屏移动端（760–1023px）：移动端布局铺满窗口并放宽留白 */
export function isWideMobileWidth(width: number): boolean {
  return width >= WIDE_MOBILE_BREAKPOINT && width < DESKTOP_BREAKPOINT;
}

/**
 * 移动端左右留白：手机宽度 20px，宽屏移动端放宽到 32px。
 * 760px 起用 48px 的宽度线性过渡，避免留白突然变大导致封面反而变窄。
 */
export function mobileGutterWidth(width: number): number {
  if (width < WIDE_MOBILE_BREAKPOINT) return 20;
  return Math.min(32, 20 + (width - WIDE_MOBILE_BREAKPOINT) * 0.25);
}

/** 专辑封面（卡片）最大尺寸：超过后不再随窗口变宽继续放大，改为增加列数 */
export const MAX_ALBUM_CARD_WIDTH = 280;

/**
 * 专辑网格列数：至少 minColumns 列；可用宽度足够放下更多「最大尺寸」卡片时自动加列，
 * 保证单张封面不超过 maxCardWidth，且加列时卡片尺寸不缩水。
 */
export function albumGridColumnCount(
  availableWidth: number,
  gap: number,
  minColumns: number,
  maxCardWidth: number = MAX_ALBUM_CARD_WIDTH,
): number {
  if (availableWidth <= 0) return minColumns;
  return Math.max(minColumns, Math.floor((availableWidth + gap) / (maxCardWidth + gap)));
}

/**
 * 专辑网格列数：移动端固定两列，桌面端四列（与 Web 版一致）。
 * 不在移动端按宽度增减列数：列数在窗口变宽时突增会让卡片宽度骤降（封面突然变小），
 * 固定列数才能让封面随窗口宽度连续变大。
 */
export function albumColumnCount(width: number): number {
  return isDesktopWidth(width) ? 4 : 2;
}
