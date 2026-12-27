import { expect, it } from 'vitest'
import { hashPassword, validatePassword, verifyPassword } from './password'

it('Argon2id 哈希可验证且不保存明文', async () => {
  const hash = await hashPassword('correct horse battery')
  expect(hash).toContain('$argon2id$')
  expect(hash).not.toContain('correct horse battery')
  expect(await verifyPassword(hash, 'correct horse battery')).toBe(true)
  expect(await verifyPassword(hash, 'wrong')).toBe(false)
})

it('密码长度限制 8–128', () => {
  expect(validatePassword('1234567')).toBeTruthy()
  expect(validatePassword('12345678')).toBeNull()
  expect(validatePassword('x'.repeat(129))).toBeTruthy()
})
