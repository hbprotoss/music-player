/* ==========================================================================
   拾音 SHIYIN · 布局信号：断点随窗口尺寸响应
   ========================================================================== */
import { computed, windowSize } from "nsh";
import {
  albumColumnCount,
  isDesktopWidth,
  isNarrowDesktopWidth,
  isWideMobileWidth,
  mobileGutterWidth,
} from "../lib/layout";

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
