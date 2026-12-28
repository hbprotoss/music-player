export interface SubsonicCredentials {
  username: string
  apiKey: string
}

export type SubsonicParam = string | number | boolean | undefined

// Navidrome 的 API key 认证不能与用户名参数 u 同时出现（Subsonic code 43）。
const AUTH_PARAMS = new Set(['u', 'apiKey', 'v', 'c', 'f'])

export interface SubsonicErrorInfo {
  kind: 'unreachable' | 'failed'
  code?: number
  message: string
}

export class SubsonicError extends Error implements SubsonicErrorInfo {
  kind: 'unreachable' | 'failed'
  code?: number

  constructor(info: SubsonicErrorInfo) {
    super(info.message)
    this.name = 'SubsonicError'
    this.kind = info.kind
    if (info.code !== undefined) this.code = info.code
  }
}

export interface SubsonicResponse {
  status: string
  error?: { code: number; message?: string }
  [key: string]: unknown
}

export interface SubsonicClientOptions {
  baseUrl: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  apiVersion?: string
  clientName?: string
}

export class SubsonicClient {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly apiVersion: string
  private readonly clientName: string

  constructor(opts: SubsonicClientOptions) {
    this.baseUrl = opts.baseUrl
    this.fetchImpl = opts.fetchImpl ?? fetch
    this.timeoutMs = opts.timeoutMs ?? 10000
    this.apiVersion = opts.apiVersion ?? '1.16.1'
    this.clientName = opts.clientName ?? 'shiyin'
  }

  buildUrl(method: string, params: Record<string, SubsonicParam>, creds: SubsonicCredentials): URL {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`
    const url = new URL(`rest/${method}`, base)
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && !AUTH_PARAMS.has(key)) url.searchParams.set(key, String(value))
    }
    url.searchParams.set('apiKey', creds.apiKey)
    url.searchParams.set('v', this.apiVersion)
    url.searchParams.set('c', this.clientName)
    url.searchParams.set('f', 'json')
    return url
  }

  async request<T = SubsonicResponse>(
    method: string,
    params: Record<string, SubsonicParam>,
    creds: SubsonicCredentials,
  ): Promise<T> {
    const url = this.buildUrl(method, params, creds)

    let response: Response
    try {
      response = await this.fetchImpl(url.toString(), {
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch {
      throw new SubsonicError({ kind: 'unreachable', message: '无法连接 Navidrome 服务' })
    }

    if (!response.ok) {
      throw new SubsonicError({ kind: 'unreachable', message: 'Navidrome 服务返回异常状态' })
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      throw new SubsonicError({ kind: 'unreachable', message: 'Navidrome 响应不是合法 JSON' })
    }

    const subsonic =
      typeof payload === 'object' && payload !== null
        ? (payload as { 'subsonic-response'?: unknown })['subsonic-response']
        : undefined
    if (typeof subsonic !== 'object' || subsonic === null || Array.isArray(subsonic)) {
      throw new SubsonicError({ kind: 'unreachable', message: 'Navidrome 响应格式不正确' })
    }

    const record = subsonic as { status?: unknown; error?: { code?: unknown; message?: unknown } }
    if (record.status === 'ok') return subsonic as T

    const code = typeof record.error?.code === 'number' ? record.error.code : undefined
    const message =
      typeof record.error?.message === 'string' && record.error.message.length > 0
        ? record.error.message
        : 'Navidrome 请求失败'
    throw new SubsonicError({
      kind: 'failed',
      ...(code !== undefined ? { code } : {}),
      message,
    })
  }

  async raw(
    method: string,
    params: Record<string, SubsonicParam>,
    creds: SubsonicCredentials,
    init?: RequestInit,
  ): Promise<Response> {
    const url = this.buildUrl(method, params, creds)
    try {
      return await this.fetchImpl(url.toString(), {
        headers: init?.headers,
        signal: init?.signal,
      })
    } catch {
      throw new SubsonicError({ kind: 'unreachable', message: '无法连接 Navidrome 服务' })
    }
  }
}
