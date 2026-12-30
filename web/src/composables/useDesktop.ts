import { ref } from 'vue'

/** 桌面端布局断点：与设计稿 1440 × 900 的宽屏布局对应 */
export const DESKTOP_QUERY = '(min-width: 1024px)'

function initial(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia(DESKTOP_QUERY).matches
  } catch {
    return false
  }
}

/** 当前视口是否使用 PC 端布局（登录后的页面、管理员功能只在 PC 端开放） */
export const isDesktop = ref(initial())

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  try {
    const mq = window.matchMedia(DESKTOP_QUERY)
    const onChange = (event: MediaQueryListEvent): void => {
      isDesktop.value = event.matches
    }
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
    else if (typeof mq.addListener === 'function') mq.addListener(onChange)
  } catch {
    /* 忽略：不支持 matchMedia 的环境按移动端处理 */
  }
}

export function useDesktop(): typeof isDesktop {
  return isDesktop
}
