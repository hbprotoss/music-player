import { expect, it } from 'vitest'
import { login, makeTestApp } from '../test/helpers'

it('登录成功设置 httpOnly Lax Cookie，记住我写 Max-Age', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1', remember: true }),
  })
  expect(res.status).toBe(200)
  const cookie = res.headers.get('set-cookie') ?? ''
  expect(cookie).toContain('shiyin_session=')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('SameSite=Lax')
  expect(cookie).toContain('Path=/')
  expect(cookie).toContain('Max-Age=2592000')
  expect(JSON.stringify(await res.json())).not.toContain('password')
})

it('未勾选记住我时不设置 Max-Age', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(200)
  const cookie = res.headers.get('set-cookie') ?? ''
  expect(cookie).toContain('shiyin_session=')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('SameSite=Lax')
  expect(cookie).toContain('Path=/')
  expect(cookie).not.toContain('Max-Age')
})

it('cookieSecure 开启时 Cookie 带 Secure', async () => {
  const { app } = await makeTestApp({ cookieSecure: true })
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(200)
  expect(res.headers.get('set-cookie') ?? '').toContain('Secure')
})

it('错误密码与不存在用户返回同一 401 文案', async () => {
  const { app } = await makeTestApp()
  const wrongPassword = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
  })
  const missingUser = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'nobody', password: 'wrong-password' }),
  })
  expect(wrongPassword.status).toBe(401)
  expect(missingUser.status).toBe(401)
  const a: unknown = await wrongPassword.json()
  const b: unknown = await missingUser.json()
  expect(a).toEqual({ error: { code: 'invalid_credentials', message: '用户名或密码错误' } })
  expect(b).toEqual(a)
})

it('未登录访问 /api/auth/session 返回 401', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/session')
  expect(res.status).toBe(401)
  expect(await res.json()).toMatchObject({ error: { code: 'unauthenticated' } })
})

it('登录后访问 session 返回当前用户', async () => {
  const { app } = await makeTestApp()
  const { cookie, user } = await login(app)
  expect(user).toMatchObject({ username: 'admin', role: 'admin' })
  const res = await app.request('/api/auth/session', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { user: unknown }
  expect(body.user).toMatchObject({ username: 'admin', role: 'admin' })
  expect(JSON.stringify(body)).not.toContain('password')
})

it('登出后原 Cookie 再访问 session 返回 401', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const logout = await app.request('/api/auth/logout', { method: 'POST', headers: { cookie } })
  expect(logout.status).toBe(204)
  const after = await app.request('/api/auth/session', { headers: { cookie } })
  expect(after.status).toBe(401)
})

it('没有 Cookie 时登出也返回 204', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/logout', { method: 'POST' })
  expect(res.status).toBe(204)
})

it('停用用户不能登录', async () => {
  const { app, db } = await makeTestApp()
  db.prepare('UPDATE users SET active = 0 WHERE username = ?').run('admin')
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(401)
  expect(await res.json()).toEqual({
    error: { code: 'invalid_credentials', message: '用户名或密码错误' },
  })
})

it('缺少字段或非法 JSON 返回 400 invalid_request', async () => {
  const { app } = await makeTestApp()
  const cases = [
    { body: JSON.stringify({ username: 'admin' }) },
    { body: JSON.stringify({ username: 'admin', password: '' }) },
    { body: JSON.stringify({ username: '', password: 'admin-pass-1' }) },
    { body: JSON.stringify({ username: 'admin', password: 'admin-pass-1', remember: 'yes' }) },
    { body: '{bad json' },
  ]
  for (const { body } of cases) {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
})
