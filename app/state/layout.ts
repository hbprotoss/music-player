/* ==========================================================================
   拾音 SHIYIN · 布局信号：断点随窗口尺寸响应
   ========================================================================== */
import { computed, windowSize } from "nsh";
import { isAvailable, windowState } from "nsh/desktop";
import {
  albumColumnCount,
  isDesktopWidth,
  isNarrowDesktopWidth,
  isWideMobileWidth,
  mobileGutterWidth,
} from "../lib/layout";

/** 桌面端底部播放条高度 */
export const DESKTOP_PLAYER_HEIGHT = 88;

/** 当前窗口是否使用桌面端布局：侧栏 + 底部播放条 + 宽屏内容区 */
export const isDesktop = computed(() => isDesktopWidth(windowSize().width));

/** 当前窗口是否窄桌面（1024–1240px） */
export const isNarrowDesktop = computed(() => isNarrowDesktopWidth(windowSize().width));

/** 当前窗口是否宽屏移动端（760–1023px）：移动端布局铺满窗口，留白随之放宽 */
export const isWideMobile = computed(() => isWideMobileWidth(windowSize().width));

/** 移动端左右留白：20px 起，宽屏移动端平滑放宽到 32px */
export const mobileGutter = computed(() => mobileGutterWidth(windowSize().width));

/** 专辑网格列数：移动端固定两列，桌面端四列 */
export const albumColumns = computed(() => albumColumnCount(windowSize().width));

/* ---------- 应用内标题栏（原生桌面端） ---------- */

/** 标题栏（窗口控制按钮）高度：悬浮在内容顶部，不占布局高度 */
export const TITLE_BAR_HEIGHT = 28;

/** 是否显示应用内窗口控制区：仅原生桌面窗口，全屏时让位给系统 */
export const showTitleBar = computed(() => isAvailable && windowState()?.mode !== "fullScreen");

/** 顶部需要为悬浮标题栏让出的高度（浏览器 / 移动端 / 全屏为 0） */
export const titleBarInset = computed(() => (showTitleBar() ? TITLE_BAR_HEIGHT : 0));

/** 页面顶部留白：至少让出悬浮标题栏并保留 4px 呼吸间距 */
export function topPadding(base: number): number {
  const inset = titleBarInset();
  return inset > 0 ? Math.max(base, inset + 4) : base;
}
