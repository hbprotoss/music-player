import { expect, it } from 'vitest'
import { login, makeTestApp } from '../test/helpers'

async function createMember(
  app: Awaited<ReturnType<typeof makeTestApp>>['app'],
  cookie: string,
  input: { username?: string; displayName?: string; password?: string } = {},
) {
  const res = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      username: input.username ?? 'xiaoman',
      displayName: input.displayName,
      password: input.password ?? 'member-pass-1',
    }),
  })
  const body = (await res.json()) as { user: { id: number; username: string; role: string; active: boolean } }
  return { res, body }
}

it('未登录访问管理接口返回 401', async () => {
  const { app } = await makeTestApp()
  const listRes = await app.request('/api/admin/users')
  expect(listRes.status).toBe(401)
  expect(await listRes.json()).toMatchObject({ error: { code: 'unauthenticated' } })

  const createRes = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'xiaoman', password: 'member-pass-1' }),
  })
  expect(createRes.status).toBe(401)

  const patchRes = await app.request('/api/admin/users/1', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: '新名字' }),
  })
  expect(patchRes.status).toBe(401)
})

it('普通成员访问管理接口返回 403', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const { res: createRes } = await createMember(app, adminCookie)
  expect(createRes.status).toBe(201)

  const { cookie: memberCookie } = await login(app, 'xiaoman', 'member-pass-1')
  const listRes = await app.request('/api/admin/users', { headers: { cookie: memberCookie } })
  expect(listRes.status).toBe(403)
  expect(await listRes.json()).toMatchObject({ error: { code: 'forbidden' } })

  const createAnother = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: memberCookie },
    body: JSON.stringify({ username: 'momo', password: 'member-pass-2' }),
  })
  expect(createAnother.status).toBe(403)
  expect(await createAnother.json()).toMatchObject({ error: { code: 'forbidden' } })

  const patchRes = await app.request('/api/admin/users/1', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: memberCookie },
    body: JSON.stringify({ active: false }),
  })
  expect(patchRes.status).toBe(403)
})

it('管理员创建成员，响应与列表不含密码哈希', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const { res, body } = await createMember(app, cookie)
  expect(res.status).toBe(201)
  expect(body.user).toMatchObject({
    username: 'xiaoman',
    displayName: 'xiaoman',
    role: 'member',
    active: true,
  })
  expect(JSON.stringify(body)).not.toContain('member-pass-1')
  expect(JSON.stringify(body)).not.toContain('passwordHash')
  expect(JSON.stringify(body)).not.toContain('password_hash')
  expect(JSON.stringify(body)).not.toContain('navidromeApiKeyEnc')

  const listRes = await app.request('/api/admin/users', { headers: { cookie } })
  expect(listRes.status).toBe(200)
  const listBody = (await listRes.json()) as { users: unknown[] }
  expect(listBody.users).toHaveLength(2)
  expect(listBody.users).toContainEqual(
    expect.objectContaining({ username: 'xiaoman', displayName: 'xiaoman', role: 'member', active: true }),
  )
  expect(JSON.stringify(listBody)).not.toContain('member-pass-1')
  expect(JSON.stringify(listBody)).not.toContain('passwordHash')
  expect(JSON.stringify(listBody)).not.toContain('admin-pass-1')
})

it('创建成员支持自定义显示名并固定为 member 角色', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      username: '  xiaoman  ',
      displayName: '  小满  ',
      password: 'member-pass-1',
      role: 'admin',
    }),
  })
  expect(res.status).toBe(201)
  const body = (await res.json()) as { user: { username: string; displayName: string; role: string } }
  expect(body.user).toMatchObject({ username: 'xiaoman', displayName: '小满', role: 'member' })
})

it('重复用户名返回 409', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const first = await createMember(app, adminCookie)
  expect(first.res.status).toBe(201)

  const dup = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ username: 'xiaoman', password: 'member-pass-2' }),
  })
  expect(dup.status).toBe(409)
  expect(await dup.json()).toMatchObject({ error: { code: 'username_taken' } })

  const dupCase = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ username: 'XiaoMan', password: 'member-pass-2' }),
  })
  expect(dupCase.status).toBe(409)
  expect(await dupCase.json()).toMatchObject({ error: { code: 'username_taken' } })
})

