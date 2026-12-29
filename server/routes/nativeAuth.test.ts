import { describe, expect, it } from 'vitest'
import { makeTestApp } from '../test/helpers'

async function loginWithToken(app: Awaited<ReturnType<typeof makeTestApp>>['app']) {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-session-token': '1' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  const body = (await res.json()) as { user: { username: string }; token?: string }
  return { res, user: body.user, token: body.token }
}

describe('原生客户端令牌鉴权', () => {
  it('请求 x-session-token 时登录响应返回会话令牌，默认不返回', async () => {
    const { app } = await makeTestApp()
    const native = await loginWithToken(app)
    expect(native.res.status).toBe(200)
    expect(typeof native.token).toBe('string')
    expect((native.token ?? '').length).toBeGreaterThan(20)
    expect(JSON.stringify(native.user)).not.toContain('password')

    const web = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
    })
    const webBody = (await web.json()) as { token?: string }
    expect(webBody.token).toBeUndefined()
  })

  it('Authorization: Bearer 可访问需要登录的接口', async () => {
    const { app } = await makeTestApp()
    const { token } = await loginWithToken(app)
    const session = await app.request('/api/auth/session', {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(session.status).toBe(200)
    expect(await session.json()).toMatchObject({ user: { username: 'admin' } })

    const me = await app.request('/api/me', {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(me.status).toBe(200)

    const bad = await app.request('/api/auth/session', {
      headers: { authorization: 'Bearer not-a-real-token' },
    })
    expect(bad.status).toBe(401)
  })

  it('退出登录会注销 Bearer 携带的会话', async () => {
    const { app } = await makeTestApp()
    const { token } = await loginWithToken(app)
    const logout = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    })
    expect(logout.status).toBe(204)
    const session = await app.request('/api/auth/session', {
      headers: { authorization: `Bearer ${token}` },
    })
    expect(session.status).toBe(401)
  })

  it('查询参数 st 可鉴权（用于图片 / 音频等无法设置请求头的地址）', async () => {
    const { app } = await makeTestApp()
    const { token } = await loginWithToken(app)
    const res = await app.request(`/api/auth/session?st=${encodeURIComponent(token ?? '')}`)
    expect(res.status).toBe(200)
    const missing = await app.request('/api/auth/session?st=bad-token')
    expect(missing.status).toBe(401)
  })
})

describe('跨域访问（CORS）', () => {
  it('白名单来源的预检请求返回 CORS 头，非白名单来源不回显', async () => {
    const { app } = await makeTestApp()
    const allowed = await app.request('/api/auth/login', {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type, authorization',
      },
    })
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect(allowed.headers.get('access-control-allow-headers')).toContain('Authorization')
    expect(allowed.headers.get('access-control-allow-headers')).toContain('X-Session-Token')

    const denied = await app.request('/api/auth/login', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example.com' },
    })
    expect(denied.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('白名单来源的普通请求带上 CORS 响应头，写接口仍可用', async () => {
    const { app } = await makeTestApp()
    const { token } = await loginWithToken(app)
    const res = await app.request('/api/me', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        origin: 'http://localhost:5173',
      },
      body: JSON.stringify({ displayName: '拾音用户' }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect(res.headers.get('vary')).toContain('Origin')

    const blocked = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example.com' },
    })
    expect(blocked.status).toBe(403)
  })
})
