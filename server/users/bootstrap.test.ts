import { expect, it } from 'vitest'
import { loadConfig } from '../config'
import { migrate, openDatabase } from '../db'
import { ensureInitialAdmin } from './bootstrap'
import { UserRepo } from './repo'

const config = loadConfig({
  SESSION_SECRET: 'x'.repeat(32),
  NAVIDROME_URL: 'https://music.example.com',
} as NodeJS.ProcessEnv)

it('空库时创建管理员，已有用户时不重复创建', async () => {
  const db = openDatabase(':memory:')
  migrate(db)
  await ensureInitialAdmin(db, { ...config, adminUsername: 'admin', adminPassword: 'admin-pass-1' })
  await ensureInitialAdmin(db, { ...config, adminUsername: 'admin', adminPassword: 'admin-pass-1' })
  const users = new UserRepo(db).list()
  expect(users).toHaveLength(1)
  expect(users[0]).toMatchObject({ username: 'admin', role: 'admin', active: true })
  expect(users[0].passwordHash).not.toBe('admin-pass-1')
})

it('空库且缺少管理员配置时抛错', async () => {
  const db = openDatabase(':memory:')
  migrate(db)
  await expect(
    ensureInitialAdmin(db, {
      ...config,
      adminUsername: undefined,
      adminPassword: undefined,
      adminPasswordHash: undefined,
    }),
  ).rejects.toThrow()
})

it('ADMIN_PASSWORD_HASH 格式非法时抛错且不创建管理员', async () => {
  const db = openDatabase(':memory:')
  migrate(db)
  await expect(
    ensureInitialAdmin(db, {
      ...config,
      adminUsername: 'admin',
      adminPasswordHash: 'not-an-argon2-hash',
    }),
  ).rejects.toThrow('ADMIN_PASSWORD_HASH 格式不正确')
  expect(new UserRepo(db).count()).toBe(0)
})

it('优先使用 ADMIN_PASSWORD_HASH', async () => {
  const db = openDatabase(':memory:')
  migrate(db)
  await ensureInitialAdmin(db, {
    ...config,
    adminUsername: 'root',
    adminPasswordHash: '$argon2id$v=19$m=19456,t=2,p=1$abc$def',
    adminPassword: 'ignored-password',
  })
  const [user] = new UserRepo(db).list()
  expect(user).toMatchObject({
    username: 'root',
    displayName: 'root',
    avatar: 'night',
    role: 'admin',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$abc$def',
  })
})
