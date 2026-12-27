import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import type { AppConfig } from './config'

export interface AppDeps {
  config: AppConfig
  db: DatabaseSync
  fetchImpl?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export async function createApp(_deps: AppDeps): Promise<Hono> {
  const app = new Hono()

  app.get('/api/health', (c) => c.json({ ok: true }))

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
