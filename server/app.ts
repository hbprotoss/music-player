import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import type { AppConfig } from './config'
import { migrate } from './db'
import { requireAuth } from './auth/middleware'
import { SessionRepo } from './auth/sessions'
import { createAuthRoutes } from './routes/auth'
import { createMeRoutes } from './routes/me'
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

  app.get('/api/health', (c) => c.json({ ok: true }))
  app.route(
    '/api/auth',
    createAuthRoutes({ config: deps.config, userRepo, sessionRepo }),
  )
  const meAuth = requireAuth({ userRepo, sessionRepo })
  app.use('/api/me', meAuth)
  app.use('/api/me/*', meAuth)
  app.route('/api/me', createMeRoutes({ userRepo }))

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
