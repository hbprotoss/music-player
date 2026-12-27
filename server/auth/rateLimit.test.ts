import { expect, it } from 'vitest'
import { LoginRateLimiter } from './rateLimit'

it('5 次失败后第 6 次被拦截，窗口过后恢复', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 5, windowMs: 15 * 60_000, now: () => now })
  for (let i = 0; i < 5; i++) rl.recordFailure('ip:admin')
  expect(rl.check('ip:admin')).toMatchObject({ blocked: true })
  now = 15 * 60_000
  expect(rl.check('ip:admin').blocked).toBe(false)
})

it('未达到阈值时不拦截，reset 后计数清零', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 5, windowMs: 15 * 60_000, now: () => now })
  for (let i = 0; i < 4; i++) rl.recordFailure('ip:admin')
  expect(rl.check('ip:admin').blocked).toBe(false)
  rl.recordFailure('ip:admin')
  expect(rl.check('ip:admin').blocked).toBe(true)
  rl.reset('ip:admin')
  expect(rl.check('ip:admin').blocked).toBe(false)
})

it('拦截时返回正整数 Retry-After 秒数', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 2, windowMs: 10_000, now: () => now })
  rl.recordFailure('k')
  rl.recordFailure('k')
  now = 4_500
  const result = rl.check('k')
  expect(result.blocked).toBe(true)
  expect(result.retryAfterSeconds).toBe(6)
})

it('窗口过期后重新累计失败次数', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 2, windowMs: 1_000, now: () => now })
  rl.recordFailure('k')
  rl.recordFailure('k')
  now = 1_000
  expect(rl.check('k').blocked).toBe(false)
  rl.recordFailure('k')
  expect(rl.check('k').blocked).toBe(false)
  rl.recordFailure('k')
  expect(rl.check('k').blocked).toBe(true)
})

it('attempt 同步占用尝试：前 5 次放行，第 6 次拦截', () => {
  const rl = new LoginRateLimiter({ maxFailures: 5, windowMs: 15 * 60_000, now: () => 0 })
  for (let i = 0; i < 5; i++) expect(rl.attempt('ip:admin').blocked).toBe(false)
  const blocked = rl.attempt('ip:admin')
  expect(blocked.blocked).toBe(true)
  expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
})

it('attempt 成功登录后 reset 清零，窗口过期后重新计数', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 2, windowMs: 1_000, now: () => now })
  expect(rl.attempt('k').blocked).toBe(false)
  expect(rl.attempt('k').blocked).toBe(false)
  expect(rl.attempt('k').blocked).toBe(true)
  rl.reset('k')
  expect(rl.attempt('k').blocked).toBe(false)
  expect(rl.attempt('k').blocked).toBe(false)
  expect(rl.attempt('k').blocked).toBe(true)
  now = 1_000
  expect(rl.attempt('k').blocked).toBe(false)
})