it('创建成员校验用户名、显示名和密码长度', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const badBodies = [
    { username: '   ', password: 'member-pass-1' },
    { username: 'xiaoman', displayName: '   ', password: 'member-pass-1' },
    { username: 'xiaoman', displayName: 'a'.repeat(41), password: 'member-pass-1' },
    { username: 'xiaoman', password: 'short' },
    { username: 'xiaoman', password: 'a'.repeat(129) },
    { username: 'xiaoman', password: 12345678 },
    { username: 'xiaoman' },
  ]
  for (const body of badBodies) {
    const res = await app.request('/api/admin/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }

  const malformed = await app.request('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: '{bad',
  })
  expect(malformed.status).toBe(400)
  expect(await malformed.json()).toMatchObject({ error: { code: 'invalid_request' } })
})

it('停用成员会吊销其现有会话', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const { body } = await createMember(app, adminCookie)
  const { cookie: memberCookie } = await login(app, 'xiaoman', 'member-pass-1')
  expect((await app.request('/api/me', { headers: { cookie: memberCookie } })).status).toBe(200)

  const res = await app.request(`/api/admin/users/${body.user.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ active: false }),
  })
  expect(res.status).toBe(200)
  const patched = (await res.json()) as { user: { active: boolean; id: number } }
  expect(patched.user).toMatchObject({ id: body.user.id, active: false })
  expect(JSON.stringify(patched)).not.toContain('passwordHash')

  const meRes = await app.request('/api/me', { headers: { cookie: memberCookie } })
  expect(meRes.status).toBe(401)
  expect(await meRes.json()).toMatchObject({ error: { code: 'unauthenticated' } })

  const relogin = await login(app, 'xiaoman', 'member-pass-1')
  expect(relogin.res.status).toBe(401)
})

it('重置密码会吊销该用户会话', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const { body } = await createMember(app, adminCookie)
  const { cookie: memberCookie } = await login(app, 'xiaoman', 'member-pass-1')
  expect((await app.request('/api/me', { headers: { cookie: memberCookie } })).status).toBe(200)

  const res = await app.request(`/api/admin/users/${body.user.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ password: 'new-member-pass-1' }),
  })
  expect(res.status).toBe(200)
  const patched = await res.json()
  expect(JSON.stringify(patched)).not.toContain('new-member-pass-1')
  expect(JSON.stringify(patched)).not.toContain('passwordHash')

  const meRes = await app.request('/api/me', { headers: { cookie: memberCookie } })
  expect(meRes.status).toBe(401)

  const oldLogin = await login(app, 'xiaoman', 'member-pass-1')
  expect(oldLogin.res.status).toBe(401)
  const newLogin = await login(app, 'xiaoman', 'new-member-pass-1')
  expect(newLogin.res.status).toBe(200)
})

it('管理员可以修改成员显示名', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const { body } = await createMember(app, adminCookie)

  const res = await app.request(`/api/admin/users/${body.user.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: JSON.stringify({ displayName: '  小满同学  ' }),
  })
  expect(res.status).toBe(200)
  expect(((await res.json()) as { user: unknown }).user).toMatchObject({
    id: body.user.id,
    username: 'xiaoman',
    displayName: '小满同学',
    role: 'member',
    active: true,
  })
})

it('管理员不能停用自己', async () => {
  const { app } = await makeTestApp()
  const { cookie, user } = await login(app)
  const adminId = (user as { id: number }).id
  const res = await app.request(`/api/admin/users/${adminId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ active: false }),
  })
  expect(res.status).toBe(400)
  expect(await res.json()).toMatchObject({ error: { code: 'cannot_disable_self' } })

  const meRes = await app.request('/api/me', { headers: { cookie } })
  expect(meRes.status).toBe(200)
})

it('管理员也能使用普通用户接口', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const getRes = await app.request('/api/me', { headers: { cookie } })
  expect(getRes.status).toBe(200)
  expect(((await getRes.json()) as { user: unknown }).user).toMatchObject({
    username: 'admin',
    role: 'admin',
  })

  const putRes = await app.request('/api/me', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ displayName: '管理员', avatar: 'rose' }),
  })
  expect(putRes.status).toBe(200)
  expect(((await putRes.json()) as { user: unknown }).user).toMatchObject({
    displayName: '管理员',
    avatar: 'rose',
  })
})

it('操作不存在的用户返回 404', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  for (const id of ['9999', 'abc', '0']) {
    const res = await app.request(`/api/admin/users/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ displayName: '新名字' }),
    })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'user_not_found' } })
  }
})

it('PATCH 校验字段与密码', async () => {
  const { app } = await makeTestApp()
  const { cookie: adminCookie } = await login(app)
  const { body } = await createMember(app, adminCookie)

  const badBodies = [
    {},
    { displayName: '   ' },
    { displayName: 'a'.repeat(41) },
    { displayName: 123 },
    { active: 'false' },
    { active: 0 },
    { password: 'short' },
    { password: 'a'.repeat(129) },
    { password: null },
  ]
  for (const patch of badBodies) {
    const res = await app.request(`/api/admin/users/${body.user.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify(patch),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }

  const malformed = await app.request(`/api/admin/users/${body.user.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: adminCookie },
    body: 'not-json',
  })
  expect(malformed.status).toBe(400)
  expect(await malformed.json()).toMatchObject({ error: { code: 'invalid_request' } })

  // 校验失败不应改变用户状态或吊销会话
  const { cookie: memberCookie } = await login(app, 'xiaoman', 'member-pass-1')
  const meRes = await app.request('/api/me', { headers: { cookie: memberCookie } })
  expect(meRes.status).toBe(200)
})
