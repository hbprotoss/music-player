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

export function readSessionToken(c: Context): string | undefined {
  const token = getCookie(c, SESSION_COOKIE_NAME)
  return token ? token : undefined
}
