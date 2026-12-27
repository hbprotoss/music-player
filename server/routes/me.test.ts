import { expect, it } from 'vitest'
import { Hono } from 'hono'
import { requireAdmin, requireAuth } from '../auth/middleware'
import { hashPassword } from '../auth/password'
import { SessionRepo } from '../auth/sessions'
import type { AppEnv } from '../types'
import { UserRepo } from '../users/repo'
import { login, makeTestApp } from '../test/helpers'

it('登录用户可查看并更新显示名和头像', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/me', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ displayName: '小满', avatar: 'rose' }),
  })
  expect(res.status).toBe(200)
  expect(((await res.json()) as { user: unknown }).user).toMatchObject({ displayName: '小满', avatar: 'rose' })

  const getRes = await app.request('/api/me', { headers: { cookie } })
  expect(getRes.status).toBe(200)
  expect(((await getRes.json()) as { user: unknown }).user).toMatchObject({ displayName: '小满', avatar: 'rose' })
})

it('非法头像返回 400', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/me', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ avatar: 'unknown' }),
  })
  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
})

it('显示名为空白、过长或未提供任何字段返回 400', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const bodies = [
    { displayName: '   ' },
    { displayName: 'a'.repeat(41) },
    {},
    { displayName: 123 },
    { avatar: null },
  ]
  for (const body of bodies) {
    const res = await app.request('/api/me', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
})

it('未登录访问 /api/me 子路径也被 requireAuth 拦截返回 401', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/me/anything')
  expect(res.status).toBe(401)
  expect(await res.json()).toMatchObject({ error: { code: 'unauthenticated' } })
})

it('未登录访问 /api/me 返回 401', async () => {
  const { app } = await makeTestApp()
  const getRes = await app.request('/api/me')
  expect(getRes.status).toBe(401)
  expect(await getRes.json()).toMatchObject({ error: { code: 'unauthenticated' } })

  const putRes = await app.request('/api/me', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: '小满' }),
  })
  expect(putRes.status).toBe(401)
})

it('普通用户也能访问 /api/me，requireAdmin 对普通用户返回 403', async () => {
  const { app, config, db } = await makeTestApp()
  const passwordHash = await hashPassword('member-pass-1')
  new UserRepo(db).create({
    username: 'momo',
    displayName: 'Momo',
    passwordHash,
    role: 'member',
  })

  const { cookie } = await login(app, 'momo', 'member-pass-1')
  const res = await app.request('/api/me', { headers: { cookie } })
  expect(res.status).toBe(200)
  expect(((await res.json()) as { user: unknown }).user).toMatchObject({
    username: 'momo',
    role: 'member',
  })

  const userRepo = new UserRepo(db)
  const sessionRepo = new SessionRepo(db, { secret: config.sessionSecret })
  const probe = new Hono<AppEnv>()
  probe.use('/admin', requireAuth({ userRepo, sessionRepo }), requireAdmin())
  probe.get('/admin', (c) => c.json({ ok: true }))
  const denied = await probe.request('/admin', { headers: { cookie } })
  expect(denied.status).toBe(403)
  expect(await denied.json()).toMatchObject({ error: { code: 'forbidden' } })
})
