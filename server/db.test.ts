import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { migrate, openDatabase } from './db'

describe('db', () => {
  it('migrate 后存在 users 与 sessions 表', () => {
    const db = openDatabase(':memory:')
    migrate(db)
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'sessions') ORDER BY name")
      .all()
      .map((row) => (row as { name: string }).name)
    expect(tables).toEqual(['sessions', 'users'])
    db.close()
  })

  it('openDatabase 能为临时文件创建父目录', () => {
    const dir = mkdtempSync(join(tmpdir(), 'shiyin-db-'))
    try {
      const path = join(dir, 'nested', 'data', 'test.sqlite')
      const db = openDatabase(path)
      db.close()
      expect(existsSync(path)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
