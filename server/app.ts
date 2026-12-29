import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import type { AppConfig } from './config'
import { migrate } from './db'
import { requireAdmin, requireAuth } from './auth/middleware'
import { corsGuard } from './auth/cors'
import { mapNavidromeError } from './auth/navidrome'
import { originGuard } from './auth/origin'
import { LoginRateLimiter } from './auth/rateLimit'
import { SessionRepo } from './auth/sessions'
import { createAdminRoutes } from './routes/adminUsers'
import { createAuthRoutes } from './routes/auth'
import { createMeRoutes } from './routes/me'
import { createMusicRoutes } from './routes/music'
import { SubsonicError } from './navidrome/subsonic'
import type { AppEnv } from './types'
import { ensureInitialAdmin } from './users/bootstrap'
import { UserRepo } from './users/repo'

export interface AppDeps {
  config: AppConfig
  db: DatabaseSync
  fetchImpl?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export async function createApp(deps: AppDeps): Promise<Hono<AppEnv>> {
  migrate(deps.db)
  await ensureInitialAdmin(deps.db, deps.config)

  const userRepo = new UserRepo(deps.db)
  const sessionRepo = new SessionRepo(deps.db, {
    secret: deps.config.sessionSecret,
    now: deps.now,
  })

  const app = new Hono<AppEnv>()
  const loginLimiter = new LoginRateLimiter({
    maxFailures: 5,
    windowMs: 15 * 60_000,
    now: deps.now,
  })
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  app.use('/api/*', corsGuard(deps.config))
  app.use('/api/*', originGuard(deps.config))
  app.get('/api/health', (c) => c.json({ ok: true }))
  app.route(
    '/api/auth',
    createAuthRoutes({ config: deps.config, userRepo, sessionRepo, limiter: loginLimiter, sleep }),
  )
  const meAuth = requireAuth({ userRepo, sessionRepo })
  app.use('/api/me', meAuth)
  app.use('/api/me/*', meAuth)
  app.route('/api/me', createMeRoutes({ userRepo }))

  const adminAuth = requireAuth({ userRepo, sessionRepo })
  const adminOnly = requireAdmin()
  app.use('/api/admin', adminAuth, adminOnly)
  app.use('/api/admin/*', adminAuth, adminOnly)
  app.route(
    '/api/admin',
    createAdminRoutes({ config: deps.config, userRepo, sessionRepo, fetchImpl: deps.fetchImpl }),
  )

  app.route(
    '/api',
    createMusicRoutes({
      config: deps.config,
      userRepo,
      sessionRepo,
      fetchImpl: deps.fetchImpl,
      now: deps.now,
    }),
  )

  app.notFound((c) => {
    return c.json(
      {
        error: {
          code: 'not_found',
          message: '接口不存在',
        },
      },
      404,
    )
  })

  app.onError((error, c) => {
    if (error instanceof SubsonicError) {
      return mapNavidromeError(c, error)
    }
    console.error(error)
    return c.json(
      {
        error: {
          code: 'internal_error',
          message: '服务器内部错误',
        },
      },
      500,
    )
  })

  return app
}
