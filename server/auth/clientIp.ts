import type { Context } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'

export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim()
      if (first) return first
    }
  }
  try {
    const address = getConnInfo(c).remote.address
    return address ?? 'unknown'
  } catch {
    return 'unknown'
  }
}
