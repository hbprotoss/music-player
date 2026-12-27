export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export function apiUrl(path: string, base = document.baseURI): string {
  return new URL(path.replace(/^\/+/, ''), new URL('./', base)).toString()
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const hasBody = init.body !== undefined && init.body !== null
  if (hasBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers,
  })

  if (response.status === 204) {
    return undefined as T
  }

  if (!response.ok) {
    let code = 'http_error'
    let message = '请求失败'
    try {
      const data = (await response.json()) as {
        error?: { code?: unknown; message?: unknown }
      }
      if (typeof data?.error?.code === 'string' && typeof data?.error?.message === 'string') {
        code = data.error.code
        message = data.error.message
      }
    } catch {
      /* 忽略解析失败，使用默认错误 */
    }
    if (response.status === 401) {
      unauthorizedHandler?.()
    }
    throw new ApiError(response.status, code, message)
  }

  return (await response.json()) as T
}
