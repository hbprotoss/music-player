// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('useDesktop', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('随媒体查询变化更新桌面端状态', async () => {
    const listeners: ((event: { matches: boolean }) => void)[] = []
    const mq = {
      matches: false,
      addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => {
        listeners.push(fn)
      },
    }
    vi.spyOn(window, 'matchMedia').mockReturnValue(mq as unknown as MediaQueryList)
    const { isDesktop } = await import('./useDesktop')
    expect(isDesktop.value).toBe(false)
    listeners[0]?.({ matches: true })
    expect(isDesktop.value).toBe(true)
  })

  it('没有 matchMedia 时回退为移动端', async () => {
    Object.defineProperty(window, 'matchMedia', { value: undefined, configurable: true })
    const { isDesktop } = await import('./useDesktop')
    expect(isDesktop.value).toBe(false)
  })
})
