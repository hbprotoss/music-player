import { Hono, type Context } from 'hono'
import type { AppEnv } from '../types'
import { AVATAR_IDS, toPublicUser, type UserRepo } from '../users/repo'

interface MeRouteDeps {
  userRepo: UserRepo
}

function invalidRequest(c: Context<AppEnv>): Response {
  return c.json({ error: { code: 'invalid_request', message: '请求参数不合法' } }, 400)
}

function parseProfilePatch(
  raw: unknown,
): { displayName?: string; avatar?: string } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const body = raw as Record<string, unknown>
  const patch: { displayName?: string; avatar?: string } = {}

  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string') return null
    const displayName = body.displayName.trim()
    if (displayName.length < 1 || displayName.length > 40) return null
    patch.displayName = displayName
  }

  if (body.avatar !== undefined) {
    if (typeof body.avatar !== 'string') return null
    if (!(AVATAR_IDS as readonly string[]).includes(body.avatar)) return null
    patch.avatar = body.avatar
  }

  if (patch.displayName === undefined && patch.avatar === undefined) return null
  return patch
}

export function createMeRoutes(deps: MeRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>()

  routes.get('/', (c) => {
    return c.json({ user: toPublicUser(c.get('user')) })
  })

  routes.put('/', async (c) => {
    let raw: unknown
    try {
      raw = await c.req.json()
    } catch {
      return invalidRequest(c)
    }
    const patch = parseProfilePatch(raw)
    if (!patch) return invalidRequest(c)

    const user = c.get('user')
    const updated = deps.userRepo.updateProfile(user.id, patch)
    if (!updated) {
      return c.json({ error: { code: 'unauthenticated', message: '请先登录' } }, 401)
    }
    return c.json({ user: toPublicUser(updated) })
  })

  return routes
}
