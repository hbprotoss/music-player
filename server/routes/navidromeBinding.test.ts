import { expect, it, vi } from 'vitest'
import { decryptSecret } from '../security/crypto'
import { login, makeTestApp } from '../test/helpers'

type TestApp = Awaited<ReturnType<typeof makeTestApp>>['app']

function okPingResponse() {
  return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 })
}

function failedPingResponse(code = 40) {
  return new Response(
    JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code, message: 'Wrong username or password' } } }),
    { status: 200 },
  )
}

async function createMember(app: TestApp, cookie: string, username = 'xiaoman') {
  const res = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ username, password: 'member-pass-1' }),
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { user: { id: number; username: string } }
}

function bind(app: TestApp, cookie: string, userId: number, body: unknown) {
  return app.request(`/api/admin/users/${userId}/navidrome`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
}

function bindingRow(db: Awaited<ReturnType<typeof makeTestApp>>['db'], id: number) {
  return db
    .prepare('SELECT navidrome_username, navidrome_api_key_enc FROM users WHERE id = ?')
    .get(id) as { navidrome_username: string | null; navidrome_api_key_enc: string | null }
}

it('绑定成功：调用 ping、加密入库、响应不泄露 key', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app, db, config } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const res = await bind(app, cookie, created.user.id, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { user: Record<string, unknown> }
  expect(body.user.hasNavidromeBinding).toBe(true)
  expect(body.user.navidromeUsername).toBe('xiaoman')
  expect(JSON.stringify(body)).not.toContain('nds_super_secret')

  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const row = bindingRow(db, created.user.id)
  expect(row.navidrome_username).toBe('xiaoman')
  expect(row.navidrome_api_key_enc).toBeTruthy()
  expect(row.navidrome_api_key_enc).not.toContain('nds_super_secret')
  expect(decryptSecret(row.navidrome_api_key_enc!, config.sessionSecret)).toBe('nds_super_secret')
})

it('绑定成功：username 与 apiKey 去除首尾空白后使用', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    expect(url.searchParams.get('u')).toBe('xiaoman')
    expect(url.searchParams.get('apiKey')).toBe('nds_super_secret')
    return okPingResponse()
  })
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const res = await bind(app, cookie, created.user.id, { username: '  xiaoman  ', apiKey: '  nds_super_secret  ' })
  expect(res.status).toBe(200)
  expect(bindingRow(db, created.user.id).navidrome_username).toBe('xiaoman')
})

it('ping 失败返回 422 且不落库', async () => {
  const fetchImpl = vi.fn(async () => failedPingResponse(40))
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const res = await bind(app, cookie, created.user.id, { username: 'xiaoman', apiKey: 'nds_bad_key' })
  expect(res.status).toBe(422)
  const body = await res.json()
  expect(body).toMatchObject({ error: { code: 'navidrome_invalid' } })
  expect(typeof (body as { error: { message: string } }).error.message).toBe('string')
  expect(JSON.stringify(body)).not.toContain('nds_bad_key')
  const row = bindingRow(db, created.user.id)
  expect(row.navidrome_username).toBeNull()
  expect(row.navidrome_api_key_enc).toBeNull()
})

it('网络不可达返回 502', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new TypeError('fetch failed')
  })
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const res = await bind(app, cookie, created.user.id, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(res.status).toBe(502)
  const body = await res.json()
  expect(body).toMatchObject({ error: { code: 'navidrome_unreachable' } })
  expect(typeof (body as { error: { message: string } }).error.message).toBe('string')
  expect(bindingRow(db, created.user.id).navidrome_api_key_enc).toBeNull()
})

it('apiKey 不以 nds_ 开头返回 400 且不调用 fetch', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const res = await bind(app, cookie, created.user.id, { username: 'xiaoman', apiKey: 'plain_secret' })
  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(bindingRow(db, created.user.id).navidrome_api_key_enc).toBeNull()
})

it('username 为空或字段类型错误返回 400 且不调用 fetch', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  for (const payload of [
    { username: '   ', apiKey: 'nds_super_secret' },
    { username: 'xiaoman' },
    { username: 'xiaoman', apiKey: 123 },
    { username: 'xiaoman', apiKey: 'nds_' },
    null,
  ]) {
    const res = await bind(app, cookie, created.user.id, payload)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('用户名不存在返回 404 且不调用 fetch', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)

  const res = await bind(app, cookie, 9999, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(res.status).toBe(404)
  expect(await res.json()).toMatchObject({ error: { code: 'user_not_found' } })
  const invalidId = await bind(app, cookie, 0, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(invalidId.status).toBe(404)
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('DELETE 清除绑定', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await createMember(app, cookie)

  const bindRes = await bind(app, cookie, created.user.id, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(bindRes.status).toBe(200)

  const res = await app.request(`/api/admin/users/${created.user.id}/navidrome`, {
    method: 'DELETE',
    headers: { cookie },
  })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { user: Record<string, unknown> }
  expect(body.user.hasNavidromeBinding).toBe(false)
  expect(body.user.navidromeUsername).toBeNull()
  expect(JSON.stringify(body)).not.toContain('nds_super_secret')
  const row = bindingRow(db, created.user.id)
  expect(row.navidrome_username).toBeNull()
  expect(row.navidrome_api_key_enc).toBeNull()
})

it('DELETE 用户不存在返回 404', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/admin/users/9999/navidrome', {
    method: 'DELETE',
    headers: { cookie },
  })
  expect(res.status).toBe(404)
  expect(await res.json()).toMatchObject({ error: { code: 'user_not_found' } })
})

it('绑定接口未登录 401，普通成员 403', async () => {
  const fetchImpl = vi.fn(async () => okPingResponse())
  const { app } = await makeTestApp({}, { fetchImpl })
  const { cookie: adminCookie } = await login(app)
  const created = await createMember(app, adminCookie)
  const { cookie: memberCookie } = await login(app, 'xiaoman', 'member-pass-1')

  const unauthPut = await app.request(`/api/admin/users/${created.user.id}/navidrome`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'xiaoman', apiKey: 'nds_super_secret' }),
  })
  expect(unauthPut.status).toBe(401)
  expect(await unauthPut.json()).toMatchObject({ error: { code: 'unauthenticated' } })

  const unauthDelete = await app.request(`/api/admin/users/${created.user.id}/navidrome`, { method: 'DELETE' })
  expect(unauthDelete.status).toBe(401)

  const memberPut = await bind(app, memberCookie, created.user.id, { username: 'xiaoman', apiKey: 'nds_super_secret' })
  expect(memberPut.status).toBe(403)
  expect(await memberPut.json()).toMatchObject({ error: { code: 'forbidden' } })

  const memberDelete = await app.request(`/api/admin/users/${created.user.id}/navidrome`, {
    method: 'DELETE',
    headers: { cookie: memberCookie },
  })
  expect(memberDelete.status).toBe(403)
  expect(fetchImpl).not.toHaveBeenCalled()
})
