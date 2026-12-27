import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

const base = { SESSION_SECRET: 'x'.repeat(32), NAVIDROME_URL: 'https://music.example.com' } as NodeJS.ProcessEnv

describe('loadConfig', () => {
  it('使用默认值', () => {
    const c = loadConfig(base)
    expect(c.port).toBe(8787)
    expect(c.host).toBe('127.0.0.1')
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

  it('HOST 可覆盖监听地址', () => {
    expect(loadConfig({ ...base, HOST: '0.0.0.0' } as NodeJS.ProcessEnv).host).toBe('0.0.0.0')
  })

  it('APP_ORIGINS 去掉每项首尾空白与末尾斜杠', () => {
    const c = loadConfig({
      ...base,
      APP_ORIGINS: ' https://app.example.com/ , http://localhost:5173/// , ',
    } as NodeJS.ProcessEnv)
    expect(c.allowedOrigins).toEqual(['https://app.example.com', 'http://localhost:5173'])
  })
})
