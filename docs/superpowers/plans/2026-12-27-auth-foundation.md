# 登录认证与账号基础 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为拾音 SHIYIN 建立可公网部署的多用户登录与账号基础：BFF 自建账号、服务端会话、管理员用户管理、账号资料（显示名 / 预设头像）以及按成员绑定 Navidrome 凭据。

**Architecture:** 在现有 Vue 3 PWA 旁新增 `server/`（Node 24 + Hono + `node:sqlite`），由 BFF 负责认证与账号数据；前端通过同源 Cookie 调用 `/api/*`，Vite 开发 / 预览代理到 `localhost:8787`。本计划是设计文档一期中的第一个里程碑，只做认证与账号基础，不改现有占位曲库；Navidrome 曲库 / 播放 / 歌词接入由后续计划完成。

**Tech Stack:** Node 24（内置 `node:sqlite`）、TypeScript、Hono 5、`@hono/node-server`、`@node-rs/argon2`（Argon2id）、Vitest、Vue 3、Vite、现有设计令牌与组件。

**Spec:** `docs/navidrome-integration-analysis.md`（§2.1、§4 认证 / 用户接口、§5.6、§7 一期）

## Global Constraints

- 面向公网访问与家庭共用；不开放注册，初始管理员由环境变量创建。
- 管理员账号同时拥有普通用户全部音乐功能；`admin` 只额外拥有 `/api/admin/*` 权限，不能读取或操作其他成员的私有音乐数据或 Navidrome API key。
- 每位成员（含管理员）在 Navidrome 后台手工建号，由管理员在 BFF 绑定其 `nds_` API key；BFF 不使用管理员凭据代办 Subsonic 请求。
- API key 只在后端加密存储，任何接口响应都不得返回明文或密文；前端只持有会话 Cookie。
- 会话 Cookie 必须 `httpOnly`、`SameSite=Lax`、`Path=/`；生产环境 `Secure`，公网部署由反向代理提供 HTTPS。
- 登录失败统一返回「用户名或密码错误」；登录接口按 IP + 用户名限流。
- 密码使用 Argon2id 哈希（memoryCost 19456、timeCost 2、parallelism 1），密码长度 8–128。
- 所有写接口（POST / PUT / PATCH / DELETE）校验 `Origin`，允许列表来自 `APP_ORIGINS`；缺少 `Origin` 的非浏览器请求放行。
- 所有接口错误体统一为 `{ "error": { "code": string, "message": string } }`；未登录统一 401。
- 账号资料中的头像本阶段使用现有 8 个预设封面 id：`night`、`dusk`、`tide`、`lime`、`rose`、`mist`、`amber`、`neon`；上传头像延后。
- 沿用现有中文界面、设计令牌与组件；TypeScript 严格模式，不引入新的前端 UI 框架。
- 每个任务完成后运行对应测试并提交（不 push）。

## Review Focus

1. **公网暴力破解与限流绕过**：连续错误登录应被 429 拦截；`trustProxy=false` 时伪造 `X-Forwarded-For` 不能换桶；成功登录应重置计数。
2. **CSRF / 跨站写请求**：带不在 `APP_ORIGINS` 中的 `Origin` 的 POST / PUT / PATCH / DELETE 必须 403；允许来源和同源请求正常。
3. **账号状态变更后的旧会话**：停用账号或重置密码后，该用户已持有的 Cookie 必须立即失效；管理员不能停用自己。
4. **管理员与数据隔离**：管理员能使用 `/api/me` 等普通功能；但成员接口返回 403；用户列表与绑定响应不泄露密码哈希或 Navidrome key；校验失败的绑定不能落库。
5. **Navidrome 绑定失败路径**：Subsonic 返回失败码、HTTP 错误、超时、网络异常都必须拒绝保存并给出可理解错误；API key 不以明文出现在数据库。
6. **离线与失效会话**：`/api/auth/session` 返回 401 时清掉本地缓存用户；网络不可达但本地有上次用户资料时保留应用外壳可离线打开，并标记离线状态。

---

### Task 1: BFF 脚手架、配置、SQLite 与健康检查

**Files:**
- Modify: `package.json`
- Create: `vitest.config.ts`
- Create: `tsconfig.server.json`
- Create: `.env.example`
- Create: `server/config.ts`
- Create: `server/db.ts`
- Create: `server/app.ts`
- Create: `server/index.ts`
- Test: `server/config.test.ts`, `server/db.test.ts`, `server/app.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `AppConfig`、`loadConfig(env?: NodeJS.ProcessEnv): AppConfig`
  - `openDatabase(path: string): DatabaseSync`、`migrate(db: DatabaseSync): void`
  - `AppDeps { config: AppConfig; db: DatabaseSync; fetchImpl?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void> }`
  - `createApp(deps: AppDeps): Promise<Hono>`
  - `GET /api/health` → `{ ok: true }`

- [ ] **Step 1: 更新依赖与脚本**

在 `package.json` 添加依赖：`hono@^5.0.6`、`@hono/node-server@^2.2.0`、`@node-rs/argon2@^2.2.2`、`tsx@^4.23.16`；开发依赖：`vitest@^5.1.2`、`happy-dom@^21.0.4`、`concurrently@^10.1.0`、`@types/node@^24.0.0`。

脚本改为：
```json
{
  "dev": "concurrently -k -n web,api -c cyan,magenta \"vite\" \"tsx watch server/index.ts\"",
  "dev:web": "vite",
  "dev:server": "tsx watch server/index.ts",
  "start:server": "tsx server/index.ts",
  "hash-password": "tsx scripts/hash-password.ts",
  "test": "vitest run",
  "build": "vue-tsc --noEmit && tsc -p tsconfig.sw.json && tsc -p tsconfig.server.json --noEmit && vite build",
  "typecheck": "vue-tsc --noEmit && tsc -p tsconfig.sw.json && tsc -p tsconfig.server.json --noEmit"
}
```

`tsconfig.server.json`：
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "types": ["node"],
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["server/**/*.ts", "scripts/hash-password.ts"]
}
```

`vitest.config.ts` 使用 `defineConfig({ test: { include: ['server/**/*.test.ts', 'src/**/*.test.ts'] } })`。

`.env.example` 列出：`PORT=8787`、`DB_PATH=./data/shiyin.sqlite`、`SESSION_SECRET=`（至少 32 字符）、`NAVIDROME_URL=https://music.example.com`、`ADMIN_USERNAME=admin`、`ADMIN_PASSWORD_HASH=`、`APP_ORIGINS=http://localhost:5173,http://localhost:4173,http://localhost:8787`、`TRUST_PROXY=0`、`COOKIE_SECURE=0`、`LOGIN_FAILURE_DELAY_MS=300`。

