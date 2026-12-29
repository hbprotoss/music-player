import type { MiddlewareHandler } from 'hono'
import type { AppConfig } from '../config'
import type { AppEnv } from '../types'

const ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'
const ALLOW_HEADERS = 'Content-Type, Authorization, X-Session-Token, Range, If-Range'
const EXPOSE_HEADERS = 'Content-Range, Accept-Ranges, Retry-After'

/**
 * 允许 `APP_ORIGINS` 中的来源跨域访问 `/api/*`（NSH Web 构建在开发服务器 / 独立静态站点上
 * 直连 BFF 时需要）。只对白名单来源回显 `Access-Control-Allow-Origin`，并处理预检请求。
 */
export function corsGuard(config: AppConfig): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const origin = c.req.header('origin')
    if (origin !== undefined && config.allowedOrigins.includes(origin)) {
      c.header('Access-Control-Allow-Origin', origin)
      c.header('Access-Control-Allow-Credentials', 'true')
      c.header('Access-Control-Expose-Headers', EXPOSE_HEADERS)
      c.header('Vary', 'Origin')
      if (c.req.method.toUpperCase() === 'OPTIONS') {
        c.header('Access-Control-Allow-Methods', ALLOW_METHODS)
        c.header('Access-Control-Allow-Headers', ALLOW_HEADERS)
        c.header('Access-Control-Max-Age', '600')
        return c.body(null, 204)
      }
    }
    await next()
  }
}
