import type { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import type { AppEnv } from '../types'
import { createApp } from '../app'
import { loadConfig, type AppConfig } from '../config'
import { openDatabase } from '../db'
import { encryptSecret } from '../security/crypto'
import { UserRepo } from '../users/repo'

export async function makeTestApp(
  overrides: Partial<AppConfig> = {},
  deps: { fetchImpl?: typeof fetch } = {},
) {
  const config = {
    ...loadConfig({
      SESSION_SECRET: 'x'.repeat(32),
      NAVIDROME_URL: 'https://music.example.com',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'admin-pass-1',
    } as NodeJS.ProcessEnv),
    cookieSecure: false,
    loginFailureDelayMs: 0,
    ...overrides,
  }
  const db = openDatabase(':memory:')
  const app = await createApp({ config, db, ...deps })
  return { app, config, db }
}

export async function login(app: Hono<AppEnv>, username = 'admin', password = 'admin-pass-1') {
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const setCookie = res.headers.get('set-cookie') ?? ''
  const cookie = setCookie.split(';')[0] ?? ''
  const body = (await res.json().catch(() => ({}))) as { user?: unknown }
  return { cookie, res, user: body.user }
}

export function bindTestNavidrome(
  db: DatabaseSync,
  config: AppConfig,
  userId = 1,
  username = 'admin',
  apiKey = 'nds_test_key',
) {
  const apiKeyEnc = encryptSecret(apiKey, config.sessionSecret)
  new UserRepo(db).setNavidromeBinding(userId, { username, apiKeyEnc })
}