- [ ] **Step 2: 写失败测试**

`server/config.test.ts`：
```ts
import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

const base = { SESSION_SECRET: 'x'.repeat(32), NAVIDROME_URL: 'https://music.example.com' } as NodeJS.ProcessEnv

describe('loadConfig', () => {
  it('使用默认值', () => {
    const c = loadConfig(base)
    expect(c.port).toBe(8787)
    expect(c.dbPath).toBe('./data/shiyin.sqlite')
    expect(c.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:4173', 'http://localhost:8787'])
    expect(c.cookieSecure).toBe(false)
    expect(c.trustProxy).toBe(false)
    expect(c.sessionTtlSeconds).toBe(43200)
    expect(c.rememberSessionTtlSeconds).toBe(2592000)
  })

  it('拒绝过短密钥和非法 Navidrome URL', () => {
    expect(() => loadConfig({ ...base, SESSION_SECRET: 'short' } as NodeJS.ProcessEnv)).toThrow()
    expect(() => loadConfig({ ...base, NAVIDROME_URL: 'ftp://x' } as NodeJS.ProcessEnv)).toThrow()
  })
})
```

`server/db.test.ts` 断言 `migrate(openDatabase(':memory:'))` 后存在 `users` 与 `sessions` 表，且 `openDatabase` 能为临时文件创建父目录。

`server/app.test.ts`：
```ts
import { describe, expect, it } from 'vitest'
import { createApp } from './app'
import { loadConfig } from './config'
import { openDatabase } from './db'

const config = loadConfig({ SESSION_SECRET: 'x'.repeat(32), NAVIDROME_URL: 'https://music.example.com' } as NodeJS.ProcessEnv)

it('health 返回 ok，未知 /api 路径返回 JSON 404', async () => {
  const app = await createApp({ config, db: openDatabase(':memory:') })
  const health = await app.request('/api/health')
  expect(health.status).toBe(200)
  expect(await health.json()).toEqual({ ok: true })

  const missing = await app.request('/api/nope')
  expect(missing.status).toBe(404)
  expect(await missing.json()).toMatchObject({ error: { code: 'not_found' } })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run server/config.test.ts server/db.test.ts server/app.test.ts`
Expected: FAIL（模块 / 函数不存在）。

- [ ] **Step 4: 实现最小代码**

`server/config.ts` 定义并导出：
```ts
export interface AppConfig {
  port: number
  dbPath: string
  sessionSecret: string
  navidromeUrl: string
  adminUsername?: string
  adminPasswordHash?: string
  adminPassword?: string
  allowedOrigins: string[]
  trustProxy: boolean
  cookieSecure: boolean
  loginFailureDelayMs: number
  sessionTtlSeconds: number
  rememberSessionTtlSeconds: number
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig
```
规则：`SESSION_SECRET` 必填且长度 ≥ 32；`NAVIDROME_URL` 必填且为 `http:` / `https:`；`APP_ORIGINS` 逗号分隔并去空；布尔值接受 `1/true/yes`；`COOKIE_SECURE` 默认 `NODE_ENV === 'production'`；数值项非法时抛错。

`server/db.ts`：
```ts
import { DatabaseSync } from 'node:sqlite'

export function openDatabase(path: string): DatabaseSync // ':memory:' 不建目录，否则 mkdirSync(dirname, { recursive: true })
export function migrate(db: DatabaseSync): void
```
`migrate` 开启 `PRAGMA foreign_keys = ON` 并建表：
```sql
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  active INTEGER NOT NULL DEFAULT 1,
  avatar TEXT NOT NULL DEFAULT 'night',
  navidrome_username TEXT,
  navidrome_api_key_enc TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
```

`server/app.ts` 创建 `Hono`，注册 `GET /api/health`，为 `/api/*` 未命中路径返回 JSON 404，`onError` 返回 JSON 500。`server/index.ts` 若存在 `.env` 则调用 `process.loadEnvFile('.env')`，加载配置、打开数据库、`createApp`，用 `serve({ fetch: app.fetch, port: config.port })` 监听。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run server/config.test.ts server/db.test.ts server/app.test.ts`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add package.json package-lock.json vitest.config.ts tsconfig.server.json .env.example server/
git commit -m "feat(server): 搭建 BFF 脚手架、配置与 SQLite"
```

---

### Task 2: 密码哈希、用户仓库与初始管理员

**Files:**
- Create: `server/auth/password.ts`
- Create: `server/users/repo.ts`
- Create: `server/users/bootstrap.ts`
- Create: `server/types.ts`
- Create: `scripts/hash-password.ts`
- Modify: `server/app.ts`
- Test: `server/auth/password.test.ts`, `server/users/repo.test.ts`, `server/users/bootstrap.test.ts`

**Interfaces:**
- Consumes: `AppConfig`、`openDatabase`、`migrate`、`createApp`
- Produces:
  - `hashPassword(password: string): Promise<string>`
  - `verifyPassword(hash: string, password: string): Promise<boolean>`
  - `validatePassword(password: string): string | null`
  - `UserRecord`、`PublicUser`、`toPublicUser(user: UserRecord): PublicUser`、`UserRepo`（`findById` / `findByUsername` / `list` / `count` / `create` / `updateProfile` / `updateAdmin` / `setNavidromeBinding` / `clearNavidromeBinding`）
  - `AVATAR_IDS: readonly string[]`
  - `ensureInitialAdmin(db: DatabaseSync, config: AppConfig): Promise<void>`
  - `AppEnv { Variables: { user: UserRecord; sessionToken: string } }`
  - `createApp` 在返回前执行 `migrate` 与 `ensureInitialAdmin`

- [ ] **Step 1: 写失败测试**

`server/auth/password.test.ts`：
```ts
import { describe, expect, it } from 'vitest'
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
```

`server/users/repo.test.ts` 断言：创建用户后 `findByUsername` 不区分大小写；重复用户名抛错；`list()` 按 id 排序；`updateProfile` 只改显示名 / 头像；`updateAdmin` 可改密码 / 启用状态；`setNavidromeBinding` / `clearNavidromeBinding` 生效；`toPublicUser` 不包含 `passwordHash`、`navidromeApiKeyEnc`，返回 `hasNavidromeBinding`。

