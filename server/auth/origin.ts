import type { MiddlewareHandler } from 'hono'
import type { AppConfig } from '../config'
import type { AppEnv } from '../types'

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function originGuard(config: AppConfig): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (UNSAFE_METHODS.has(c.req.method.toUpperCase())) {
      const origin = c.req.header('origin')
      if (origin !== undefined && !config.allowedOrigins.includes(origin)) {
        return c.json(
          { error: { code: 'origin_not_allowed', message: '请求来源不被允许' } },
          403,
        )
      }
    }
    await next()
  }
}
