import { Hono, type Context } from 'hono'
import type { AppConfig } from '../config'
import { clientIp } from '../auth/clientIp'
import { clearSessionCookie, readSessionToken, setSessionCookie } from '../auth/cookies'
import { requireAuth } from '../auth/middleware'
import { verifyPassword } from '../auth/password'
import { Semaphore } from '../auth/concurrency'
import type { LoginRateLimiter } from '../auth/rateLimit'
import type { SessionRepo } from '../auth/sessions'
import type { AppEnv } from '../types'
import { toPublicUser, type UserRepo } from '../users/repo'

interface AuthRouteDeps {
  config: AppConfig
  userRepo: UserRepo
  sessionRepo: SessionRepo
  limiter: LoginRateLimiter
  sleep: (ms: number) => Promise<void>
}

function invalidRequest(c: Context<AppEnv>): Response {
  return c.json({ error: { code: 'invalid_request', message: '请求参数不合法' } }, 400)
}

function invalidCredentials(c: Context<AppEnv>): Response {
  return c.json({ error: { code: 'invalid_credentials', message: '用户名或密码错误' } }, 401)
}

function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number): Response {
  c.header('Retry-After', String(retryAfterSeconds))
  return c.json(
    { error: { code: 'rate_limited', message: '登录尝试过于频繁，请稍后再试' } },
    429,
  )
}

function parseLoginBody(raw: unknown): {
  username: string
  password: string
  remember: boolean
} | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const body = raw as Record<string, unknown>
  const { username, password, remember } = body
  if (typeof username !== 'string' || username.trim().length === 0) return null
  if (typeof password !== 'string' || password.length === 0) return null
  if (remember !== undefined && typeof remember !== 'boolean') return null
  return { username: username.trim(), password, remember: remember ?? false }
}

export function createAuthRoutes(deps: AuthRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>()
  const passwordVerifications = new Semaphore(4)
  const authMiddleware = requireAuth({
    userRepo: deps.userRepo,
    sessionRepo: deps.sessionRepo,
  })

  routes.post('/login', async (c) => {
    let raw: unknown
    try {
      raw = await c.req.json()
    } catch {
      return invalidRequest(c)
    }
    const input = parseLoginBody(raw)
    if (!input) return invalidRequest(c)

    const key = `${clientIp(c, deps.config.trustProxy)}:${input.username.trim().toLowerCase()}`
    // 在任何 await 之前同步占用一次尝试，避免并发请求绕过登录限流。
    const limit = deps.limiter.attempt(key)
    if (limit.blocked) {
      return rateLimited(c, limit.retryAfterSeconds ?? 60)
    }

    const failLogin = async (): Promise<Response> => {
      await deps.sleep(deps.config.loginFailureDelayMs)
      return invalidCredentials(c)
    }

    const user = deps.userRepo.findByUsername(input.username)
    if (!user || !user.active) {
      return failLogin()
    }
    const passwordOk = await passwordVerifications.run(() =>
      verifyPassword(user.passwordHash, input.password),
    )
    if (!passwordOk) {
      return failLogin()
    }

    deps.limiter.reset(key)
    const ttlSeconds = input.remember
      ? deps.config.rememberSessionTtlSeconds
      : deps.config.sessionTtlSeconds
    const { token } = deps.sessionRepo.create(user.id, ttlSeconds)
    setSessionCookie(c, token, {
      secure: deps.config.cookieSecure,
      ...(input.remember ? { maxAgeSeconds: deps.config.rememberSessionTtlSeconds } : {}),
    })
    // 原生客户端（NSH 应用）无法依赖浏览器 Cookie，显式请求时在响应体中返回令牌；
    // Web 端不发送该请求头，令牌仍然只存在于 HttpOnly Cookie 中。
    const includeToken = c.req.header('x-session-token') === '1'
    return c.json(
      includeToken ? { user: toPublicUser(user), token } : { user: toPublicUser(user) },
    )
  })

  routes.post('/logout', (c) => {
    const token = readSessionToken(c)
    if (token) {
      deps.sessionRepo.delete(token)
    }
    clearSessionCookie(c, { secure: deps.config.cookieSecure })
    return c.body(null, 204)
  })

  routes.get('/session', authMiddleware, (c) => {
    const user = c.get('user')
    return c.json({ user: toPublicUser(user) })
  })

  return routes
}
