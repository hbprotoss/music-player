import { beforeEach, describe, expect, it } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { migrate, openDatabase } from '../db'
import { AVATAR_IDS, UserRepo, toPublicUser } from './repo'

let db: DatabaseSync
let repo: UserRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new UserRepo(db)
})

describe('UserRepo', () => {
  it('创建用户后 findByUsername 不区分大小写，且用户名被 trim', () => {
    const created = repo.create({
      username: '  Alice  ',
      displayName: 'Alice',
      passwordHash: 'hash-1',
      role: 'member',
    })
    expect(created.username).toBe('Alice')
    expect(created.avatar).toBe('night')
    expect(created.active).toBe(true)
    expect(created.createdAt).toBeGreaterThan(0)
    expect(repo.findByUsername('alice')?.id).toBe(created.id)
    expect(repo.findByUsername('ALICE')?.id).toBe(created.id)
    expect(repo.findById(created.id)?.username).toBe('Alice')
  })

  it('重复用户名抛错，空用户名或空显示名抛错', () => {
    repo.create({ username: 'Bob', displayName: 'Bob', passwordHash: 'h', role: 'member' })
    expect(() =>
      repo.create({ username: 'bob', displayName: 'Bob 2', passwordHash: 'h', role: 'member' }),
    ).toThrow()
    expect(() =>
      repo.create({ username: '   ', displayName: 'X', passwordHash: 'h', role: 'member' }),
    ).toThrow()
    expect(() =>
      repo.create({ username: 'ok', displayName: '  ', passwordHash: 'h', role: 'member' }),
    ).toThrow()
  })

  it('list() 按 id 排序，count() 统计数量', () => {
    const a = repo.create({ username: 'a', displayName: 'A', passwordHash: 'h', role: 'member' })
    const b = repo.create({ username: 'b', displayName: 'B', passwordHash: 'h', role: 'admin' })
    const c = repo.create({ username: 'c', displayName: 'C', passwordHash: 'h', role: 'member' })
    expect(repo.list().map((u) => u.id)).toEqual([a.id, b.id, c.id])
    expect(repo.count()).toBe(3)
  })

  it('updateProfile 只改显示名 / 头像', () => {
    const user = repo.create({
      username: 'carol',
      displayName: 'Carol',
      passwordHash: 'hash-original',
      role: 'member',
      avatar: 'rose',
    })
    const updated = repo.updateProfile(user.id, { displayName: 'Carol Chen', avatar: 'neon' })
    expect(updated).toMatchObject({
      displayName: 'Carol Chen',
      avatar: 'neon',
      passwordHash: 'hash-original',
      role: 'member',
      username: 'carol',
    })
    expect(repo.updateProfile(9999, { displayName: 'Nobody' })).toBeUndefined()
  })

  it('updateAdmin 可改密码 / 启用状态', () => {
    const user = repo.create({
      username: 'dave',
      displayName: 'Dave',
      passwordHash: 'old-hash',
      role: 'member',
    })
    const updated = repo.updateAdmin(user.id, { passwordHash: 'new-hash', active: false })
    expect(updated).toMatchObject({ passwordHash: 'new-hash', active: false, displayName: 'Dave' })
    expect(repo.updateAdmin(9999, { active: false })).toBeUndefined()
  })

  it('setNavidromeBinding / clearNavidromeBinding 生效', () => {
    const user = repo.create({ username: 'erin', displayName: 'Erin', passwordHash: 'h', role: 'member' })
    expect(user.navidromeUsername).toBeNull()
    expect(user.navidromeApiKeyEnc).toBeNull()

    const bound = repo.setNavidromeBinding(user.id, { username: 'erin_nd', apiKeyEnc: 'enc-secret' })
    expect(bound).toMatchObject({ navidromeUsername: 'erin_nd', navidromeApiKeyEnc: 'enc-secret' })
    expect(repo.setNavidromeBinding(9999, { username: 'x', apiKeyEnc: 'y' })).toBeUndefined()

    const cleared = repo.clearNavidromeBinding(user.id)
    expect(cleared).toMatchObject({ navidromeUsername: null, navidromeApiKeyEnc: null })
    expect(repo.clearNavidromeBinding(9999)).toBeUndefined()
  })

  it('toPublicUser 不暴露密码哈希与 API key，返回 hasNavidromeBinding', () => {
    expect(AVATAR_IDS).toContain('night')
    const user = repo.create({ username: 'frank', displayName: 'Frank', passwordHash: 'secret-hash', role: 'admin' })
    const without = toPublicUser(user)
    expect(without).toEqual({
      id: user.id,
      username: 'frank',
      displayName: 'Frank',
      role: 'admin',
      active: true,
      avatar: 'night',
      hasNavidromeBinding: false,
      navidromeUsername: null,
      createdAt: user.createdAt,
    })
    expect('passwordHash' in without).toBe(false)
    expect('navidromeApiKeyEnc' in without).toBe(false)

    const bound = toPublicUser(
      repo.setNavidromeBinding(user.id, { username: 'frank_nd', apiKeyEnc: 'enc' })!,
    )
    expect(bound.hasNavidromeBinding).toBe(true)
    expect(bound.navidromeUsername).toBe('frank_nd')
  })
})
