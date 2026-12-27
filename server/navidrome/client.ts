export interface NavidromeBindingErrorInfo {
  kind: 'invalid' | 'unreachable'
  code?: number
  message: string
}

export class NavidromeBindingError extends Error implements NavidromeBindingErrorInfo {
  kind: 'invalid' | 'unreachable'
  code?: number

  constructor(info: NavidromeBindingErrorInfo) {
    super(info.message)
    this.name = 'NavidromeBindingError'
    this.kind = info.kind
    if (info.code !== undefined) this.code = info.code
  }
}

export interface PingNavidromeOptions {
  baseUrl: string
  username: string
  apiKey: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export async function pingNavidrome(opts: PingNavidromeOptions): Promise<void> {
  const base = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`
  const url = new URL('rest/ping', base)
  url.searchParams.set('u', opts.username)
  url.searchParams.set('apiKey', opts.apiKey)
  url.searchParams.set('v', '1.16.1')
  url.searchParams.set('c', 'shiyin')
  url.searchParams.set('f', 'json')

  const fetchImpl = opts.fetchImpl ?? fetch

  let response: Response
  try {
    response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
    })
  } catch {
    throw new NavidromeBindingError({ kind: 'unreachable', message: '无法连接 Navidrome 服务' })
  }

  if (!response.ok) {
    throw new NavidromeBindingError({ kind: 'unreachable', message: 'Navidrome 服务返回异常状态' })
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new NavidromeBindingError({ kind: 'unreachable', message: 'Navidrome 响应不是合法 JSON' })
  }

  const subsonic =
    typeof payload === 'object' && payload !== null
      ? (payload as { 'subsonic-response'?: unknown })['subsonic-response']
      : undefined
  if (typeof subsonic !== 'object' || subsonic === null || Array.isArray(subsonic)) {
    throw new NavidromeBindingError({ kind: 'unreachable', message: 'Navidrome 响应格式不正确' })
  }

  const record = subsonic as { status?: unknown; error?: { code?: unknown; message?: unknown } }
  if (record.status === 'ok') return

  let code: number | undefined
  if (typeof record.error?.code === 'number') code = record.error.code
  const message =
    typeof record.error?.message === 'string' && record.error.message.length > 0
      ? record.error.message
      : 'Navidrome 校验失败'
  throw new NavidromeBindingError({
    kind: 'invalid',
    ...(code !== undefined ? { code } : {}),
    message,
  })
}
