import type { DatabaseSync } from 'node:sqlite'
import type { AppConfig } from '../config'
import { hashPassword, validatePassword } from '../auth/password'
import { UserRepo } from './repo'

export async function ensureInitialAdmin(db: DatabaseSync, config: AppConfig): Promise<void> {
  const repo = new UserRepo(db)
  if (repo.count() > 0) return

  const username = config.adminUsername?.trim()
  if (!username) {
    throw new Error('首次启动必须配置 ADMIN_USERNAME')
  }

  const passwordHash = config.adminPasswordHash?.trim()
  const password = config.adminPassword
  if (!passwordHash && !password) {
    throw new Error('首次启动必须配置 ADMIN_PASSWORD_HASH 或 ADMIN_PASSWORD')
  }

  let resolvedHash: string
  if (passwordHash) {
    resolvedHash = passwordHash
  } else {
    const error = validatePassword(password!)
    if (error) {
      throw new Error(`ADMIN_PASSWORD 不符合要求：${error}`)
    }
    resolvedHash = await hashPassword(password!)
  }

  repo.create({
    username,
    displayName: username,
    passwordHash: resolvedHash,
    role: 'admin',
    avatar: 'night',
  })
}
