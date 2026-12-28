import type { Context, MiddlewareHandler } from 'hono'
import type { AppConfig } from '../config'
import type { SubsonicError } from '../navidrome/subsonic'
import { decryptSecret } from '../security/crypto'
import type { AppEnv } from '../types'

export interface NavidromeCredentials {
  username: string
  apiKey: string
}

const NOT_BOUND_ERROR = {
  error: {
    code: 'navidrome_not_bound',
    message: '当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定',
  },
} as const

export function requireNavidromeBinding(deps: { config: AppConfig }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user')
    const username = user.navidromeUsername?.trim()
    const apiKeyEnc = user.navidromeApiKeyEnc?.trim()
    if (!username || !apiKeyEnc) {
      return c.json(NOT_BOUND_ERROR, 409)
    }

    let apiKey: string
    try {
      apiKey = decryptSecret(apiKeyEnc, deps.config.sessionSecret)
    } catch {
      return c.json(NOT_BOUND_ERROR, 409)
    }
    if (!apiKey) {
      return c.json(NOT_BOUND_ERROR, 409)
    }

    c.set('navidrome', { username, apiKey })
    await next()
  }
}

export function mapNavidromeError(c: Context<AppEnv>, error: SubsonicError): Response {
  if (error.kind === 'unreachable') {
    return c.json(
      { error: { code: 'navidrome_unreachable', message: '无法连接 Navidrome 服务' } },
      502,
    )
  }

  switch (error.code) {
    case 40:
    case 42:
    case 43:
    case 44:
      return c.json(
        { error: { code: 'navidrome_auth_failed', message: 'Navidrome 凭据无效，请重新绑定' } },
        502,
      )
    case 50:
      return c.json(
        { error: { code: 'navidrome_forbidden', message: 'Navidrome 账号无权限执行此操作' } },
        403,
      )
    case 70:
      return c.json({ error: { code: 'not_found', message: '内容不存在' } }, 404)
    default:
      return c.json({ error: { code: 'navidrome_error', message: 'Navidrome 请求失败' } }, 502)
  }
}
