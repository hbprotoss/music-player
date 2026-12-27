import type { DatabaseSync } from 'node:sqlite'

export type UserRole = 'admin' | 'member'
export const AVATAR_IDS = ['night', 'dusk', 'tide', 'lime', 'rose', 'mist', 'amber', 'neon'] as const

export interface UserRecord {
  id: number
  username: string
  displayName: string
  passwordHash: string
  role: UserRole
  active: boolean
  avatar: string
  navidromeUsername: string | null
  navidromeApiKeyEnc: string | null
  createdAt: number
  updatedAt: number
}

export interface PublicUser {
  id: number
  username: string
  displayName: string
  role: UserRole
  active: boolean
  avatar: string
  hasNavidromeBinding: boolean
  navidromeUsername: string | null
  createdAt: number
}

interface UserRow {
  id: number
  username: string
  display_name: string
  password_hash: string
  role: UserRole
  active: number
  avatar: string
  navidrome_username: string | null
  navidrome_api_key_enc: string | null
  created_at: number
  updated_at: number
}

function toUserRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    role: row.role,
    active: row.active !== 0,
    avatar: row.avatar,
    navidromeUsername: row.navidrome_username,
    navidromeApiKeyEnc: row.navidrome_api_key_enc,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    active: user.active,
    avatar: user.avatar,
    hasNavidromeBinding: user.navidromeApiKeyEnc !== null,
    navidromeUsername: user.navidromeUsername,
    createdAt: user.createdAt,
  }
}

export class UserRepo {
  constructor(private readonly db: DatabaseSync) {}

  findById(id: number): UserRecord | undefined {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
    return row ? toUserRecord(row) : undefined
  }

  findByUsername(username: string): UserRecord | undefined {
    const row = this.db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username.trim()) as UserRow | undefined
    return row ? toUserRecord(row) : undefined
  }

  list(): UserRecord[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY id ASC').all() as unknown as UserRow[]
    return rows.map(toUserRecord)
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
    return row.count
  }

  create(input: {
    username: string
    displayName: string
    passwordHash: string
    role: UserRole
    avatar?: string
  }): UserRecord {
    const username = input.username.trim()
    const displayName = input.displayName.trim()
    if (!username) throw new Error('用户名不能为空')
    if (!displayName) throw new Error('显示名不能为空')

    const now = Date.now()
    const result = this.db
      .prepare(
        `INSERT INTO users (username, display_name, password_hash, role, active, avatar, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(username, displayName, input.passwordHash, input.role, input.avatar ?? 'night', now, now)
    return this.findById(Number(result.lastInsertRowid))!
  }

  updateProfile(id: number, patch: { displayName?: string; avatar?: string }): UserRecord | undefined {
    const sets: string[] = []
    const values: (string | number)[] = []
    if (patch.displayName !== undefined) {
      const displayName = patch.displayName.trim()
      if (!displayName) throw new Error('显示名不能为空')
      sets.push('display_name = ?')
      values.push(displayName)
    }
    if (patch.avatar !== undefined) {
      sets.push('avatar = ?')
      values.push(patch.avatar)
    }
    if (sets.length === 0) return this.findById(id)
    sets.push('updated_at = ?')
    values.push(Date.now())
    this.db
      .prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values, id)
    return this.findById(id)
  }

  updateAdmin(
    id: number,
    patch: { displayName?: string; passwordHash?: string; active?: boolean },
  ): UserRecord | undefined {
    const sets: string[] = []
    const values: (string | number)[] = []
    if (patch.displayName !== undefined) {
      const displayName = patch.displayName.trim()
      if (!displayName) throw new Error('显示名不能为空')
      sets.push('display_name = ?')
      values.push(displayName)
    }
    if (patch.passwordHash !== undefined) {
      sets.push('password_hash = ?')
      values.push(patch.passwordHash)
    }
    if (patch.active !== undefined) {
      sets.push('active = ?')
      values.push(patch.active ? 1 : 0)
    }
    if (sets.length === 0) return this.findById(id)
    sets.push('updated_at = ?')
    values.push(Date.now())
    this.db
      .prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values, id)
    return this.findById(id)
  }

  setNavidromeBinding(id: number, binding: { username: string; apiKeyEnc: string }): UserRecord | undefined {
    this.db
      .prepare(
        `UPDATE users SET navidrome_username = ?, navidrome_api_key_enc = ?, updated_at = ? WHERE id = ?`,
      )
      .run(binding.username, binding.apiKeyEnc, Date.now(), id)
    return this.findById(id)
  }

  clearNavidromeBinding(id: number): UserRecord | undefined {
    this.db
      .prepare(
        `UPDATE users SET navidrome_username = NULL, navidrome_api_key_enc = NULL, updated_at = ? WHERE id = ?`,
      )
      .run(Date.now(), id)
    return this.findById(id)
  }
}
