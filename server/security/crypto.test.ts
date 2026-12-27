import { expect, it } from 'vitest'
import { decryptSecret, encryptSecret, hmacToken, randomToken } from './crypto'

it('加密结果可解密、每次 IV 不同、密文不含明文', () => {
  const a = encryptSecret('nds_secret_key', 's'.repeat(32))
  const b = encryptSecret('nds_secret_key', 's'.repeat(32))
  expect(a).not.toBe(b)
  expect(a).not.toContain('nds_secret_key')
  expect(decryptSecret(a, 's'.repeat(32))).toBe('nds_secret_key')
  expect(() => decryptSecret(a, 't'.repeat(32))).toThrow()
})

it('密文格式为 v1.<iv>.<tag>.<ciphertext>，支持中文与空字符串', () => {
  const secret = 'k'.repeat(32)
  const payload = encryptSecret('中文密钥🔑', secret)
  expect(payload.split('.')).toHaveLength(4)
  expect(payload.split('.')[0]).toBe('v1')
  expect(decryptSecret(payload, secret)).toBe('中文密钥🔑')
  expect(decryptSecret(encryptSecret('', secret), secret)).toBe('')
})

it('篡改密文或格式非法时解密抛错', () => {
  const secret = 'k'.repeat(32)
  const payload = encryptSecret('value', secret)
  const parts = payload.split('.')
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}x`
  expect(() => decryptSecret(tampered, secret)).toThrow()
  expect(() => decryptSecret('v2.a.b.c', secret)).toThrow()
  expect(() => decryptSecret('not-a-payload', secret)).toThrow()
})

it('randomToken 生成 32 字节 base64url 且不重复', () => {
  const a = randomToken()
  const b = randomToken()
  expect(a).not.toBe(b)
  expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
})

it('hmacToken 对同一 secret/token 稳定，不同 secret 结果不同', () => {
  const a = hmacToken('s'.repeat(32), 'token')
  const b = hmacToken('s'.repeat(32), 'token')
  const c = hmacToken('t'.repeat(32), 'token')
  expect(a).toBe(b)
  expect(a).not.toBe(c)
  expect(a).not.toBe('token')
})
