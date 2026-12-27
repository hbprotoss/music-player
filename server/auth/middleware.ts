import type { MiddlewareHandler } from 'hono'
import type { AppEnv } from '../types'
import type { UserRepo } from '../users/repo'
import type { SessionRepo } from './sessions'
import { readSessionToken } from './cookies'

export function requireAuth(deps: {
  userRepo: UserRepo
  sessionRepo: SessionRepo
}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = readSessionToken(c)
    const session = token ? deps.sessionRepo.find(token) : null
    const user = session ? deps.userRepo.findById(session.userId) : undefined
    if (!token || !session || !user || !user.active) {
      return c.json({ error: { code: 'unauthenticated', message: '请先登录' } }, 401)
    }
    c.set('user', user)
    c.set('sessionToken', token)
    await next()
  }
}

export function requireAdmin(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user')
    if (user.role !== 'admin') {
      return c.json({ error: { code: 'forbidden', message: '无权限执行此操作' } }, 403)
    }
    await next()
  }
}
