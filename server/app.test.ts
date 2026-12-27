import { expect, it } from 'vitest'
import { createApp } from './app'
import { loadConfig } from './config'
import { openDatabase } from './db'

const config = loadConfig({
  SESSION_SECRET: 'x'.repeat(32),
  NAVIDROME_URL: 'https://music.example.com',
  ADMIN_USERNAME: 'admin',
  ADMIN_PASSWORD: 'admin-pass-1',
} as NodeJS.ProcessEnv)

it('health 返回 ok，未知 /api 路径返回 JSON 404', async () => {
  const app = await createApp({ config, db: openDatabase(':memory:') })
  const health = await app.request('/api/health')
  expect(health.status).toBe(200)
  expect(await health.json()).toEqual({ ok: true })

  const missing = await app.request('/api/nope')
  expect(missing.status).toBe(404)
  expect(await missing.json()).toMatchObject({ error: { code: 'not_found' } })
})
