/* ==========================================================================
   拾音 SHIYIN · 布局信号：桌面端断点（≥ 1024px）随窗口尺寸响应
   ========================================================================== */
import { computed, windowSize } from "nsh";
import { isDesktopWidth, isNarrowDesktopWidth } from "../lib/layout";

/** 当前窗口是否使用桌面端布局：侧栏 + 底部播放条 + 宽屏内容区 */
export const isDesktop = computed(() => isDesktopWidth(windowSize().width));

/** 当前窗口是否窄桌面（1024–1240px） */
export const isNarrowDesktop = computed(() => isNarrowDesktopWidth(windowSize().width));