`server/users/bootstrap.test.ts`：
```ts
it('空库时创建管理员，已有用户时不重复创建', async () => {
  const db = openDatabase(':memory:'); migrate(db)
  await ensureInitialAdmin(db, { ...config, adminUsername: 'admin', adminPassword: 'admin-pass-1' })
  await ensureInitialAdmin(db, { ...config, adminUsername: 'admin', adminPassword: 'admin-pass-1' })
  const users = new UserRepo(db).list()
  expect(users).toHaveLength(1)
  expect(users[0]).toMatchObject({ username: 'admin', role: 'admin', active: true })
  expect(users[0].passwordHash).not.toBe('admin-pass-1')
})

it('空库且缺少管理员配置时抛错', async () => {
  const db = openDatabase(':memory:'); migrate(db)
  await expect(ensureInitialAdmin(db, { ...config, adminUsername: undefined, adminPassword: undefined, adminPasswordHash: undefined })).rejects.toThrow()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/auth/password.test.ts server/users/repo.test.ts server/users/bootstrap.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现密码与用户仓库**

`server/auth/password.ts` 使用 `@node-rs/argon2` 的 `hash` / `verify` / `Algorithm`，参数 `{ algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }`。`validatePassword` 返回中文错误或 `null`。

`server/users/repo.ts`：
```ts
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

export class UserRepo {
  constructor(db: DatabaseSync)
  findById(id: number): UserRecord | undefined
  findByUsername(username: string): UserRecord | undefined
  list(): UserRecord[]
  count(): number
  create(input: { username: string; displayName: string; passwordHash: string; role: UserRole; avatar?: string }): UserRecord
  updateProfile(id: number, patch: { displayName?: string; avatar?: string }): UserRecord | undefined
  updateAdmin(id: number, patch: { displayName?: string; passwordHash?: string; active?: boolean }): UserRecord | undefined
  setNavidromeBinding(id: number, binding: { username: string; apiKeyEnc: string }): UserRecord | undefined
  clearNavidromeBinding(id: number): UserRecord | undefined
}
```
时间戳统一用 `Date.now()` 毫秒。`username` 入库前 `trim()`；空用户名 / 空显示名抛错；重复用户名让 SQLite 约束错误冒泡（路由层转 409）。

`server/users/bootstrap.ts`：`ensureInitialAdmin` 在 `UserRepo.count() === 0` 时要求 `adminUsername` 和 `adminPasswordHash ?? adminPassword`；优先用 hash；用 `hashPassword` 处理明文密码；创建 `role: 'admin'`、`displayName: username`、`avatar: 'night'` 的管理员。

`server/types.ts`：
```ts
import type { UserRecord } from './users/repo'
export interface AppEnv {
  Variables: {
    user: UserRecord
    sessionToken: string
  }
}
```

`server/app.ts` 改为 `async function createApp(deps: AppDeps): Promise<Hono<AppEnv>>`，内部先 `migrate(deps.db)` 再 `await ensureInitialAdmin(deps.db, deps.config)`。

`scripts/hash-password.ts` 读取 `process.argv[2]`，校验后输出 `await hashPassword(password)`；无参数或非法密码时打印用法并以 1 退出。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/auth/password.test.ts server/users/repo.test.ts server/users/bootstrap.test.ts server/app.test.ts`
Expected: PASS（`server/app.test.ts` 的配置需补 `adminUsername` 与 `adminPassword`）。

- [ ] **Step 5: 提交**

```bash
git add server/auth/password.ts server/users server/types.ts server/app.ts scripts/hash-password.ts
git commit -m "feat(server): 添加密码哈希、用户仓库与初始管理员"
```

---

### Task 3: 密钥加密与会话存储

**Files:**
- Create: `server/security/crypto.ts`
- Create: `server/auth/sessions.ts`
- Test: `server/security/crypto.test.ts`, `server/auth/sessions.test.ts`

**Interfaces:**
- Consumes: `openDatabase`、`migrate`
- Produces:
  - `randomToken(): string`（32 字节 base64url）
  - `hmacToken(secret: string, token: string): string`
  - `encryptSecret(plain: string, secret: string): string`（`v1.<iv>.<tag>.<ciphertext>`，AES-256-GCM）
  - `decryptSecret(payload: string, secret: string): string`
  - `SessionRepo`（`constructor(db: DatabaseSync, opts: { secret: string; now?: () => number })`，`create(userId, ttlSeconds)`、`find(token)`、`delete(token)`、`deleteForUser(userId)`）

- [ ] **Step 1: 写失败测试**

`server/security/crypto.test.ts`：
```ts
it('加密结果可解密、每次 IV 不同、密文不含明文', () => {
  const a = encryptSecret('nds_secret_key', 's'.repeat(32))
  const b = encryptSecret('nds_secret_key', 's'.repeat(32))
  expect(a).not.toBe(b)
  expect(a).not.toContain('nds_secret_key')
  expect(decryptSecret(a, 's'.repeat(32))).toBe('nds_secret_key')
  expect(() => decryptSecret(a, 't'.repeat(32))).toThrow()
})
```

`server/auth/sessions.test.ts`：
```ts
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
})
```
另测 `delete`、`deleteForUser`。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/security/crypto.test.ts server/auth/sessions.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`crypto.ts` 使用 `node:crypto`：`createHmac('sha256', secret)`；AES key 用 `hkdfSync('sha256', Buffer.from(secret), Buffer.alloc(0), Buffer.from('shiyin:navidrome-api-key:v1'), 32)`；随机 IV 12 字节，认证标签 16 字节，输出各段 base64url。解密失败抛错。

