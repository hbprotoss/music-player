/* ==========================================================================
   拾音 SHIYIN · 界面状态：主题（深色「夜幕」/ 浅色「晨雾」）
   初始主题由 index.html 头部内联脚本在首屏绘制前写入 html[data-theme]
   ========================================================================== */
import { ref } from 'vue'

export type Theme = 'dark' | 'light'

const THEME_KEY = 'shiyin-theme'

function initialTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export const theme = ref<Theme>(initialTheme())

function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t
  const meta = document.getElementById('themeColor')
  if (meta) meta.setAttribute('content', t === 'light' ? '#F2F5F3' : '#0C0C10')
}

export function setTheme(t: Theme, persist = true): void {
  theme.value = t
  applyTheme(t)
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, t)
    } catch {
      /* 忽略 */
    }
  }
}

export function toggleTheme(): void {
  setTheme(theme.value === 'dark' ? 'light' : 'dark')
}

/** 用户尚未手动选择主题时，跟随系统深浅色切换 */
export function watchSystemTheme(): void {
  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    mq.addEventListener('change', (e) => {
      let saved: string | null = null
      try {
        saved = localStorage.getItem(THEME_KEY)
      } catch {
        /* 忽略 */
      }
      if (saved !== 'light' && saved !== 'dark') setTheme(e.matches ? 'light' : 'dark', false)
    })
  } catch {
    /* 忽略 */
  }
}

/* --------------------------------------------------------------------------
   轻提示（占位功能反馈）
   -------------------------------------------------------------------------- */
export const toast = ref('')
let toastTimer: number | undefined

export function showToast(message: string): void {
  toast.value = message
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 1900)
}
