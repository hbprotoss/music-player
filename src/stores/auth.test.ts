// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiUser } from '../api/auth'

const cachedUser: ApiUser = {
  id: 1,
  username: 'admin',
  displayName: '小满',
  role: 'admin',
  active: true,
  avatar: 'night',
  hasNavidromeBinding: false,
  navidromeUsername: null,
  createdAt: 1,
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('auth store', () => {
  it('网络错误时用缓存用户保持离线可用，401 时清空', async () => {
    const { authState, ensureSession } = await import('./auth')
    localStorage.setItem('shiyin-last-user', JSON.stringify(cachedUser))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await ensureSession()
    expect(authState.user?.displayName).toBe('小满')
    expect(authState.offline).toBe(true)
    expect(authState.initialized).toBe(true)
    expect(authState.loading).toBe(false)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { code: 'unauthenticated', message: '请先登录' } }, 401),
      ),
    )
    await ensureSession({ force: true })
    expect(authState.user).toBeNull()
    expect(localStorage.getItem('shiyin-last-user')).toBeNull()
  })

  it('在线成功恢复用户并重置 offline=false，写入缓存', async () => {
    const { authState, ensureSession } = await import('./auth')
    localStorage.setItem('shiyin-last-user', JSON.stringify(cachedUser))
    authState.offline = true
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ user: cachedUser })))
    await ensureSession()
    expect(authState.user).toEqual(cachedUser)
    expect(authState.offline).toBe(false)
    expect(authState.initialized).toBe(true)
  })

  it('ensureSession 默认只执行一次，force 时重新请求', async () => {
    const { ensureSession } = await import('./auth')
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ user: cachedUser }))
    vi.stubGlobal('fetch', fetchMock)
    await ensureSession()
    await ensureSession()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await ensureSession({ force: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('登录成功设置用户与缓存，isAdmin 正确', async () => {
    const { authState, ensureSession, isAdmin, login } = await import('./auth')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(jsonResponse({ user: cachedUser })).mockResolvedValueOnce(
        jsonResponse({ user: cachedUser }),
      ),
    )
    await ensureSession()
    await login('admin', 'secret123', false)
    expect(authState.user).toEqual(cachedUser)
    expect(isAdmin.value).toBe(true)
    expect(JSON.parse(localStorage.getItem('shiyin-last-user') ?? 'null')).toEqual(cachedUser)
    expect(authState.loading).toBe(false)
  })

  it('登录失败抛出错误且不设置用户', async () => {
    const { authState, login } = await import('./auth')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { code: 'invalid_credentials', message: '用户名或密码错误' } }, 401),
      ),
    )
    await expect(login('admin', 'wrong', false)).rejects.toMatchObject({
      code: 'invalid_credentials',
      message: '用户名或密码错误',
    })
    expect(authState.user).toBeNull()
    expect(authState.loading).toBe(false)
  })

  it('退出登录即使接口失败也清空本地状态与缓存', async () => {
    const { authState, clearAuth, logout, setUser } = await import('./auth')
    setUser(cachedUser)
    expect(authState.user).toEqual(cachedUser)
    clearAuth()
    expect(authState.user).toBeNull()

    setUser(cachedUser)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(logout()).rejects.toThrow('Failed to fetch')
    expect(authState.user).toBeNull()
    expect(authState.offline).toBe(false)
    expect(localStorage.getItem('shiyin-last-user')).toBeNull()
  })

  it('updateProfile 解包并更新当前用户与缓存', async () => {
    const { authState, setUser, updateProfile } = await import('./auth')
    setUser(cachedUser)
    const updated = { ...cachedUser, displayName: '新名字', avatar: 'rose' }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ user: updated }))
    vi.stubGlobal('fetch', fetchMock)
    await updateProfile({ displayName: '新名字', avatar: 'rose' })
    expect(authState.user).toEqual(updated)
    expect(JSON.parse(localStorage.getItem('shiyin-last-user') ?? 'null')).toEqual(updated)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/me')
  })
})
