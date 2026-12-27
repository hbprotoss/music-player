import { Algorithm, hash, verify } from '@node-rs/argon2'

const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS)
}

export async function verifyPassword(hashValue: string, password: string): Promise<boolean> {
  try {
    return await verify(hashValue, password)
  } catch {
    return false
  }
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) return '密码长度至少为 8 个字符'
  if (password.length > 128) return '密码长度不能超过 128 个字符'
  return null
}
