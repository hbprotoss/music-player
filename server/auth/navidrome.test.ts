import { expect, it } from 'vitest'
import { Hono } from 'hono'
import { migrate, openDatabase } from '../db'
import { UserRepo } from '../users/repo'
import { SessionRepo } from './sessions'
import { requireAuth } from './middleware'
import { SESSION_COOKIE_NAME } from './cookies'
import { mapNavidromeError, requireNavidromeBinding } from './navidrome'
import { encryptSecret } from '../security/crypto'
import { loadConfig } from '../config'
import { SubsonicError } from '../navidrome/subsonic'
import type { AppEnv } from '../types'

const config = loadConfig({
  SESSION_SECRET: 'x'.repeat(32),
  NAVIDROME_URL: 'https://music.example.com',
} as NodeJS.ProcessEnv)

function setup() {
  const db = openDatabase(':memory:')
  migrate(db)
  const users = new UserRepo(db)
  const sessions = new SessionRepo(db, { secret: config.sessionSecret })
  const app = new Hono<AppEnv>()
  app.use('/music/*', requireAuth({ userRepo: users, sessionRepo: sessions }))
  app.use('/music/*', requireNavidromeBinding({ config }))
  app.get('/music/me', (c) => c.json({ navidrome: c.get('navidrome') }))
  app.get('/mapped/:case', (c) => {
    const kind = c.req.param('case')
    const error =
      kind === 'unreachable'
        ? new SubsonicError({ kind: 'unreachable', message: 'upstream secret detail' })
        : new SubsonicError({ kind: 'failed', code: Number(kind), message: 'upstream secret detail' })
    return mapNavidromeError(c, error)
  })
  return { db, users, sessions, app }
}

function createUserWithSession(users: UserRepo, sessions: SessionRepo) {
  const user = users.create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
  const { token } = sessions.create(user.id, 3600)
  return { user, cookie: `${SESSION_COOKIE_NAME}=${token}` }
}

it('未绑定或解密失败返回 409 navidrome_not_bound', async () => {
  const { users, sessions, app } = setup()
  const { user, cookie } = createUserWithSession(users, sessions)

  const unbound = await app.request('/music/me', { headers: { cookie } })
  expect(unbound.status).toBe(409)
  expect(await unbound.json()).toEqual({
    error: {
      code: 'navidrome_not_bound',
      message: '当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定',
    },
  })

  users.setNavidromeBinding(user.id, {
    username: 'xiaoman',
    apiKeyEnc: 'not-a-valid-encrypted-payload',
  })
  const malformed = await app.request('/music/me', { headers: { cookie } })
  expect(malformed.status).toBe(409)
  expect(await malformed.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })

  users.setNavidromeBinding(user.id, {
    username: 'xiaoman',
    apiKeyEnc: encryptSecret('nds_key', 'y'.repeat(32)),
  })
  const wrongSecret = await app.request('/music/me', { headers: { cookie } })
  expect(wrongSecret.status).toBe(409)
  expect(await wrongSecret.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
})

it('未登录时 requireAuth 先返回 401', async () => {
  const { app } = setup()
  const res = await app.request('/music/me')
  expect(res.status).toBe(401)
  expect(await res.json()).toMatchObject({ error: { code: 'unauthenticated' } })
})

it('绑定成功时把解密后的用户名与 apiKey 写入上下文', async () => {
  const { users, sessions, app } = setup()
  const { user, cookie } = createUserWithSession(users, sessions)
  users.setNavidromeBinding(user.id, {
    username: 'xiaoman',
    apiKeyEnc: encryptSecret('nds_key', config.sessionSecret),
  })

  const res = await app.request('/music/me', { headers: { cookie } })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({
    navidrome: { username: 'xiaoman', apiKey: 'nds_key' },
  })
})

it('错误映射：43→502 auth_failed、50→403、70→404、unreachable→502', async () => {
  const { app } = setup()

  const authFailed = await app.request('/mapped/43')
  expect(authFailed.status).toBe(502)
  expect(await authFailed.json()).toEqual({
    error: { code: 'navidrome_auth_failed', message: 'Navidrome 凭据无效，请重新绑定' },
  })

  const forbidden = await app.request('/mapped/50')
  expect(forbidden.status).toBe(403)
  expect(await forbidden.json()).toEqual({
    error: { code: 'navidrome_forbidden', message: 'Navidrome 账号无权限执行此操作' },
  })

  const notFound = await app.request('/mapped/70')
  expect(notFound.status).toBe(404)
  expect(await notFound.json()).toEqual({
    error: { code: 'not_found', message: '内容不存在' },
  })

  const unreachable = await app.request('/mapped/unreachable')
  expect(unreachable.status).toBe(502)
  expect(await unreachable.json()).toEqual({
    error: { code: 'navidrome_unreachable', message: '无法连接 Navidrome 服务' },
  })
})

it('错误映射：40/42→502 auth_failed，其他 failed→502 navidrome_error 且不泄露上游信息', async () => {
  const { app } = setup()

  for (const code of [40, 42]) {
    const res = await app.request(`/mapped/${code}`)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      error: { code: 'navidrome_auth_failed', message: 'Navidrome 凭据无效，请重新绑定' },
    })
  }

  for (const code of [0, 10, 41, 60, 71, 999]) {
    const res = await app.request(`/mapped/${code}`)
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body).toEqual({ error: { code: 'navidrome_error', message: 'Navidrome 请求失败' } })
    expect(JSON.stringify(body)).not.toContain('upstream secret detail')
  }
})
