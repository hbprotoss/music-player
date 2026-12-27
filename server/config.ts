export interface AppConfig {
  port: number
  host: string
  dbPath: string
  sessionSecret: string
  navidromeUrl: string
  adminUsername?: string
  adminPasswordHash?: string
  adminPassword?: string
  allowedOrigins: string[]
  trustProxy: boolean
  cookieSecure: boolean
  loginFailureDelayMs: number
  sessionTtlSeconds: number
  rememberSessionTtlSeconds: number
}

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:8787',
]

function optional(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim()
  return value ? value : undefined
}

function parseBoolean(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const value = optional(env, key)
  if (value === undefined) return fallback
  const normalized = value.toLowerCase()
  if (['1', 'true', 'yes'].includes(normalized)) return true
  if (['0', 'false', 'no'].includes(normalized)) return false
  throw new Error(`${key} 必须是布尔值`)
}

function parseInteger(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  { min, max = Number.MAX_SAFE_INTEGER }: { min: number; max?: number },
): number {
  const value = optional(env, key)
  if (value === undefined) return fallback
  if (!/^-?\d+$/.test(value)) throw new Error(`${key} 必须是整数`)
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${key} 超出允许范围`)
  }
  return parsed
}

function parseAllowedOrigins(env: NodeJS.ProcessEnv): string[] {
  const raw = optional(env, 'APP_ORIGINS')
  if (raw === undefined) return [...DEFAULT_ALLOWED_ORIGINS]
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const sessionSecret = env.SESSION_SECRET ?? ''
  if (sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET 必填且长度至少 32 字符')
  }

  const navidromeUrl = optional(env, 'NAVIDROME_URL')
  if (!navidromeUrl) {
    throw new Error('NAVIDROME_URL 必填')
  }
  let parsedNavidromeUrl: URL
  try {
    parsedNavidromeUrl = new URL(navidromeUrl)
  } catch {
    throw new Error('NAVIDROME_URL 不是合法的 URL')
  }
  if (parsedNavidromeUrl.protocol !== 'http:' && parsedNavidromeUrl.protocol !== 'https:') {
    throw new Error('NAVIDROME_URL 必须使用 http 或 https')
  }

  const allowedOrigins = parseAllowedOrigins(env)
  if (allowedOrigins.length === 0) {
    throw new Error('APP_ORIGINS 不能为空')
  }

  return {
    port: parseInteger(env, 'PORT', 8787, { min: 1, max: 65535 }),
    host: optional(env, 'HOST') ?? '127.0.0.1',
    dbPath: optional(env, 'DB_PATH') ?? './data/shiyin.sqlite',
    sessionSecret,
    navidromeUrl,
    adminUsername: optional(env, 'ADMIN_USERNAME'),
    adminPasswordHash: optional(env, 'ADMIN_PASSWORD_HASH'),
    adminPassword: optional(env, 'ADMIN_PASSWORD'),
    allowedOrigins,
    trustProxy: parseBoolean(env, 'TRUST_PROXY', false),
    cookieSecure: parseBoolean(env, 'COOKIE_SECURE', env.NODE_ENV === 'production'),
    loginFailureDelayMs: parseInteger(env, 'LOGIN_FAILURE_DELAY_MS', 300, { min: 0 }),
    sessionTtlSeconds: parseInteger(env, 'SESSION_TTL_SECONDS', 43200, { min: 1 }),
    rememberSessionTtlSeconds: parseInteger(env, 'REMEMBER_SESSION_TTL_SECONDS', 2592000, { min: 1 }),
  }
}