`sessions.ts` 中 `create` 生成 token、保存 `hmacToken(secret, token)`、`expires_at = now() + ttlSeconds * 1000`；`find` 删除过期记录后返回 `{ userId, expiresAt }` 或 `null`；`delete` 按 token 哈希删除；`deleteForUser` 删除该用户全部会话。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/security/crypto.test.ts server/auth/sessions.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/security server/auth/sessions.ts
git commit -m "feat(server): 添加 API key 加密与会话存储"
```

---

### Task 4: 登录、登出、会话查询与账号资料接口

**Files:**
- Create: `server/auth/cookies.ts`
- Create: `server/auth/middleware.ts`
- Create: `server/routes/auth.ts`
- Create: `server/routes/me.ts`
- Modify: `server/app.ts`
- Test: `server/routes/auth.test.ts`, `server/routes/me.test.ts`
- Test helper: `server/test/helpers.ts`

**Interfaces:**
- Consumes: `UserRepo`、`SessionRepo`、`AppConfig`、`AppEnv`
- Produces:
  - Cookie 名 `shiyin_session`
  - `setSessionCookie(c, token, opts: { secure: boolean; maxAgeSeconds?: number })`、`clearSessionCookie(c, opts: { secure: boolean })`、`readSessionToken(c)`
  - `requireAuth(deps: { userRepo: UserRepo; sessionRepo: SessionRepo }): MiddlewareHandler<AppEnv>`
  - `requireAdmin(): MiddlewareHandler<AppEnv>`（在 `requireAuth` 之后使用）
  - `POST /api/auth/login` body `{ username, password, remember? }` → `{ user: PublicUser }`
  - `POST /api/auth/logout` → 204
  - `GET /api/auth/session` → `{ user: PublicUser }` 或 401
  - `GET /api/me` → `{ user: PublicUser }`
  - `PUT /api/me` body `{ displayName?, avatar? }` → `{ user: PublicUser }`

- [ ] **Step 1: 写失败测试**

`server/test/helpers.ts` 提供：
```ts
export async function makeTestApp(
  overrides: Partial<AppConfig> = {},
  deps: { fetchImpl?: typeof fetch } = {},
) {
  const config = { ...loadConfig({ SESSION_SECRET: 'x'.repeat(32), NAVIDROME_URL: 'https://music.example.com', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-pass-1' } as NodeJS.ProcessEnv), cookieSecure: false, loginFailureDelayMs: 0, ...overrides }
  const db = openDatabase(':memory:')
  const app = await createApp({ config, db, ...deps })
  return { app, config, db }
}
export async function login(app: Hono, username = 'admin', password = 'admin-pass-1') { /* 返回 { cookie, res, user } */ }
```

`server/routes/auth.test.ts` 覆盖：
```ts
it('登录成功设置 httpOnly Lax Cookie，记住我写 Max-Age', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1', remember: true }),
  })
  expect(res.status).toBe(200)
  const cookie = res.headers.get('set-cookie') ?? ''
  expect(cookie).toContain('shiyin_session=')
  expect(cookie).toContain('HttpOnly')
  expect(cookie).toContain('SameSite=Lax')
  expect(cookie).toContain('Path=/')
  expect(cookie).toContain('Max-Age=2592000')
  expect(JSON.stringify(await res.json())).not.toContain('password')
})

it('错误密码与不存在用户返回同一 401 文案', async () => { /* 两条请求 body 的 error.message 相同，均为 invalid_credentials */ })
it('未登录访问 /api/auth/session 返回 401', async () => { /* ... */ })
it('登出后原 Cookie 再访问 session 返回 401', async () => { /* ... */ })
it('停用用户不能登录', async () => { /* 管理员创建 / 直接改库 active=0 后登录 401 */ })
```

`server/routes/auth.test.ts` 另测缺少字段或非法 JSON 返回 400 `invalid_request`。

`server/routes/me.test.ts`：
```ts
it('登录用户可查看并更新显示名和头像', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/me', {
    method: 'PUT', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ displayName: '小满', avatar: 'rose' }),
  })
  expect(res.status).toBe(200)
  expect((await res.json()).user).toMatchObject({ displayName: '小满', avatar: 'rose' })
})
it('非法头像返回 400', async () => { /* avatar: 'unknown' → 400 invalid_request */ })
it('未登录访问 /api/me 返回 401', async () => { /* ... */ })
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/auth.test.ts server/routes/me.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 Cookie、中间件与路由**

`cookies.ts` 用 `hono/cookie` 的 `setCookie` / `deleteCookie` / `getCookie`；`maxAgeSeconds` 存在时设置 `maxAge`；统一 `path: '/'`、`httpOnly: true`、`sameSite: 'Lax'`、`secure`。

`middleware.ts`：
```ts
export function requireAuth(deps: { userRepo: UserRepo; sessionRepo: SessionRepo }): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = readSessionToken(c)
    const session = token ? deps.sessionRepo.find(token) : null
    const user = session ? deps.userRepo.findById(session.userId) : undefined
    if (!token || !session || !user || !user.active) {
      return c.json({ error: { code: 'unauthenticated', message: '请先登录' } }, 401)
    }
    c.set('user', user); c.set('sessionToken', token)
    await next()
  }
}
export function requireAdmin(): MiddlewareHandler<AppEnv> { /* role !== 'admin' → 403 forbidden */ }
```

`routes/auth.ts` 登录流程：解析并校验 body（username / password 非空字符串，remember 可选布尔）；按 `username.trim()` 查用户；用户不存在、未启用或 `verifyPassword` 失败都返回 401 `{ error: { code: 'invalid_credentials', message: '用户名或密码错误' } }`；成功后 `sessionRepo.create(user.id, remember ? rememberTtl : sessionTtl)`，设置 Cookie（remember 时传 maxAge），返回 `{ user: toPublicUser(user) }`。登出读取 Cookie 删除会话并清 Cookie，始终 204。

`routes/me.ts`：`GET` 返回当前用户；`PUT` 校验 `displayName`（trim 后 1–40 字符）与 `avatar`（必须在 `AVATAR_IDS`），只更新提供的字段，至少提供一项，返回更新后的用户。

`server/app.ts` 中实例化 `userRepo`、`sessionRepo`，注册 `/api/auth/*` 公共路由和带 `requireAuth` 的 `/api/me`；`AppDeps` 支持注入 `now` 和 `sleep` 并传给会话仓库。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/auth.test.ts server/routes/me.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/auth/cookies.ts server/auth/middleware.ts server/routes server/test server/app.ts
git commit -m "feat(server): 实现登录、登出、会话与账号资料接口"
```

---

### Task 5: 登录限流、失败延迟与 Origin 校验

**Files:**
- Create: `server/auth/rateLimit.ts`
- Create: `server/auth/clientIp.ts`
- Create: `server/auth/origin.ts`
- Modify: `server/routes/auth.ts`
- Modify: `server/app.ts`
- Test: `server/auth/rateLimit.test.ts`, `server/security.test.ts`

**Interfaces:**
- Consumes: `AppConfig`、`createApp`、`POST /api/auth/login`
- Produces:
  - `LoginRateLimiter`（`constructor(opts: { maxFailures: number; windowMs: number; now?: () => number })`，`check(key)`、`recordFailure(key)`、`reset(key)`）
  - `clientIp(c, trustProxy: boolean): string`
  - `originGuard(config: AppConfig): MiddlewareHandler`
  - 登录路由在失败时调用 `sleep(config.loginFailureDelayMs)`，成功时 `reset` 计数

- [ ] **Step 1: 写失败测试**

`server/auth/rateLimit.test.ts`：
```ts
it('5 次失败后第 6 次被拦截，窗口过后恢复', () => {
  let now = 0
  const rl = new LoginRateLimiter({ maxFailures: 5, windowMs: 15 * 60_000, now: () => now })
  for (let i = 0; i < 5; i++) rl.recordFailure('ip:admin')
  expect(rl.check('ip:admin')).toMatchObject({ blocked: true })
  now = 15 * 60_000
  expect(rl.check('ip:admin').blocked).toBe(false)
})
```

`server/security.test.ts` 集成测试：
```ts
it('连续 5 次错误后返回 429 和 Retry-After', async () => {
  const { app } = await makeTestApp({ trustProxy: true })
  for (let i = 0; i < 5; i++) {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })
    expect(res.status).toBe(401)
  }
  const blocked = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(blocked.status).toBe(429)
  expect(blocked.headers.get('retry-after')).toBeTruthy()
})

