// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function stubMatchMedia(initialLight: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  const mql = {
    matches: initialLight,
    addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
  }
  vi.stubGlobal('matchMedia', vi.fn(() => mql))
  return {
    emit(isLight: boolean) {
      mql.matches = isLight
      for (const cb of listeners) cb({ matches: isLight } as MediaQueryListEvent)
    },
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
  document.documentElement.dataset.theme = 'dark'
  document.body.innerHTML = '<meta id="themeColor" name="theme-color" content="#0C0C10">'
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.innerHTML = ''
})

describe('ui theme store', () => {
  it('未保存选择时偏好为跟随系统，初始化使用首屏内联脚本确定的主题', async () => {
    stubMatchMedia(true)
    document.documentElement.dataset.theme = 'light'
    const { theme, themePreference } = await import('./ui')
    expect(themePreference.value).toBe('system')
    expect(theme.value).toBe('light')
  })

  it('选择浅色 / 深色会写入存储并更新 html[data-theme] 与 theme-color', async () => {
    stubMatchMedia(false)
    const { setThemePreference, theme, themePreference } = await import('./ui')
    setThemePreference('light')
    expect(themePreference.value).toBe('light')
    expect(theme.value).toBe('light')
    expect(localStorage.getItem('shiyin-theme')).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.getElementById('themeColor')?.getAttribute('content')).toBe('#F2F5F3')

    setThemePreference('dark')
    expect(theme.value).toBe('dark')
    expect(localStorage.getItem('shiyin-theme')).toBe('dark')
    expect(document.getElementById('themeColor')?.getAttribute('content')).toBe('#0C0C10')
  })

  it('toggleTheme 从当前实际主题切到相反的明确主题', async () => {
    stubMatchMedia(true)
    document.documentElement.dataset.theme = 'light'
    const { toggleTheme, themePreference, theme } = await import('./ui')
    toggleTheme()
    expect(themePreference.value).toBe('dark')
    expect(theme.value).toBe('dark')
    expect(localStorage.getItem('shiyin-theme')).toBe('dark')
  })

  it('跟随系统时随系统变化自动切换；手动选择后不再跟随', async () => {
    const media = stubMatchMedia(false)
    const { watchSystemTheme, setThemePreference, theme, themePreference } = await import('./ui')
    watchSystemTheme()

    media.emit(true)
    expect(theme.value).toBe('light')

    setThemePreference('dark')
    media.emit(true)
    expect(themePreference.value).toBe('dark')
    expect(theme.value).toBe('dark')
  })

  it('选择跟随系统时立即按系统偏好应用', async () => {
    stubMatchMedia(true)
    const { setThemePreference, theme, themePreference } = await import('./ui')
    setThemePreference('system')
    expect(themePreference.value).toBe('system')
    expect(theme.value).toBe('light')
    expect(localStorage.getItem('shiyin-theme')).toBe('system')
  })
})
