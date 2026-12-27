import { expect, it } from 'vitest'
import { migrate, openDatabase } from '../db'
import { UserRepo } from '../users/repo'
import { SessionRepo } from './sessions'

it('只存 token 哈希，过期后不可查到', () => {
  const db = openDatabase(':memory:'); migrate(db)
  const users = new UserRepo(db)
  const u = users.create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
  let now = 1000
  const sessions = new SessionRepo(db, { secret: 's'.repeat(32), now: () => now })
  const { token } = sessions.create(u.id, 60)
  const raw = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }
  expect(raw.token_hash).not.toBe(token)
  expect(sessions.find(token)).toEqual({ userId: u.id, expiresAt: 61000 })
  now = 61000
  expect(sessions.find(token)).toBeNull()
  expect(db.prepare('SELECT COUNT(*) AS count FROM sessions').get()).toEqual({ count: 0 })
})

it('delete 删除指定会话', () => {
  const db = openDatabase(':memory:'); migrate(db)
  const u = new UserRepo(db).create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
  const sessions = new SessionRepo(db, { secret: 's'.repeat(32), now: () => 1000 })
  const { token } = sessions.create(u.id, 60)
  expect(sessions.find(token)).toEqual({ userId: u.id, expiresAt: 61000 })
  sessions.delete(token)
  expect(sessions.find(token)).toBeNull()
})

it('deleteForUser 只删除该用户全部会话', () => {
  const db = openDatabase(':memory:'); migrate(db)
  const users = new UserRepo(db)
  const a = users.create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
  const b = users.create({ username: 'b', displayName: 'B', passwordHash: 'h', role: 'member' })
  const sessions = new SessionRepo(db, { secret: 's'.repeat(32), now: () => 1000 })
  const a1 = sessions.create(a.id, 60).token
  const a2 = sessions.create(a.id, 60).token
  const b1 = sessions.create(b.id, 60).token
  sessions.deleteForUser(a.id)
  expect(sessions.find(a1)).toBeNull()
  expect(sessions.find(a2)).toBeNull()
  expect(sessions.find(b1)).toEqual({ userId: b.id, expiresAt: 61000 })
})

it('不同 secret 生成的同一 token 哈希不匹配', () => {
  const db = openDatabase(':memory:'); migrate(db)
  const u = new UserRepo(db).create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
  const s1 = new SessionRepo(db, { secret: 's'.repeat(32), now: () => 1000 })
  const s2 = new SessionRepo(db, { secret: 't'.repeat(32), now: () => 1000 })
  const { token } = s1.create(u.id, 60)
  expect(s2.find(token)).toBeNull()
})
