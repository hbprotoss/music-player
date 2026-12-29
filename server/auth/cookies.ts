import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

export const SESSION_COOKIE_NAME = 'shiyin_session'

export function setSessionCookie(
  c: Context,
  token: string,
  opts: { secure: boolean; maxAgeSeconds?: number },
): void {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: opts.secure,
    ...(opts.maxAgeSeconds !== undefined ? { maxAge: opts.maxAgeSeconds } : {}),
  })
}

export function clearSessionCookie(c: Context, opts: { secure: boolean }): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: opts.secure,
  })
}

/**
 * 读取当前请求的会话令牌：
 * 1. `Authorization: Bearer <token>`（原生客户端 / NSH 应用）
 * 2. `?st=<token>`（`<Image>` / `AudioPlayer` 等无法自定义请求头的媒体请求）
 * 3. `shiyin_session` Cookie（Web 端）
 */
export function readSessionToken(c: Context): string | undefined {
  const authorization = c.req.header('authorization')
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
    const token = match?.[1]?.trim()
    if (token) return token
  }
  const queryToken = c.req.query('st')
  if (queryToken) return queryToken
  const token = getCookie(c, SESSION_COOKIE_NAME)
  return token ? token : undefined
}
