import { Hono, type Context } from 'hono'
import { hashPassword, validatePassword } from '../auth/password'
import type { SessionRepo } from '../auth/sessions'
import type { AppEnv } from '../types'
import { toPublicUser, type UserRepo } from '../users/repo'

interface AdminUserRouteDeps {
  userRepo: UserRepo
  sessionRepo: SessionRepo
}

function invalidRequest(c: Context<AppEnv>, message = '请求参数不合法'): Response {
  return c.json({ error: { code: 'invalid_request', message } }, 400)
}

function userNotFound(c: Context<AppEnv>): Response {
  return c.json({ error: { code: 'user_not_found', message: '用户不存在' } }, 404)
}

function parseCreateBody(
  raw: unknown,
): { ok: true; value: { username: string; displayName: string; password: string } } | { ok: false; message: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, message: '请求参数不合法' }
  }
  const body = raw as Record<string, unknown>

  if (typeof body.username !== 'string' || body.username.trim().length === 0) {
    return { ok: false, message: '用户名不能为空' }
  }
  const username = body.username.trim()

  let displayName = username
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string') {
      return { ok: false, message: '显示名格式不正确' }
    }
    displayName = body.displayName.trim()
    if (displayName.length < 1 || displayName.length > 40) {
      return { ok: false, message: '显示名长度需为 1–40 个字符' }
    }
  }

  if (typeof body.password !== 'string') {
    return { ok: false, message: '密码格式不正确' }
  }
  const passwordError = validatePassword(body.password)
  if (passwordError) {
    return { ok: false, message: passwordError }
  }

  return { ok: true, value: { username, displayName, password: body.password } }
}

function parsePatchBody(
  raw: unknown,
): { ok: true; value: { displayName?: string; active?: boolean; password?: string } } | { ok: false; message: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, message: '请求参数不合法' }
  }
  const body = raw as Record<string, unknown>
  const patch: { displayName?: string; active?: boolean; password?: string } = {}

  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string') {
      return { ok: false, message: '显示名格式不正确' }
    }
    const displayName = body.displayName.trim()
    if (displayName.length < 1 || displayName.length > 40) {
      return { ok: false, message: '显示名长度需为 1–40 个字符' }
    }
    patch.displayName = displayName
  }

  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') {
      return { ok: false, message: '启用状态格式不正确' }
    }
    patch.active = body.active
  }

  if (body.password !== undefined) {
    if (typeof body.password !== 'string') {
      return { ok: false, message: '密码格式不正确' }
    }
    const passwordError = validatePassword(body.password)
    if (passwordError) {
      return { ok: false, message: passwordError }
    }
    patch.password = body.password
  }

  if (patch.displayName === undefined && patch.active === undefined && patch.password === undefined) {
    return { ok: false, message: '请求参数不合法' }
  }

  return { ok: true, value: patch }
}

function parseUserId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}

function isUniqueUsernameError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: users\.username/i.test(error.message)
}

export function createAdminRoutes(deps: AdminUserRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>()

  routes.get('/users', (c) => {
    const users = deps.userRepo.list().map(toPublicUser)
    return c.json({ users })
  })

  routes.post('/users', async (c) => {
    let raw: unknown
    try {
      raw = await c.req.json()
    } catch {
      return invalidRequest(c)
    }
    const parsed = parseCreateBody(raw)
    if (!parsed.ok) return invalidRequest(c, parsed.message)

    const { username, displayName, password } = parsed.value
    if (deps.userRepo.findByUsername(username)) {
      return c.json({ error: { code: 'username_taken', message: '用户名已被占用' } }, 409)
    }

    const passwordHash = await hashPassword(password)
    let user
    try {
      user = deps.userRepo.create({ username, displayName, passwordHash, role: 'member' })
    } catch (error) {
      if (isUniqueUsernameError(error)) {
        return c.json({ error: { code: 'username_taken', message: '用户名已被占用' } }, 409)
      }
      throw error
    }
    return c.json({ user: toPublicUser(user) }, 201)
  })

  routes.patch('/users/:id', async (c) => {
    const id = parseUserId(c.req.param('id'))
    if (id === null) return userNotFound(c)

    let raw: unknown
    try {
      raw = await c.req.json()
    } catch {
      return invalidRequest(c)
    }
    const parsed = parsePatchBody(raw)
    if (!parsed.ok) return invalidRequest(c, parsed.message)
    const patch = parsed.value

    const target = deps.userRepo.findById(id)
    if (!target) return userNotFound(c)

    if (patch.active === false && id === c.get('user').id) {
      return c.json(
        { error: { code: 'cannot_disable_self', message: '不能停用自己的账号' } },
        400,
      )
    }

    const passwordHash = patch.password !== undefined ? await hashPassword(patch.password) : undefined
    const updated = deps.userRepo.updateAdmin(id, {
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(passwordHash !== undefined ? { passwordHash } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
    })
    if (!updated) return userNotFound(c)

    if (patch.active === false || passwordHash !== undefined) {
      deps.sessionRepo.deleteForUser(id)
    }

    return c.json({ user: toPublicUser(updated) })
  })

  return routes
}