it('trustProxy=false 时忽略伪造的 X-Forwarded-For', async () => {
  const { app } = await makeTestApp({ trustProxy: false })
  // 两个不同 XFF 的失败应落到同一桶：第 6 次（换一个 XFF）仍是 429
})

it('拒绝不在允许列表中的 Origin', async () => {
  const { app } = await makeTestApp()
  const res = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ username: 'admin', password: 'admin-pass-1' }),
  })
  expect(res.status).toBe(403)
  expect(await res.json()).toMatchObject({ error: { code: 'origin_not_allowed' } })
})
```
另测允许的 Origin 可正常登录、GET 不受 Origin 影响、缺少 Origin 的非浏览器请求可正常登录。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/auth/rateLimit.test.ts server/security.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`rateLimit.ts` 用 `Map<string, { count: number; resetAt: number }>`，键含窗口过期清理；`check` 返回 `{ blocked: boolean; retryAfterSeconds?: number }`；超过窗口重置。

`clientIp.ts`：`trustProxy` 为真时取 `x-forwarded-for` 第一段并 `trim()`；否则用 `getConnInfo(c)` 的 `remote.address`，在测试 / 无 socket 环境捕获异常后返回 `'unknown'`。

`origin.ts`：对 `POST` / `PUT` / `PATCH` / `DELETE`，若请求带 `Origin` 且不在 `config.allowedOrigins`，返回 403 `{ error: { code: 'origin_not_allowed', message: '请求来源不被允许' } }`；否则放行。在 `app.ts` 中对 `/api/*` 全局挂载，位于路由之前。

登录路由在验证前计算 `key = `${clientIp(c, config.trustProxy)}:${username.trim().toLowerCase()}``；`check(key).blocked` 时返回 429、`Retry-After` 秒数、错误码 `rate_limited`；失败分支 `recordFailure` 后 `await sleep(config.loginFailureDelayMs)`；成功分支 `reset`。限流器在 `createApp` 中每个 app 实例一个。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/auth/rateLimit.test.ts server/security.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/auth/rateLimit.ts server/auth/clientIp.ts server/auth/origin.ts server/routes/auth.ts server/app.ts
git commit -m "feat(server): 添加登录限流与 Origin 校验"
```

---

### Task 6: 管理员用户管理接口

**Files:**
- Create: `server/routes/adminUsers.ts`
- Modify: `server/app.ts`
- Test: `server/routes/adminUsers.test.ts`

**Interfaces:**
- Consumes: `requireAuth`、`requireAdmin`、`UserRepo`、`SessionRepo`、`hashPassword`、`validatePassword`、`toPublicUser`
- Produces:
  - `GET /api/admin/users` → `{ users: PublicUser[] }`
  - `POST /api/admin/users` body `{ username, displayName?, password }` → 201 `{ user: PublicUser }`（固定创建 `member`）
  - `PATCH /api/admin/users/:id` body `{ displayName?, active?, password? }` → `{ user: PublicUser }`
  - 所有 `/api/admin/*` 需 `admin` 角色

- [ ] **Step 1: 写失败测试**

`server/routes/adminUsers.test.ts` 覆盖：
```ts
it('普通成员访问管理接口返回 403', async () => { /* 管理员创建成员并登录，GET /api/admin/users → 403 forbidden */ })
it('管理员创建成员，响应与列表不含密码哈希', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/admin/users', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ username: 'xiaoman', displayName: '小满', password: 'member-pass-1' }),
  })
  expect(res.status).toBe(201)
  const body = await res.json()
  expect(body.user).toMatchObject({ username: 'xiaoman', role: 'member', active: true })
  expect(JSON.stringify(body)).not.toContain('member-pass-1')
  expect(JSON.stringify(body)).not.toContain('passwordHash')
})
it('重复用户名返回 409', async () => { /* 第二次创建同用户名 → 409 username_taken */ })
it('停用成员会吊销其现有会话', async () => { /* 成员登录拿 cookie；管理员 PATCH active:false；成员 GET /api/me → 401 */ })
it('重置密码会吊销该用户会话', async () => { /* 同上 */ })
it('管理员不能停用自己', async () => { /* PATCH 自己 active:false → 400 cannot_disable_self */ })
it('管理员也能使用普通用户接口', async () => { /* 管理员 GET/PUT /api/me 正常 */ })
```
另测不存在的用户 404、密码太短 400、未登录 401。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/routes/adminUsers.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

创建成员：`username.trim()` 非空、`displayName` 默认等于用户名、`validatePassword` 通过、`hashPassword` 后 `userRepo.create({ ..., role: 'member' })`；捕获唯一约束错误返回 409。

`PATCH`：目标不存在 404；`active === false` 且 `id === c.get('user').id` 返回 400 `cannot_disable_self`；校验 `displayName` 1–40；如提供 `password` 则校验并哈希；调用 `updateAdmin`；若 `active === false` 或改密则 `sessionRepo.deleteForUser(id)`。响应只返回 `toPublicUser`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/routes/adminUsers.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/routes/adminUsers.ts server/app.ts
git commit -m "feat(server): 添加管理员用户管理接口"
```

---

### Task 7: Navidrome 凭据绑定与 ping 校验

**Files:**
- Create: `server/navidrome/client.ts`
- Modify: `server/routes/adminUsers.ts`
- Test: `server/navidrome/client.test.ts`, `server/routes/navidromeBinding.test.ts`

**Interfaces:**
- Consumes: `encryptSecret`、`decryptSecret`、`fetchImpl` 注入、`AppConfig.navidromeUrl`
- Produces:
  - `NavidromeBindingError { kind: 'invalid' | 'unreachable'; code?: number; message: string }`
  - `pingNavidrome(opts: { baseUrl: string; username: string; apiKey: string; fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<void>`
  - `PUT /api/admin/users/:id/navidrome` body `{ username, apiKey }` → `{ user: PublicUser }`
  - `DELETE /api/admin/users/:id/navidrome` → `{ user: PublicUser }`

- [ ] **Step 1: 写失败测试**

