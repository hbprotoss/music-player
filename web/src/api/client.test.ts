// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiFetch, apiUrl, setUnauthorizedHandler } from './client'
import {
  bindNavidrome,
  createUser,
  fetchSession,
  listUsers,
  login,
  logout,
  unbindNavidrome,
  updateMe,
  updateUser,
  type ApiUser,
} from './auth'

const sampleUser: ApiUser = {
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

afterEach(() => {
  setUnauthorizedHandler(null)
  vi.unstubAllGlobals()
})

describe('apiUrl', () => {
  it('相对于 document.baseURI 的目录解析，支持子路径部署', () => {
    expect(apiUrl('/api/auth/session', 'https://example.com/music/')).toBe(
      'https://example.com/music/api/auth/session',
    )
    expect(apiUrl('api/me', 'https://example.com/music/index.html')).toBe(
      'https://example.com/music/api/me',
    )
  })
})

describe('apiFetch', () => {
  it('带同源凭据、解析 JSON、错误抛 ApiError', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: 1 } }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'invalid_credentials', message: '用户名或密码错误' } }),
          { status: 401 },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)
    await expect(apiFetch('/api/auth/session')).resolves.toEqual({ user: { id: 1 } })
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' })
    await expect(
      apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({}) }),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_credentials', message: '用户名或密码错误' })
  })

  it('有 body 时补 Content-Type 并保留调用方 headers', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await apiFetch('/api/test', { method: 'POST', body: '{}' })
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('Content-Type')).toBe(
      'application/json',
    )
    await apiFetch('/api/test', {
      method: 'POST',
      body: '{}',
      headers: { 'X-Trace': 'trace-1' },
    })
    const headers = new Headers(fetchMock.mock.calls[1][1].headers)
    expect(headers.get('X-Trace')).toBe('trace-1')
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it('204 返回 undefined；畸形错误响应回退为 http_error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('not json', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(apiFetch('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined()
    await expect(apiFetch('/api/boom')).rejects.toMatchObject({
      status: 500,
      code: 'http_error',
      message: '请求失败',
    })
  })

  it('401 会触发 unauthorized handler', async () => {
    const spy = vi.fn()
    setUnauthorizedHandler(spy)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'unauthenticated', message: '请先登录' } }), {
          status: 401,
        }),
      ),
    )
    await expect(apiFetch('/api/me')).rejects.toBeInstanceOf(ApiError)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('非 401 错误不触发 unauthorized handler', async () => {
    const spy = vi.fn()
    setUnauthorizedHandler(spy)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'invalid_request', message: '请求参数不合法' } }), {
          status: 400,
        }),
      ),
    )
    await expect(apiFetch('/api/me')).rejects.toMatchObject({ status: 400 })
    expect(spy).not.toHaveBeenCalled()
  })

  it('网络错误原样抛出（非 ApiError）', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const error = await apiFetch('/api/me').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TypeError)
    expect(error).not.toBeInstanceOf(ApiError)
  })
})

describe('api/auth 接口封装', () => {
  const ok = (body: unknown, status = 200) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })

  it('login / fetchSession / logout', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ user: sampleUser }))
      .mockResolvedValueOnce(ok({ user: sampleUser }))
      .mockResolvedValueOnce(ok(undefined, 204))
    vi.stubGlobal('fetch', fetchMock)

    await expect(login('admin', 'secret123', true)).resolves.toEqual(sampleUser)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ username: 'admin', password: 'secret123', remember: true }),
    })

    await expect(fetchSession()).resolves.toEqual(sampleUser)
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'GET', credentials: 'same-origin' })

    await expect(logout()).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'POST' })
  })

  it('updateMe 与管理员用户接口', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ user: sampleUser }))
      .mockResolvedValueOnce(ok({ users: [sampleUser] }))
      .mockResolvedValueOnce(ok({ user: sampleUser }, 201))
      .mockResolvedValueOnce(ok({ user: sampleUser }))
      .mockResolvedValueOnce(ok({ user: sampleUser }))
      .mockResolvedValueOnce(ok({ user: sampleUser }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateMe({ displayName: '小满', avatar: 'night' })).resolves.toEqual(sampleUser)
    await expect(listUsers()).resolves.toEqual([sampleUser])
    await expect(
      createUser({ username: 'kid', displayName: '小宝', password: 'password1' }),
    ).resolves.toEqual(sampleUser)
    await expect(updateUser(2, { active: false })).resolves.toEqual(sampleUser)
    await expect(bindNavidrome(2, { username: 'nd', apiKey: 'nds_xxx' })).resolves.toEqual(sampleUser)
    await expect(unbindNavidrome(2)).resolves.toEqual(sampleUser)

    const calls = fetchMock.mock.calls.map((c) => [String(c[0]), (c[1] as RequestInit).method])
    expect(calls).toEqual([
      [expect.stringContaining('/api/me'), 'PUT'],
      [expect.stringContaining('/api/admin/users'), 'GET'],
      [expect.stringContaining('/api/admin/users'), 'POST'],
      [expect.stringContaining('/api/admin/users/2'), 'PATCH'],
      [expect.stringContaining('/api/admin/users/2/navidrome'), 'PUT'],
      [expect.stringContaining('/api/admin/users/2/navidrome'), 'DELETE'],
    ])
  })
})
