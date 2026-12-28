/* ==========================================================================
   拾音 SHIYIN · 界面状态：主题（深色「夜幕」/ 浅色「晨雾」/ 跟随系统）
   初始主题由 index.html 头部内联脚本在首屏绘制前写入 html[data-theme]
   ========================================================================== */
import { ref } from 'vue'

export type Theme = 'dark' | 'light'
export type ThemePreference = Theme | 'system'

const THEME_KEY = 'shiyin-theme'

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function savedPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved
  } catch {
    /* 忽略 */
  }
  return 'system'
}

/** 当前实际生效的主题（已解析系统偏好与 ?theme= 预览覆盖） */
export const theme = ref<Theme>(currentTheme())
/** 用户选择：深色 / 浅色 / 跟随系统 */
export const themePreference = ref<ThemePreference>(savedPreference())

function applyTheme(t: Theme): void {
  theme.value = t
  document.documentElement.dataset.theme = t
  const meta = document.getElementById('themeColor')
  if (meta) meta.setAttribute('content', t === 'light' ? '#F2F5F3' : '#0C0C10')
}

export function setTheme(t: Theme, persist = true): void {
  applyTheme(t)
  if (persist) setThemePreference(t)
}

export function setThemePreference(pref: ThemePreference): void {
  themePreference.value = pref
  try {
    localStorage.setItem(THEME_KEY, pref)
  } catch {
    /* 忽略 */
  }
  applyTheme(pref === 'system' ? systemTheme() : pref)
}

export function toggleTheme(): void {
  setThemePreference(theme.value === 'dark' ? 'light' : 'dark')
}

/** 选择「跟随系统」时，随系统深浅色切换自动更新；手动选择后不再跟随 */
export function watchSystemTheme(): void {
  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    mq.addEventListener('change', (e) => {
      if (themePreference.value === 'system') applyTheme(e.matches ? 'light' : 'dark')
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