`server/navidrome/client.test.ts`：
```ts
it('用 u / apiKey / v / c / f 参数请求 rest/ping 并接受 ok', async () => {
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/ping')
    expect(url.searchParams.get('u')).toBe('xiaoman')
    expect(url.searchParams.get('apiKey')).toBe('nds_test')
    expect(url.searchParams.get('v')).toBe('1.16.1')
    expect(url.searchParams.get('c')).toBe('shiyin')
    expect(url.searchParams.get('f')).toBe('json')
    return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 })
  })
  await expect(pingNavidrome({ baseUrl: 'https://music.example.com', username: 'xiaoman', apiKey: 'nds_test', fetchImpl })).resolves.toBeUndefined()
})
it('Subsonic failed 抛出 invalid 错误', async () => { /* status: failed, error.code: 40 → kind 'invalid', code 40 */ })
it('网络异常 / 超时抛出 unreachable 错误', async () => { /* fetchImpl rejects → kind 'unreachable' */ })
```

`server/routes/navidromeBinding.test.ts`：
```ts
it('绑定成功：调用 ping、加密入库、响应不泄露 key', async () => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ 'subsonic-response': { status: 'ok' } }), { status: 200 }))
  const { app, db } = await makeTestApp({}, { fetchImpl })
  const { cookie } = await login(app)
  const created = await (await app.request('/api/admin/users', { /* 创建 xiaoman */ })).json()
  const res = await app.request(`/api/admin/users/${created.user.id}/navidrome`, {
    method: 'PUT', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ username: 'xiaoman', apiKey: 'nds_super_secret' }),
  })
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(body.user.hasNavidromeBinding).toBe(true)
  expect(JSON.stringify(body)).not.toContain('nds_super_secret')
  const row = db.prepare('SELECT navidrome_api_key_enc FROM users WHERE id = ?').get(created.user.id) as { navidrome_api_key_enc: string }
  expect(row.navidrome_api_key_enc).toBeTruthy()
  expect(row.navidrome_api_key_enc).not.toContain('nds_super_secret')
})
it('ping 失败返回 422 且不落库', async () => { /* fetchImpl returns failed 40 → 422 navidrome_invalid；DB 字段仍为 null */ })
it('网络不可达返回 502', async () => { /* fetchImpl rejects → 502 navidrome_unreachable */ })
it('apiKey 不以 nds_ 开头返回 400 且不调用 fetch', async () => { /* ... */ })
it('DELETE 清除绑定', async () => { /* ... */ })
```
`makeTestApp` 的第二个参数 `{ fetchImpl?: typeof fetch }` 直接传给 `createApp`（Task 4 的 helper 定义已包含）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/navidrome/client.test.ts server/routes/navidromeBinding.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`client.ts`：拼 URL 时保证 baseUrl 尾部有 `/`，使用 `new URL('rest/ping', base)`；`AbortSignal.timeout(timeoutMs ?? 5000)`；解析 `subsonic-response`，非 `ok` 抛 `invalid`（保留 `error.code`）；HTTP 非 2xx、超时、网络错误、JSON 解析失败抛 `unreachable`。

`adminUsers.ts` 新增绑定路由（在 `requireAuth` + `requireAdmin` 之后）：
1. 目标用户不存在 → 404 `user_not_found`。
2. `username.trim()` 非空；`apiKey = apiKey.trim()` 必须以 `nds_` 开头，否则 400 `invalid_request`。
3. 调 `pingNavidrome({ baseUrl: config.navidromeUrl, username, apiKey, fetchImpl })`；`invalid` → 422 `navidrome_invalid`，`unreachable` → 502 `navidrome_unreachable`。
4. 成功后 `encryptSecret(apiKey, config.sessionSecret)` 存入 `navidrome_api_key_enc`，同时存 `navidrome_username`，返回 `toPublicUser`。
5. `DELETE` 清除两列并返回 `toPublicUser`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/navidrome/client.test.ts server/routes/navidromeBinding.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add server/navidrome server/routes/adminUsers.ts server/test
git commit -m "feat(server): 支持绑定并校验 Navidrome 凭据"
```

---

### Task 8: 前端 API 客户端与登录态仓库

**Files:**
- Create: `src/api/client.ts`
- Create: `src/api/types.ts`
- Create: `src/api/auth.ts`
- Create: `src/stores/auth.ts`
- Test: `src/api/client.test.ts`, `src/stores/auth.test.ts`

**Interfaces:**
- Consumes: 现有 `readJSON` / `writeJSON`、`/api/*` 接口
- Produces:
  - `ApiError { status: number; code: string; message: string }`
  - `apiFetch<T>(path: string, init?: RequestInit): Promise<T>`（同源凭据、JSON、401 回调）
  - `setUnauthorizedHandler(handler: (() => void) | null): void`
  - `ApiUser` 类型（与后端 `PublicUser` 同构）
  - `login` / `logout` / `fetchSession` / `updateMe` / `listUsers` / `createUser` / `updateUser` / `bindNavidrome` / `unbindNavidrome`
  - `authState`（`user`, `initialized`, `loading`, `offline`）、`isAdmin`、`ensureSession()`、`login()`、`logout()`、`updateProfile()`、`setUser()`、`clearAuth()`

- [ ] **Step 1: 写失败测试**

`src/api/client.test.ts`（`// @vitest-environment happy-dom`）：
```ts
it('apiFetch 带同源凭据、解析 JSON、错误抛 ApiError', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ user: { id: 1 } }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'invalid_credentials', message: '用户名或密码错误' } }), { status: 401 }))
  vi.stubGlobal('fetch', fetchMock)
  await expect(apiFetch('/api/auth/session')).resolves.toEqual({ user: { id: 1 } })
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' })
  await expect(apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({}) })).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' })
})
it('401 会触发 unauthorized handler', async () => { /* setUnauthorizedHandler(spy)，请求 401，断言 spy 被调用 */ })
```

`src/stores/auth.test.ts`（`// @vitest-environment happy-dom`）：
```ts
it('网络错误时用缓存用户保持离线可用，401 时清空', async () => {
  localStorage.setItem('shiyin-last-user', JSON.stringify({ id: 1, username: 'admin', displayName: '小满', role: 'admin', active: true, avatar: 'night', hasNavidromeBinding: false, navidromeUsername: null, createdAt: 1 }))
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await ensureSession()
  expect(authState.user?.displayName).toBe('小满')
  expect(authState.offline).toBe(true)

  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'unauthenticated', message: '请先登录' } }), { status: 401 })))
  await ensureSession({ force: true })
  expect(authState.user).toBeNull()
  expect(localStorage.getItem('shiyin-last-user')).toBeNull()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/api/client.test.ts src/stores/auth.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`client.ts`：
```ts
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}
export function apiUrl(path: string, base = document.baseURI): string {
  return new URL(path.replace(/^\/+/, ''), new URL('./', base)).toString()
}
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T>
```
- `fetch` 选项：`credentials: 'same-origin'`，有 body 时补 `Content-Type: application/json`，保留调用方 headers。
- 204 返回 `undefined as T`；非 2xx 尝试解析 `{ error }`，失败则 `ApiError(status, 'http_error', '请求失败')`；401 时先调用 handler 再抛错。
- `setUnauthorizedHandler` 保存模块级回调。

`api/auth.ts` 每个函数调用 `apiFetch` 并解包 `{ user }` / `{ users }`；类型：
```ts
export type UserRole = 'admin' | 'member'
export interface ApiUser {
  id: number; username: string; displayName: string; role: UserRole; active: boolean
  avatar: string; hasNavidromeBinding: boolean; navidromeUsername: string | null; createdAt: number
}
```

`stores/auth.ts`：
```ts
export const authState = reactive({ user: null as ApiUser | null, initialized: false, loading: false, offline: false })
export const isAdmin = computed(() => authState.user?.role === 'admin')
export async function ensureSession(opts: { force?: boolean } = {}): Promise<void>
export async function login(username: string, password: string, remember: boolean): Promise<void>
export async function logout(): Promise<void>
export async function updateProfile(patch: { displayName?: string; avatar?: string }): Promise<void>
export function setUser(user: ApiUser): void
export function clearAuth(): void
```
- 缓存键 `shiyin-last-user`；`setUser` 写缓存；`clearAuth` 清缓存并重置 `user` / `offline`。
- `ensureSession` 只执行一次（`force` 除外）；请求 `fetchSession`：成功 `setUser`；`ApiError.status === 401` 时 `clearAuth()`；其他网络错误（非 `ApiError`）且缓存有用户时恢复缓存用户并设 `offline = true`；最后 `initialized = true`。
- `login` 调接口成功后 `setUser`；`logout` 调接口（即使失败也在 finally 中 `clearAuth()`）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/api/client.test.ts src/stores/auth.test.ts`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add src/api src/stores/auth.ts
git commit -m "feat(web): 添加 API 客户端与登录态仓库"
```

---

### Task 9: 路由守卫与登录页

**Files:**
- Create: `src/views/LoginView.vue`
- Create: `src/styles/auth.css`
- Modify: `src/router.ts`
- Modify: `src/main.ts`
- Test: 无单元测试；以类型检查与构建验证

**Interfaces:**
- Consumes: `ensureSession`、`authState`、`clearAuth`、`login`、`setUnauthorizedHandler`、现有设计令牌
- Produces:
  - 路由 `/login`（公开）
  - 所有其他路由要求登录；`/admin/users` 额外要求管理员（Task 11 加）
  - `RouteMeta { public?: boolean; requiresAdmin?: boolean; overlayDepth?: number }`

- [ ] **Step 1: 实现登录页**

`src/views/LoginView.vue`：
- 表单字段：用户名、密码（`type="password"`）、「记住我」复选框；提交按钮在 `loading` 时禁用并显示「登录中…」。
- 提交调用 `login(username, password, remember)`；成功后跳转到 `route.query.redirect`（仅接受以 `/` 开头且不以 `//` 开头的字符串），否则 `{ name: 'home' }`。
- 失败时展示 `ApiError.message`（如「用户名或密码错误」）；网络错误提示「无法连接服务器，请稍后重试」。
- 页面不提供注册入口；使用现有 `.screen` / `.content` 结构与 `auth.css` 中的 `.auth-screen`、`.auth-card`、`.auth-field`、`.auth-error` 类；适配现有深色 / 浅色令牌。

