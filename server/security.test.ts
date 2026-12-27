import { expect, it } from 'vitest'
import { createApp } from './app'
import { loadConfig } from './config'
import { openDatabase } from './db'
import { login, makeTestApp } from './test/helpers'

it('连续 5 次错误后返回 429 和 Retry-After', async () => {
  const { app } = await makeTestApp({ trustProxy: true })
  for (let i = 0; i < 5; i++) {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })
    expect(res.status).toBe(401)
  }
  const blocked = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('retry-after')).toBeTruthy()
  expect(await blocked.json()).toMatchObject({ error: { code: 'rate_limited' } })
})

it('登录成功后重置失败计数', async () => {
  const { app } = await makeTestApp({ trustProxy: true })
  const fail = () =>
    app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })
  for (let i = 0; i < 4; i++) expect((await fail()).status).toBe(401)
  const success = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(success.status).toBe(200)
  for (let i = 0; i < 5; i++) expect((await fail()).status).toBe(401)
  expect((await fail()).status).toBe(429)
})

it('限流键使用小写去空格的用户名并在 trustProxy 下按首个 XFF 区分', async () => {
  const { app } = await makeTestApp({ trustProxy: true })
  const attempt = (xff: string, username: string) =>
    app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': xff },
      body: JSON.stringify({ username, password: 'wrong' }),
    })
  for (let i = 0; i < 5; i++) expect((await attempt('198.51.100.1, 10.0.0.1', ' Admin ')).status).toBe(401)
  expect((await attempt('198.51.100.1', 'admin')).status).toBe(429)
  expect((await attempt('198.51.100.2', 'admin')).status).toBe(401)
})

it('trustProxy=false 时忽略伪造的 X-Forwarded-For', async () => {
  const { app } = await makeTestApp({ trustProxy: false })
  for (let i = 0; i < 5; i++) {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${i}` },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })
    expect(res.status).toBe(401)
  }
  const blocked = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.200' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(blocked.status).toBe(429)
})

it('拒绝不在允许列表中的 Origin', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(403)
  expect(await res.json()).toEqual({
    error: { code: 'origin_not_allowed', message: '请求来源不被允许' },
  })
})

it('允许列表中的 Origin 可正常登录', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
    },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(200)
})

it('缺失 Origin 的非浏览器请求可正常登录', async () => {
  const { app } = await makeTestApp()
  const { res } = await login(app)
  expect(res.status).toBe(200)
})

it('GET 请求不受 Origin 校验影响', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/health', {
    headers: { origin: 'https://evil.example' },
  })
  expect(res.status).toBe(200)
})

it('PUT/PATCH/DELETE 同样执行 Origin 校验', async () => {
  const { app } = await makeTestApp()
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const res = await app.request('/api/me', {
      method,
      headers: { origin: 'https://evil.example' },
    })
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'origin_not_allowed' } })
  }
})

it('限流拦截时既不校验密码也不设置 Cookie', async () => {
  const { app } = await makeTestApp({ trustProxy: true })
  for (let i = 0; i < 5; i++) {
    await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })
  }
  const blocked = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('set-cookie')).toBeNull()
})

it('失败登录按配置延迟，成功登录不延迟', async () => {
  const sleeps: number[] = []
  const config = {
    ...loadConfig({
      SESSION_SECRET: 'x'.repeat(32),
      NAVIDROME_URL: 'https://music.example.com',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'admin-pass-1',
    } as NodeJS.ProcessEnv),
    cookieSecure: false,
    loginFailureDelayMs: 300,
  }
  const app = await createApp({
    config,
    db: openDatabase(':memory:'),
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  const fail = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong' }),
  })
  expect(fail.status).toBe(401)
  expect(sleeps).toEqual([300])

  const success = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(success.status).toBe(200)
  expect(sleeps).toEqual([300])
})
