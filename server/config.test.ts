import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

const base = { SESSION_SECRET: 'x'.repeat(32), NAVIDROME_URL: 'https://music.example.com' } as NodeJS.ProcessEnv

describe('loadConfig', () => {
  it('使用默认值', () => {
    const c = loadConfig(base)
    expect(c.port).toBe(8787)
    expect(c.dbPath).toBe('./data/shiyin.sqlite')
    expect(c.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:4173', 'http://localhost:8787'])
    expect(c.cookieSecure).toBe(false)
    expect(c.trustProxy).toBe(false)
    expect(c.sessionTtlSeconds).toBe(43200)
    expect(c.rememberSessionTtlSeconds).toBe(2592000)
  })

  it('拒绝过短密钥和非法 Navidrome URL', () => {
    expect(() => loadConfig({ ...base, SESSION_SECRET: 'short' } as NodeJS.ProcessEnv)).toThrow()
    expect(() => loadConfig({ ...base, NAVIDROME_URL: 'ftp://x' } as NodeJS.ProcessEnv)).toThrow()
  })
})