`src/styles/auth.css` 定义登录 / 资料 / 管理页共用样式（输入框、表单行、卡片、危险按钮、小标签），并覆盖移动端与 760px 外框；在 `main.ts` 引入。

- [ ] **Step 2: 更新路由与守卫**

`src/router.ts`：
- 增加 `/login` 路由，`meta: { public: true }`。
- 增加 `meta` 类型字段 `public`、`requiresAdmin`。
- 全局 `beforeEach` 改为 async：
  1. `await ensureSession()`。
  2. `to.meta.public`：若已登录且 `to.name === 'login'`，重定向 `{ name: 'home' }`；否则放行。
  3. 未登录：重定向 `{ name: 'login', query: { redirect: to.fullPath } }`。
  4. `to.meta.requiresAdmin && authState.user?.role !== 'admin'`：重定向 `{ name: 'home' }`。
  5. 保留现有冷启动 splash 逻辑（仅在已登录后生效）。
- 创建 router 后注册：
```ts
setUnauthorizedHandler(() => {
  clearAuth()
  if (router.currentRoute.value.name !== 'login') {
    void router.replace({ name: 'login', query: { redirect: router.currentRoute.value.fullPath } })
  }
})
```

`main.ts` 引入 `./styles/auth.css`；其余不变。

- [ ] **Step 3: 验证**

Run: `npm run typecheck`
Expected: PASS
Run: `npm run build`
Expected: PASS

- [ ] **Step 4: 提交**

```bash
git add src/views/LoginView.vue src/styles/auth.css src/router.ts src/main.ts
git commit -m "feat(web): 添加路由登录守卫与登录页"
```

---

### Task 10: 首页用户信息与个人资料页

**Files:**
- Create: `src/views/ProfileView.vue`
- Modify: `src/views/HomeView.vue`
- Modify: `src/router.ts`
- Modify: `src/styles/auth.css`
- Test: 以类型检查与构建验证

**Interfaces:**
- Consumes: `authState`、`isAdmin`、`updateProfile`、`logout`、`Cover`、`showToast`
- Produces:
  - 路由 `/profile`（需登录）
  - 首页问候语与头像来自 `authState.user`
  - 资料页可改显示名、选择 8 个预设头像、退出登录；管理员可看到 `/admin/users` 入口

- [ ] **Step 1: 更新首页**

`HomeView.vue`：
- `hello` 改为 `computed(() => \`${greetingFor(now)}，${authState.user?.displayName ?? ''}\`)`。
- 头像按钮 `@click="router.push({ name: 'profile' })"`；内部用 `<Cover :art="avatarArt" :size="42" :radius="21" />`，`avatarArt` 为 `authState.user?.avatar` 属于预设列表时使用，否则 `'night'`；`aria-label="个人资料"`。
- `auth.css` 增加 `.avatar.avatar-art { padding: 0; overflow: hidden; background: none; }` 并确保封面填满圆形。

- [ ] **Step 2: 创建个人资料页**

