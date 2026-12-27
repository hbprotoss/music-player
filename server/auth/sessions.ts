import type { DatabaseSync } from 'node:sqlite'
import { hmacToken, randomToken } from '../security/crypto'

export interface SessionInfo {
  userId: number
  expiresAt: number
}

interface SessionRow {
  user_id: number
  expires_at: number
}

export class SessionRepo {
  private readonly secret: string
  private readonly now: () => number

  constructor(
    private readonly db: DatabaseSync,
    opts: { secret: string; now?: () => number },
  ) {
    this.secret = opts.secret
    this.now = opts.now ?? (() => Date.now())
  }

  create(userId: number, ttlSeconds: number): { token: string; expiresAt: number } {
    const token = randomToken()
    const now = this.now()
    const expiresAt = now + ttlSeconds * 1000
    this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .run(hmacToken(this.secret, token), userId, now, expiresAt)
    return { token, expiresAt }
  }

  find(token: string): SessionInfo | null {
    const tokenHash = hmacToken(this.secret, token)
    const row = this.db
      .prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as SessionRow | undefined
    if (!row) return null
    if (row.expires_at <= this.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
      return null
    }
    return { userId: row.user_id, expiresAt: row.expires_at }
  }

  delete(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hmacToken(this.secret, token))
  }

  deleteForUser(userId: number): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
  }
}