`src/views/ProfileView.vue`：
- 顶部返回按钮（`router.back()` 或回首页），标题「账号资料」。
- 展示只读用户名、角色（管理员 / 成员）、Navidrome 绑定状态（已绑定 / 未绑定）。
- 表单：显示名输入框（1–40 字）；头像选择网格（8 个 `Cover` 预设，选中态）；保存按钮调用 `updateProfile`，成功 `showToast('已保存')`，失败显示错误。
- 退出登录按钮：调用 `logout()` 后 `router.replace({ name: 'login' })`。
- `isAdmin` 时显示「管理家人账号」链接到 `{ name: 'admin-users' }`（Task 11 注册该路由；本任务先在 router 中占位注册或放到 Task 11？为避免悬空链接，本任务在 router 添加 `/profile`，Task 11 再加 `/admin/users`；链接用 `v-if="isAdmin && $route..."` 不可取。可在 Task 11 加链接，或在 router 本任务先定义 route 并引用一个待创建组件会失败。因此本任务只做资料与退出，管理入口在 Task 11 添加。）

`router.ts` 添加 `{ path: '/profile', name: 'profile', component: ProfileView }`（需登录）。

- [ ] **Step 3: 验证**

Run: `npm run typecheck`
Expected: PASS
Run: `npm run build`
Expected: PASS

- [ ] **Step 4: 提交**

```bash
git add src/views/HomeView.vue src/views/ProfileView.vue src/router.ts src/styles/auth.css
git commit -m "feat(web): 接入首页用户信息与个人资料页"
```

---

### Task 11: 管理员用户管理页

**Files:**
- Create: `src/views/AdminUsersView.vue`
- Modify: `src/router.ts`
- Modify: `src/views/ProfileView.vue`
- Modify: `src/styles/auth.css`
- Test: 以类型检查与构建验证

**Interfaces:**
- Consumes: `listUsers`、`createUser`、`updateUser`、`bindNavidrome`、`unbindNavidrome`、`authState`、`showToast`、`ApiError`
- Produces:
  - 路由 `/admin/users`（需登录 + 管理员）
  - 资料页管理员入口
  - 成员列表、创建成员、启用 / 停用、改显示名、重置密码、绑定 / 解绑 Navidrome

- [ ] **Step 1: 创建管理页**

`src/views/AdminUsersView.vue`：
- 顶部返回资料页，标题「家人账号」；显示当前管理员提示「管理员账号同时可以正常听歌」。
- 创建表单：用户名、显示名（可选）、初始密码（至少 8 位）；提交调用 `createUser`，成功后清空表单并刷新列表，失败 `showToast(error.message)`。
- 用户列表：每行显示用户名、显示名、角色、启用状态、Navidrome 绑定状态（`navidromeUsername` 或「未绑定」）。
- 每行操作：
  - 编辑显示名（行内输入 + 保存，调用 `updateUser(id, { displayName })`）。
  - 重置密码（行内密码输入 + 保存，调用 `updateUser(id, { password })`；成功后清空输入）。
  - 停用 / 启用（调用 `updateUser(id, { active: !user.active })`；当前登录管理员自己的停用按钮禁用）。
  - 绑定 Navidrome（行内输入 Navidrome 用户名与 API key（`type="password"`、`autocomplete="off"`），调用 `bindNavidrome`；成功后清空 API key 输入并刷新；失败展示 `ApiError.message`）。
  - 已绑定时提供「解除绑定」按钮调用 `unbindNavidrome`。
- 所有错误都转成可见提示，不把 API key 写入 `localStorage` 或 URL。

- [ ] **Step 2: 路由与入口**

`router.ts` 添加 `{ path: '/admin/users', name: 'admin-users', component: AdminUsersView, meta: { requiresAdmin: true } }`。

`ProfileView.vue` 在 `isAdmin` 时增加「管理家人账号」链接。

- [ ] **Step 3: 验证**

Run: `npm run typecheck`
Expected: PASS
Run: `npm run build`
Expected: PASS

- [ ] **Step 4: 提交**

```bash
git add src/views/AdminUsersView.vue src/views/ProfileView.vue src/router.ts src/styles/auth.css
git commit -m "feat(web): 添加管理员用户管理页"
```

---

### Task 12: 开发代理、环境说明与整体验证

**Files:**
- Modify: `vite.config.ts`
- Modify: `README.md`
- Test: 全量验证命令

**Interfaces:**
- Consumes: 前序全部任务
- Produces:
  - Vite `server.proxy` 与 `preview.proxy`：`/api` → `http://localhost:8787`
  - README「登录与账号」运行说明

- [ ] **Step 1: 配置代理**

`vite.config.ts` 增加：
```ts
server: {
  host: true,
  port: 5173,
  proxy: { '/api': 'http://localhost:8787' },
},
preview: {
  proxy: { '/api': 'http://localhost:8787' },
},
```

- [ ] **Step 2: 更新 README**

补充：
- `cp .env.example .env`，填写 `SESSION_SECRET`、`NAVIDROME_URL`、`ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`（用 `npm run hash-password -- '你的密码'` 生成）。
- `npm run dev` 同时启动前端（5173）与 BFF（8787）；首次启动会按环境变量创建管理员。
- 管理员登录后在首页头像进入资料页，再进入「管理家人账号」创建成员并绑定其 Navidrome 用户名与 API key。
- 公网部署需 HTTPS 反向代理，设置 `COOKIE_SECURE=1`、`TRUST_PROXY=1`（仅在代理正确覆盖 `X-Forwarded-For` 时），并配置 `APP_ORIGINS` 为实际站点来源。
- 说明本阶段曲库仍是占位数据，Navidrome 音乐数据接入在后续计划。

- [ ] **Step 3: 全量验证**

Run:
```bash
npm test
npm run typecheck
npm run build
```
Expected: 全部 PASS。

- [ ] **Step 4: 手动冒烟（可选但推荐）**

Run: `npm run dev`，浏览器打开 `http://localhost:5173`：
- 未登录访问 `/` 跳转 `/#/login`。
- 用环境变量管理员账号登录，进入首页看到显示名与头像。
- 进入资料页修改显示名 / 头像并保存，刷新后保持。
- 进入管理页创建成员，绑定一个模拟 / 测试 Navidrome 凭据，确认错误 key 被拒绝、成功后状态显示已绑定。
- 退出登录后再访问首页会回到登录页。

- [ ] **Step 5: 提交**

```bash
git add vite.config.ts README.md
git commit -m "docs: 补充登录认证运行与部署说明"
```

---

## 本计划不包含（后续计划）

- Navidrome 曲库、搜索、音频流代理、歌词、star、scrobble、歌单读写、相似歌曲、播放队列接入（`docs/navidrome-integration-analysis.md` 一期剩余部分）。
- 头像文件上传（本阶段仅预设头像）。
- 修改自己密码的独立入口（当前可由管理员在用户管理页重置）。
- 管理员查看 / 操作其他成员的喜欢、歌单、播放记录（设计明确禁止）。
