# 服务器 BFF 改写为 Go 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 Go 完整重写 `server/` BFF，保持所有 HTTP 接口、数据格式与现有 TS 实现兼容，并把现有测试全部移植为 Go 测试。

**Architecture:** `server/` 作为 Go module 根目录；`internal/` 按职责分包（config、db、security、auth、users、navidrome、httpx、routes、app、testutil），`cmd/` 下两个入口（server、hash-password）。路由用 Go 1.22+ `net/http` 模式匹配，中间件用 `http.Handler` 包装，处理函数通过 `httpx.Adapter` 统一错误映射。

**Tech Stack:** Go 1.23、`net/http`、`modernc.org/sqlite`、`golang.org/x/crypto`（argon2、hkdf）、`golang.org/x/text`（中文排序）。

**Spec:** `docs/superpowers/specs/2026-12-31-server-go-design.md`

## Global Constraints

- Go 1.23（`go.mod` 写 `go 1.23.0`），`CGO_ENABLED=0` 可编译。
- module 路径 `github.com/hbprotoss/music-player/server`，模块根目录为 `server/`。
- 只使用依赖：`modernc.org/sqlite`、`golang.org/x/crypto`、`golang.org/x/text`。不得引入其他第三方库。
- 所有时间戳为毫秒（`time.Now().UnixMilli()`）；可注入的 `now func() int64`。
- 错误体格式固定为 `{"error":{"code":"...","message":"..."}}`，错误码与中文文案逐字复制现有 TS 实现。
- JSON 字段名与可选字段规则逐字复制现有 DTO：可选字段为空时省略；`starred`、`public`、`duration` 等必填字段始终输出；空集合输出 `[]`。
- 不得在任何响应或错误信息中泄露密码哈希、API key、会话 token 或上游错误详情。
- 删除 TS 代码前，现有 `server/**/*.test.ts` 保留在仓库中作为移植参照（Task 15 才删除）。

## Review Focus

1. **空集合与可选字段的 JSON 形状**：无数据时 `tracks`/`albums`/`lines` 等必须是 `[]` 而不是 `null`；`navidromeUsername` 未绑定时必须是 `null`；数值 `0`（如 `duration: 0`）不能被 `omitempty` 吞掉。每个 DTO / 列表接口的测试都断言原始 JSON 或解码后的非 nil 切片。
2. **上游 Subsonic 数据的 JS 语义**：`starred` 等布尔转换遵循 JS `Boolean()`（非空字符串、非零数字为真）；数字字段接受 JSON 数字或数字字符串，非法值回退；`created`/`changed` 同时接受字符串与数字。DTO 测试与歌曲/专辑路由测试覆盖。
3. **文本比较**：`/api/songs?sort=title` 用中文排序规则（`golang.org/x/text/collate`，`zh-Hans-CN`）且排序稳定；搜索为不区分大小写的子串匹配（含中文）。对应测试覆盖中文标题排序与大小写搜索。
4. **上游媒体响应处理**：封面/音频上游返回 200 JSON 错误信封时映射为 Navidrome 错误且不流式输出；错误路径必须关闭/取消上游响应体；音频透传 `Range` / `If-Range`、`206` / `416` 与相关响应头；上游 401 映射 502 `navidrome_auth_failed`；任何错误信息都不含 API key。`musicMedia` 测试覆盖。
5. **并发正确性**：并发错误登录最多放行 5 次其余 429，限流器与密码校验信号量线程安全；曲库缓存同用户并发共享一次拉取、失效后旧结果不写回缓存、失败后可重试；`discover` 并发请求无数据竞争（`go test -race ./...` 通过）。对应用户测试与 `-race` 验证。

---

### Task 1: Go module 与配置包

**Files:**
- Create: `server/go.mod`, `server/internal/config/config.go`, `server/internal/config/config_test.go`

**Interfaces:**
- Produces:
  - `type Config struct { Port int; Host, DBPath, SessionSecret, NavidromeURL, AdminUsername, AdminPasswordHash, AdminPassword string; AllowedOrigins []string; TrustProxy, CookieSecure bool; LoginFailureDelayMs, SessionTTLSeconds, RememberSessionTTLSeconds int }`
  - `func Load(env map[string]string) (Config, error)`

- [ ] **Step 1: 初始化 module**

```bash
cd server && go mod init github.com/hbprotoss/music-player/server && go mod edit -go=1.23.0
```

- [ ] **Step 2: 写失败测试** `server/internal/config/config_test.go`

移植 `server/config.test.ts`，用 `map[string]string` 传环境变量。断言：
- 仅提供 `SESSION_SECRET`（32 个 `x`）与 `NAVIDROME_URL=https://music.example.com` 时：`Port=8787`、`Host=127.0.0.1`、`DBPath=./data/shiyin.sqlite`、`TrustProxy=false`、`CookieSecure=false`、`LoginFailureDelayMs=300`、`SessionTTLSeconds=43200`、`RememberSessionTTLSeconds=2592000`、`AllowedOrigins` 为 `[http://localhost:5173 http://localhost:4173 http://localhost:8787]`。
- `SESSION_SECRET` 缺失或少于 32 字符报错；`NAVIDROME_URL` 缺失、非法或非 `http`/`https` 报错；`APP_ORIGINS` 为空报错。
- `HOST=0.0.0.0` 覆盖监听地址。
- `APP_ORIGINS=" https://a.example/ , ,https://b.example// "` 去空白、去末尾斜杠并过滤空项，得到 `[https://a.example https://b.example]`。
- 布尔值接受 `1/true/yes` 与 `0/false/no`（大小写不敏感），非法值报错；`NODE_ENV=production` 时 `CookieSecure` 默认 `true`，显式 `COOKIE_SECURE=0` 可覆盖。
- 整数项非整数或越界（`PORT=0`、`PORT=65536`、`LIMIT` 类）报错。

- [ ] **Step 3: 运行确认失败** `cd server && go test ./internal/config/` → 编译失败（包不存在）。

- [ ] **Step 4: 实现 `config.Load`**

逐条复制 `server/config.ts` 的解析与中文错误文案：`optional`（trim 后为空视为未设置）、`parseBoolean`、`parseInteger`（`^-?\d+$`、范围校验）、`parseAllowedOrigins`。`SESSION_SECRET` 不做 trim。`NAVIDROME_URL` 用 `net/url.Parse` 校验 scheme 为 `http`/`https`。`COOKIE_SECURE` 缺省为 `env["NODE_ENV"] == "production"`。

- [ ] **Step 5: 运行测试** `cd server && go test ./internal/config/` → PASS。

- [ ] **Step 6: 提交** `git add server/go.mod server/internal/config && git commit -m "refactor(server): add Go module and config package"`

---

### Task 2: 安全加密、密码哈希与数据库

**Files:**
- Create: `server/internal/security/crypto.go`, `crypto_test.go`
- Create: `server/internal/auth/password.go`, `password_test.go`
- Create: `server/internal/db/db.go`, `db_test.go`

**Interfaces:**
- Produces:
  - `security.RandomToken() string`；`security.HmacToken(secret, token string) string`；`security.EncryptSecret(plain, secret string) (string, error)`；`security.DecryptSecret(payload, secret string) (string, error)`
  - `auth.HashPassword(password string) (string, error)`；`auth.VerifyPassword(hash, password string) bool`；`auth.ValidatePassword(password string) string`（合法返回 `""`，否则返回中文错误文案）
  - `db.Open(path string) (*sql.DB, error)`；`db.Migrate(db *sql.DB) error`

- [ ] **Step 1: 添加依赖**

```bash
cd server && go get modernc.org/sqlite golang.org/x/crypto golang.org/x/text
```

- [ ] **Step 2: 写失败测试**

`crypto_test.go` 移植 `server/security/crypto.test.ts`：
- 加密后可解密；同一明文两次加密结果不同；密文不含明文；格式为 `v1.<iv>.<tag>.<ciphertext>` 四段 base64url（无填充）；支持中文与空字符串。
- 篡改任一段、版本非 `v1`、段数不对、IV/tag 长度不对时 `DecryptSecret` 返回错误。
- `RandomToken` 长度为 43 的 base64url 字符、100 次不重复；`HmacToken` 对同 secret/token 稳定、不同 secret 不同。
- **兼容性测试**：用已知固定输入校验与 Node 实现一致——`HmacToken("secret", "tok")` 与 Node `createHmac('sha256','secret').update('tok').digest('base64url')` 的结果相等（在测试里写死一个由现有实现算出的期望值）；`EncryptSecret` 生成的载荷能被用同一 secret 的 `DecryptSecret` 解开即可。

`password_test.go` 移植 `server/auth/password.test.ts`：哈希以 `$argon2id$` 开头、不含明文、`VerifyPassword` 正确密码为真错误为假、畸形哈希返回假；`ValidatePassword` 7 字符失败、8 与 128 通过、129 失败。

`db_test.go` 移植 `server/db.test.ts`：`Migrate` 后 `users` 与 `sessions` 表存在且可查询；`Open` 对临时文件路径自动创建父目录；`Open(":memory:")` 可用且不创建目录。

- [ ] **Step 3: 运行确认失败** `cd server && go test ./internal/security/ ./internal/auth/ ./internal/db/` → FAIL。

- [ ] **Step 4: 实现**

- `crypto.go`：`RandomToken` 用 `crypto/rand` 32 字节 `base64.RawURLEncoding`；`HmacToken` 用 `crypto/hmac`+`sha256` 输出 `base64.RawURLEncoding`；`EncryptSecret`/`DecryptSecret` 按 spec：`hkdf.New(sha256.New, []byte(secret), nil, []byte("shiyin:navidrome-api-key:v1"))` 派生 32 字节密钥，`cipher.NewGCM`（12 字节 nonce），`Seal` 后拆出末 16 字节 tag，按 `v1.iv.tag.ciphertext` 用 `base64.RawURLEncoding` 拼接；解密时校验版本/段数/长度并返回错误。
- `password.go`：`argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32)`，salt 16 字节随机；编码为 `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`（`base64.RawStdEncoding`）；`VerifyPassword` 解析 PHC 参数（`m,t,p`）重新计算并常量时间比较，任何解析/计算错误返回 false。
- `db.go`：driver 名 `sqlite`；`path != ":memory:"` 时 `os.MkdirAll(filepath.Dir(path), 0o755)`；`sql.Open` 后 `SetMaxOpenConns(1)`；`Migrate` 执行 `PRAGMA foreign_keys = ON` 与 `server/db.ts` 中的 `SCHEMA` 原文（`CREATE TABLE IF NOT EXISTS users ...`、`sessions`、`idx_sessions_user`）。

- [ ] **Step 5: 运行测试** `cd server && go test ./internal/security/ ./internal/auth/ ./internal/db/` → PASS。

- [ ] **Step 6: 提交** `git add server/go.mod server/go.sum server/internal/security server/internal/auth/password.go server/internal/auth/password_test.go server/internal/db && git commit -m "refactor(server): port crypto, password hashing and sqlite schema to Go"`

---

### Task 3: 用户仓库与初始管理员

**Files:**
- Create: `server/internal/users/repo.go`, `repo_test.go`, `bootstrap.go`, `bootstrap_test.go`

**Interfaces:**
- Produces:
  - `type Role string`（`RoleAdmin = "admin"`, `RoleMember = "member"`）
  - `var AvatarIDs = []string{"night","dusk","tide","lime","rose","mist","amber","neon"}`
  - `type UserRecord struct { ID int64; Username, DisplayName, PasswordHash string; Role Role; Active bool; Avatar string; NavidromeUsername, NavidromeAPIKeyEnc *string; CreatedAt, UpdatedAt int64 }`
  - `type PublicUser struct`（JSON 字段：`id, username, displayName, role, active, avatar, hasNavidromeBinding, navidromeUsername, createdAt`）
  - `func ToPublicUser(u UserRecord) PublicUser`
  - `type Repo struct{...}`；`NewRepo(db *sql.DB) *Repo`
  - `FindByID(id int64) (*UserRecord, error)`、`FindByUsername(username string) (*UserRecord, error)`（trim 后 `COLLATE NOCASE`）、`List() ([]UserRecord, error)`、`Count() (int, error)`
  - `Create(CreateInput) (*UserRecord, error)`、`UpdateProfile(id int64, ProfilePatch) (*UserRecord, error)`、`UpdateAdmin(id int64, AdminPatch) (*UserRecord, error)`、`SetNavidromeBinding(id int64, username, apiKeyEnc string) (*UserRecord, error)`、`ClearNavidromeBinding(id int64) (*UserRecord, error)`
  - 未找到时返回 `(nil, nil)`；空用户名/显示名返回错误。
  - `func EnsureInitialAdmin(db *sql.DB, cfg config.Config) error`

- [ ] **Step 1: 写失败测试**

`repo_test.go` 移植 `server/users/repo.test.ts`：创建后 `FindByUsername` 大小写不敏感且用户名被 trim；重复用户名返回错误（错误文本含 `UNIQUE constraint failed: users.username`）；空用户名/显示名报错；`List` 按 id 升序、`Count` 正确；`UpdateProfile` 只改显示名/头像并更新 `updated_at`；`UpdateAdmin` 改密码/启用状态；绑定/清除绑定生效；`ToPublicUser` 的 JSON 不含 `passwordHash`、`navidromeApiKeyEnc`，`hasNavidromeBinding` 正确，未绑定时 `navidromeUsername` 序列化为 `null`。

`bootstrap_test.go` 移植 `server/users/bootstrap.test.ts`：空库创建 admin（role=admin, avatar=night, active=true）；已有用户时不重复创建；空库缺 `ADMIN_USERNAME` 或密码配置报错；`ADMIN_PASSWORD_HASH` 非 `$argon2id$` 开头报错且不创建；同时提供 hash 与明文时优先 hash。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/users/` → FAIL。

- [ ] **Step 3: 实现**

按 TS `users/repo.ts` 与 `bootstrap.ts` 逐方法实现；时间用 `time.Now().UnixMilli()`；`UpdateProfile`/`UpdateAdmin` 在 patch 为空时直接返回当前用户；`Create` 插入 `active=1`、默认 avatar `night`，返回新用户（`LastInsertId`）；`FindByUsername` 用 `WHERE username = ? COLLATE NOCASE`。`EnsureInitialAdmin` 的错误文案与 TS 一致。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/users/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/users && git commit -m "refactor(server): port user repository and admin bootstrap to Go"`

---

### Task 4: 会话、限流、信号量、Cookie 与客户端 IP

**Files:**
- Create: `server/internal/auth/sessions.go`, `sessions_test.go`
- Create: `server/internal/auth/ratelimit.go`, `ratelimit_test.go`
- Create: `server/internal/auth/semaphore.go`, `semaphore_test.go`
- Create: `server/internal/auth/cookies.go`, `cookies_test.go`
- Create: `server/internal/auth/clientip.go`

**Interfaces:**
- Produces:
  - `type SessionRepo struct{...}`；`NewSessionRepo(db *sql.DB, secret string, now func() int64) *SessionRepo`；`Create(userID int64, ttlSeconds int) (token string, expiresAt int64, err error)`；`Find(token string) (*SessionInfo, error)`；`Delete(token string) error`；`DeleteForUser(userID int64) error`
  - `type LoginRateLimiter struct{...}`；`NewLoginRateLimiter(maxFailures int, windowMs int64, now func() int64) *LoginRateLimiter`；`Check(key string) RateLimitResult`、`RecordFailure(key string)`、`Attempt(key string) RateLimitResult`、`Reset(key string)`；`type RateLimitResult struct { Blocked bool; RetryAfterSeconds int }`
  - `type Semaphore struct{...}`；`NewSemaphore(max int) (*Semaphore, error)`；`Run(task func() error) error`；`ActiveCount() int`；`PendingCount() int`
  - `const SessionCookieName = "shiyin_session"`；`ReadSessionToken(r *http.Request) string`；`SetSessionCookie(w http.ResponseWriter, token string, secure bool, maxAgeSeconds *int)`；`ClearSessionCookie(w http.ResponseWriter, secure bool)`
  - `ClientIP(r *http.Request, trustProxy bool) string`

- [ ] **Step 1: 写失败测试**

- `sessions_test.go` 移植 `server/auth/sessions.test.ts`：库里只存 token 的 HMAC（原始 token 不出现在表中）；过期后 `Find` 返回 nil 并删除该行；`Delete` 只删指定会话；`DeleteForUser` 只删该用户全部会话；不同 secret 下同一 token 找不到。
- `ratelimit_test.go` 移植 `server/auth/rateLimit.test.ts`：5 次失败后第 6 次 `Blocked=true` 且 `RetryAfterSeconds` 为正整数；窗口过后恢复；`Reset` 清零；`Attempt` 前 5 次放行第 6 次拦截；`Check` 不计数。
- `semaphore_test.go` 移植 `server/auth/concurrency.test.ts`：并发上限内立即执行、超出排队；任务报错后释放名额；`max<1` 返回错误。
- `cookies_test.go`：`ReadSessionToken` 依次识别 `Authorization: Bearer <t>`（`Bearer` 大小写不敏感、前后空白）、`?st=<t>`、`shiyin_session` Cookie；`SetSessionCookie` 生成 `Path=/; HttpOnly; SameSite=Lax`，`secure=true` 带 `Secure`，`maxAgeSeconds!=nil` 带 `Max-Age`，为 nil 时不带；`ClearSessionCookie` 使 Cookie 失效。
- `clientip`：`trustProxy=true` 取 `X-Forwarded-For` 第一段并 trim；`false` 忽略该头，使用 `RemoteAddr` 的 host 部分；无地址返回 `unknown`。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/auth/` → FAIL。

- [ ] **Step 3: 实现**

逐条对应 TS：`sessions.ts`（表 `sessions` 字段 `token_hash,user_id,created_at,expires_at`）、`rateLimit.ts`（`sync.Mutex` 保护 `map[string]entry`，过期清理，`Attempt` 在未达上限时递增计数）、`concurrency.ts`（带缓冲 channel 实现 acquire/release）、`cookies.ts`（`http.SetCookie`；`ClearSessionCookie` 用 `MaxAge: -1`）、`clientIp.ts`（`net.SplitHostPort`）。

- [ ] **Step 4: 运行测试** `cd server && go test -race ./internal/auth/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/auth && git commit -m "refactor(server): port sessions, rate limiter, semaphore, cookies and client IP to Go"`

---

### Task 5: Subsonic 客户端与 Navidrome 绑定校验

**Files:**
- Create: `server/internal/navidrome/subsonic.go`, `subsonic_test.go`
- Create: `server/internal/navidrome/client.go`, `client_test.go`

**Interfaces:**
- Produces:
  - `type Credentials struct { Username, APIKey string }`
  - `type SubsonicError struct { Kind string; Code *int; Message string }`，`Error() string`（Kind 取 `"unreachable"` / `"failed"`）
  - `type ClientOptions struct { BaseURL string; HTTPClient *http.Client; Timeout time.Duration; APIVersion, ClientName string }`；`NewClient(opts ClientOptions) *Client`
  - `func (c *Client) BuildURL(method string, params map[string]any, creds Credentials) string`
  - `func (c *Client) Request(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error)`
  - `func (c *Client) Raw(ctx context.Context, method string, params map[string]any, creds Credentials, headers http.Header) (*http.Response, error)`
  - `type BindingError struct { Kind string; Code *int; Message string }`（Kind 取 `"invalid"` / `"unreachable"`）；`func Ping(ctx context.Context, httpClient *http.Client, baseURL, apiKey string) error`

- [ ] **Step 1: 写失败测试**

- `subsonic_test.go` 移植 `server/navidrome/subsonic.test.ts`（用 `httptest.NewServer` 代替 `fetchImpl`）：
  - `BuildURL` 保留 base 子路径（如 `https://x.example/music` + 尾斜杠均正确拼成 `.../music/rest/ping`），query 带 `apiKey`、`v=1.16.1`、`c=shiyin`、`f=json` 与调用参数，不含 `u`；调用参数中的 `u/apiKey/v/c/f` 被忽略；布尔序列化为 `true/false`。
  - `Request` 返回 `subsonic-response` 对象（`status: "ok"`）；`status: "failed"` 返回 `*SubsonicError{Kind:"failed", Code: 指针}`；网络异常、HTTP 非 2xx、非法 JSON、缺少对象型 `subsonic-response` 均返回 `Kind:"unreachable"`；`Raw` 不解析响应且不主动设超时（返回原始 `*http.Response` 与状态码）。
  - 错误信息不含 `apiKey`。
  - `Timeout` 生效：上游阻塞时 `Request` 在超时后返回 `unreachable`。
- `client_test.go` 移植 `server/navidrome/client.test.ts`：`Ping` 请求 `rest/ping` 带 `apiKey/v/c/f` 不含 `u`，`status:"ok"` 返回 nil；base 带路径/尾斜杠拼接正确；`failed` 返回 `*BindingError{Kind:"invalid"}` 并保留 `Code`；网络异常、非 2xx、非法 JSON、超时、缺少 `subsonic-response` 返回 `Kind:"unreachable"`。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/navidrome/` → FAIL。

- [ ] **Step 3: 实现**

- `subsonic.go`：`BuildURL` 用 `url.Parse(baseURL)` 保证 base 以 `/` 结尾后 `ResolveReference(&url.URL{Path: "rest/" + method})` 或用字符串拼接（保留子路径与查询）；参数按 TS 规则跳过 nil 与认证保留键 `u/apiKey/v/c/f`；值格式化：string 原样、int 十进制、bool `true/false`、float 用 `strconv.FormatFloat(...,'f',-1,64)`。`Request` 使用 `context.WithTimeout(ctx, timeout)`（默认 10s），HTTP 非 2xx → unreachable；解码 JSON 用 `json.Unmarshal` 到 `any` 后断言 `map[string]any`；`status == "ok"` 返回对象；否则读 `error.code`（float64 转 int）与 `error.message`（空则「Navidrome 请求失败」）。`Raw` 直接 `httpClient.Do(req.WithContext(ctx))`，错误 → unreachable。
- `client.go`：`Ping` 5 秒超时，请求 `rest/ping`，规则同上，失败返回 `*BindingError`（`invalid` 时保留 code，文案「Navidrome 校验失败」缺省）。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/navidrome/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/navidrome && git commit -m "refactor(server): port Subsonic client and Navidrome ping to Go"`

---

### Task 6: DTO 映射与歌词解析

**Files:**
- Create: `server/internal/navidrome/dto.go`, `dto_test.go`

**Interfaces:**
- Produces（JSON tag 与 TS 字段完全一致）：
  - `TrackDTO`、`AlbumDTO`、`ArtistDTO`、`PlaylistDTO`、`LyricsLineDTO`（`start`/`end` 为 `*float64`）、`LyricsDTO`（`lines []LyricsLineDTO`）、`SearchResultDTO`、`StarredDTO`、`DiscoverDTO`、`MoodDTO`
  - `AlbumDetail{Album AlbumDTO; Songs []TrackDTO}`、`ArtistDetail{Artist ArtistDTO; Albums []AlbumDTO}`、`PlaylistDetail{Playlist PlaylistDTO; Tracks []TrackDTO}`（JSON 字段名分别为 `album/songs`、`artist/albums`、`playlist/tracks`）
  - `MapTrack(raw any) *TrackDTO`、`MapAlbum`、`MapArtist`、`MapPlaylist`；`MapTracks(raw any) []TrackDTO`、`MapAlbums`、`MapArtists`、`MapPlaylists`（始终返回非 nil 切片）
  - `SortAlbumTracks(tracks []TrackDTO) []TrackDTO`（不改原切片，稳定按 `discNumber`→`track`→原顺序）
  - `MapAlbumDetail(raw any) *AlbumDetail`、`MapArtistDetail`、`MapPlaylistDetail`
  - `ParseLyricsBySongID(raw any) *LyricsDTO`、`SplitPlainLyrics(raw any) LyricsDTO`
  - 内部辅助：`strValue(any) string`、`numValue(any) *float64`、`nonNeg(*float64) float64`、`timestampValue(any) string`（空表示无）、`truthy(any) bool`（JS `Boolean()` 语义）

- [ ] **Step 1: 写失败测试**

移植 `server/navidrome/dto.test.ts` 全部用例：缺失字段安全回退（`duration=0`、`starred=false`、字符串字段为空、`songCount=0` 等）；`starred` 转布尔（`true`/`1`/`"yes"` 为真，`false`/`0`/`""`/缺失为假）；可选字段仅在有值时出现（断言序列化后的 JSON key 集合，如缺 `coverArt` 时不含 `coverArt`，`track: 0` 存在时输出 `0`）；数字字符串被解析、非法数字忽略；`created`/`changed` 接受字符串与数字；`album.name` 优先于 `album.title`、artist 的 `imageUrl` 回退 `artistImageUrl`；畸形输入（nil、数组、字符串、对象缺 id）返回 nil/空切片且不 panic；`SortAlbumTracks` 缺失 disc/track 按 0 处理、稳定且不修改原切片；详情映射（`song` 数组排序、`album` 数组、`entry` 数组）；`ParseLyricsBySongID`：毫秒转秒、`line.value` 为空回退 `line.text`、换行拆分原文/译文、显式 `translation` 优先、`synced` 转布尔、无 `structuredLyrics` 或全空行返回 nil；`SplitPlainLyrics` 接受字符串或 `{value}`、去空行、`synced=false`。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/navidrome/ -run TestDTO` → FAIL。

- [ ] **Step 3: 实现**

按 `server/navidrome/dto.ts` 逐函数实现。要点：
- `numValue`：`float64`（有限）直接返回；`string` trim 后非空用 `strconv.ParseFloat`（有限）；其他返回 nil。
- `timestampValue`：字符串非空原样；数字有限用 `strconv.FormatFloat(v, 'f', -1, 64)`。
- `truthy`：nil→false；bool→值；float64→`!=0 && !NaN`；string→`len>0`；其余→true。
- 歌词行拆分用正则 `\r?\n`，逐段 trim 后过滤空串。
- 切片用 `make([]T, 0)` 初始化；`MapTracks` 等输入非数组返回空切片。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/navidrome/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/navidrome && git commit -m "refactor(server): port Navidrome DTO mapping and lyrics parsing to Go"`

---

### Task 7: 曲库缓存服务

**Files:**
- Create: `server/internal/navidrome/catalog.go`, `catalog_test.go`

**Interfaces:**
- Produces:
  - `type CatalogSnapshot struct { Songs []TrackDTO; Albums []AlbumDTO; Artists []ArtistDTO; Playlists []PlaylistDTO }`
  - `type CatalogClient interface { Request(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error) }`
  - `type CatalogOptions struct { TTLMs int64; PageSize int; Now func() int64 }`；`NewCatalogService(client CatalogClient, opts CatalogOptions) *CatalogService`（默认 TTL 60000ms、页大小 500、`time.Now().UnixMilli`；`PageSize` 向下取整且 `<1` 时用 500）
  - `func (c *CatalogService) GetLibrary(ctx context.Context, userID int64, creds Credentials) (*CatalogSnapshot, error)`
  - `func (c *CatalogService) Invalidate(userID int64)`

- [ ] **Step 1: 写失败测试**

移植 `server/navidrome/catalog.test.ts`（用 fake `CatalogClient`）：
- `search3` 以空 `query` 分页拉取 songs/albums/artists，分别推进各自 offset，任一实体返回不足一页即标记完成，全部完成后调用 `getPlaylists`；默认每页 500、参数含 `songCount/albumCount/artistCount` 与三个 offset。
- 同用户 TTL 内复用缓存；不同用户独立；`Invalidate` 后重新拉取；同用户并发调用共享一次 in-flight（fake client 用 channel 控制放行，断言只调用一次）。
- 拉取失败后不留下 in-flight 或缓存，后续调用可重试。
- 拉取进行中调用 `Invalidate`，旧结果不写入缓存（generation 机制）。
- 上游一直返回满页时在 `MAX_PAGES=1000` 内结束，不死循环。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/navidrome/ -run TestCatalog` → FAIL。

- [ ] **Step 3: 实现**

按 `server/navidrome/catalog.ts` 实现，使用 `sync.Mutex` 保护 `cache map[int64]*cacheEntry`、`inflight map[int64]*inflightEntry`（含 `done chan struct{}`、`snapshot`、`err`）与 `generations map[int64]int64`。`GetLibrary`：命中未过期缓存直接返回；有 in-flight 则解锁后等待 `done` 或 `ctx.Done()`（ctx 取消返回 ctx 错误）；否则创建 in-flight、记录 generation、解锁、调用 `fetchLibrary`、完成后加锁：若 generation 未变则写缓存，删除对应 in-flight，记录结果并 `close(done)`。`Invalidate`：加锁删除缓存与 in-flight、generation 加一。`fetchLibrary` 循环上限 1000 页，解析 `searchResult3` 下的 `song/album/artist` 数组并映射，`getPlaylists` 后映射 `playlists.playlist`；返回的四个切片保证非 nil。

- [ ] **Step 4: 运行测试** `cd server && go test -race ./internal/navidrome/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/navidrome && git commit -m "refactor(server): port catalog cache service to Go"`

---

### Task 8: HTTP 辅助、中间件、应用骨架与测试辅助

**Files:**
- Create: `server/internal/httpx/httpx.go`, `httpx_test.go`
- Create: `server/internal/auth/middleware.go`, `cors.go`, `origin.go`, `navidrome.go`, `middleware_test.go`
- Create: `server/internal/app/app.go`, `app_test.go`
- Create: `server/internal/testutil/testutil.go`

**Interfaces:**
- Produces:
  - `httpx.WriteJSON(w http.ResponseWriter, status int, v any)`；`httpx.WriteError(w http.ResponseWriter, status int, code, message string)`；`type HandlerFunc func(w http.ResponseWriter, r *http.Request) error`；`httpx.Adapter(h HandlerFunc) http.Handler`；`httpx.MapNavidromeError(w http.ResponseWriter, err *navidrome.SubsonicError)`
  - `auth.RequireAuth(users *users.Repo, sessions *SessionRepo) func(http.Handler) http.Handler`；`auth.RequireAdmin(next http.Handler) http.Handler`；`auth.UserFromContext(ctx context.Context) (users.UserRecord, bool)`；`auth.TokenFromContext(ctx context.Context) string`
  - `auth.CORS(cfg config.Config) func(http.Handler) http.Handler`；`auth.OriginGuard(cfg config.Config) func(http.Handler) http.Handler`
  - `auth.RequireNavidromeBinding(cfg config.Config) func(http.Handler) http.Handler`；`auth.NavidromeFromContext(ctx context.Context) (NavidromeCredentials, bool)`；`type NavidromeCredentials struct { Username, APIKey string }`
  - `type app.Deps struct { Config config.Config; DB *sql.DB; HTTPClient *http.Client; Now func() int64; Sleep func(time.Duration); Catalog *navidrome.CatalogService }`；`type App struct { Handler http.Handler; ... }`；`func New(deps Deps) (*App, error)`
  - `testutil.MakeTestApp(t *testing.T, overrides func(*config.Config), httpClient *http.Client) *TestApp`（字段 `App`, `Config`, `DB`, `Handler`）；`testutil.Login(t, h, username, password) (cookie string, rec *httptest.ResponseRecorder, body map[string]any)`；`testutil.BindTestNavidrome(t, db, cfg, userID int64, username, apiKey string)`

- [ ] **Step 1: 写失败测试**

- `httpx_test.go`：`WriteJSON` 设置 `Content-Type: application/json; charset=UTF-8`、不转义 `<`/`&`、无尾随换行；`WriteError` 输出 `{"error":{"code":...,"message":...}}`；`Adapter` 对 `*navidrome.SubsonicError` 调用映射、对普通 error 返回 500 `internal_error`「服务器内部错误」。
- `middleware_test.go` 移植 `server/auth/navidrome.test.ts`：未绑定或解密失败 409 `navidrome_not_bound`（文案「当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定」）；`RequireAuth` 先于绑定校验返回 401；绑定成功时上下文拿到解密后的 username/apiKey；`MapNavidromeError` 映射：unreachable→502 `navidrome_unreachable`、40/42/43/44→502 `navidrome_auth_failed`「Navidrome 凭据无效，请重新绑定」、50→403 `navidrome_forbidden`、70→404 `not_found`「内容不存在」、其他→502 `navidrome_error`「Navidrome 请求失败」。
- `app_test.go` 移植 `server/app.test.ts`：`GET /api/health` → 200 `{"ok":true}`；未知 `/api/xxx` → 404 `{"error":{"code":"not_found","message":"接口不存在"}}`；未知方法（如 `DELETE /api/health`）同样 404 JSON；`GET /` → 404 JSON。
- CORS / Origin 的测试在 Task 9 与登录路由一起完成（`security.test.ts`、`nativeAuth.test.ts`）。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/httpx/ ./internal/app/` → FAIL。

- [ ] **Step 3: 实现**

- `httpx.go`：`WriteJSON` 用 `json.Encoder` + `SetEscapeHTML(false)` 写入 `bytes.Buffer` 后去掉末尾 `\n` 再写出；`MapNavidromeError` 按 TS `auth/navidrome.ts` 的 switch 实现（`err.Code != nil` 时判断 `*err.Code`）；`Adapter` 在错误时若为 `*navidrome.SubsonicError` 则映射，否则 `log.Println(err)` 后 500。
- `middleware.go`：上下文 key 用私有类型；`RequireAuth` 读取 token → `sessions.Find` → `users.FindByID`，要求 token、会话、用户存在且 `Active`，否则 401 `unauthenticated`「请先登录」；成功把 `UserRecord` 与 token 放入 `r.Context()` 再调用 next。`RequireAdmin` 从上下文取用户，`Role != RoleAdmin` 返回 403 `forbidden`「无权限执行此操作」。
- `cors.go`：仅当请求路径以 `/api/` 开头时生效（由 app 全局包装）；`Origin` 头存在且在 `cfg.AllowedOrigins` 中时设置 `Access-Control-Allow-Origin: <origin>`、`Access-Control-Allow-Credentials: true`、`Access-Control-Expose-Headers: Content-Range, Accept-Ranges, Retry-After`、`Vary: Origin`；方法为 `OPTIONS` 时再设 `Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS`、`Access-Control-Allow-Headers: Content-Type, Authorization, X-Session-Token, Range, If-Range`、`Access-Control-Max-Age: 600` 并返回 204 空体。其他情况放行。
- `origin.go`：方法为 `POST/PUT/PATCH/DELETE` 且 `Origin` 头存在且不在白名单时返回 403 `origin_not_allowed`「请求来源不被允许」；无 Origin 放行。
- `navidrome.go`：从上下文取用户，`NavidromeUsername`/`NavidromeAPIKeyEnc` trim 后为空、解密失败或结果为空 → 409 `navidrome_not_bound`（文案同上）；成功把凭据放入上下文。`RequireNavidromeBinding` 必须在 `RequireAuth` 之后执行。
- `app.go`：`New` 调用 `db.Migrate`、`users.EnsureInitialAdmin`，构造 `users.Repo`、`auth.SessionRepo`（secret 为 `cfg.SessionSecret`）、`auth.NewLoginRateLimiter(5, 15*60*1000, now)`；`http.NewServeMux()` 注册 `GET /api/health` 与兜底 `/`（404 JSON）；全局包装 `CORS(cfg)(OriginGuard(cfg)(mux))`；默认 `Now = func() int64 { return time.Now().UnixMilli() }`，默认 `Sleep = time.Sleep`，默认 `HTTPClient = http.DefaultClient`。
- `testutil.go`：用 `config.Load` 构造基础配置（`SESSION_SECRET` 为 32 个 `x`、`NAVIDROME_URL=https://music.example.com`、`ADMIN_USERNAME=admin`、`ADMIN_PASSWORD=admin-pass-1`），覆盖 `CookieSecure=false`、`LoginFailureDelayMs=0`，再应用 `overrides`；用 `db.Open(":memory:")`；`Login` 用 `httptest` 发 POST `/api/auth/login`（JSON），从 `Set-Cookie` 取 `shiyin_session=<value>` 作为 Cookie 串返回。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/httpx/ ./internal/app/ ./internal/auth/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/httpx server/internal/auth server/internal/app server/internal/testutil && git commit -m "refactor(server): add HTTP helpers, auth middleware and app skeleton"`

---

### Task 9: 登录 / 会话 / 登出与个人资料路由

**Files:**
- Create: `server/internal/routes/auth.go`, `auth_test.go`
- Create: `server/internal/routes/me.go`, `me_test.go`
- Create: `server/internal/routes/security_test.go`, `native_auth_test.go`
- Modify: `server/internal/app/app.go`（注册 auth 与 me 路由）

**Interfaces:**
- Consumes: Task 4 的会话/限流/信号量/Cookie/IP，Task 8 的 httpx/中间件/testutil。
- Produces:
  - `routes.AuthDeps{Config config.Config; Users *users.Repo; Sessions *auth.SessionRepo; Limiter *auth.LoginRateLimiter; Sleep func(time.Duration)}`；`routes.RegisterAuth(mux *http.ServeMux, deps AuthDeps)`
  - `routes.MeDeps{Users *users.Repo}`；`routes.RegisterMe(mux *http.ServeMux, deps MeDeps)`（内部自行用 `auth.RequireAuth` 包装）

- [ ] **Step 1: 写失败测试**

- `auth_test.go` 移植 `server/routes/auth.test.ts`：登录成功设置 `shiyin_session` Cookie（`HttpOnly`、`SameSite=Lax`、`Path=/`），`remember: true` 带 `Max-Age`（等于 `REMEMBER_SESSION_TTL_SECONDS`），否则不带；`cookieSecure=true` 带 `Secure`；错误密码与不存在用户返回相同 401 `invalid_credentials`「用户名或密码错误」；`/api/auth/session` 未登录 401、登录后返回当前用户、登出后原 Cookie 401；无 Cookie 登出也 204；停用用户不能登录；缺失字段/非法 JSON/非对象体返回 400 `invalid_request`「请求参数不合法」；并发 6 个错误密码请求恰有 5 个 401、其余 429；成功登录清零失败计数。
- `security_test.go` 移植 `server/security.test.ts`：连续 5 次失败后第 6 次 429 且带正整数 `Retry-After`；成功登录重置计数；限流键为 `IP:小写去空白用户名`，`trustProxy=true` 时按 `X-Forwarded-For` 首个地址区分，`false` 时忽略伪造头；非法 Origin 的写请求 403 `origin_not_allowed`，白名单 Origin 与无 Origin 可登录；`GET` 不受 Origin 校验影响；`PUT/PATCH/DELETE` 同样校验；被限流时不校验密码也不设 Cookie；失败登录按配置延迟（用注入的 `Sleep` 记录时长，成功登录不调用 sleep）。
- `native_auth_test.go` 移植 `server/routes/nativeAuth.test.ts`：请求头 `X-Session-Token: 1` 时登录响应体含 `{user, token}`，默认不含 token；`Authorization: Bearer <token>` 可访问 `/api/auth/session`；Bearer 登出后该 token 失效；`?st=<token>` 可鉴权；白名单来源 `OPTIONS` 预检返回 204 与 CORS 头、非白名单来源不回显且返回 404；白名单来源普通请求带 CORS 响应头且写接口可用。
- `me_test.go` 移植 `server/routes/me.test.ts`：登录用户可 `GET /api/me` 并 `PUT` 更新 `displayName` 与 `avatar`；非法头像 400；显示名为空白、超过 40 字符或未提供任何字段 400；未登录访问 `/api/me` 与 `/api/me/anything` 均 401；普通成员可访问 `/api/me`。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/routes/` → FAIL。

- [ ] **Step 3: 实现**

- `auth.go`：`POST /api/auth/login`（JSON 体解析用 `map[string]any`；`username` 字符串 trim 后非空、`password` 非空字符串、`remember` 可缺省或 bool；限流 key 用 `auth.ClientIP` + `:` + `strings.ToLower(strings.TrimSpace(username))`；`Attempt` 在密码校验前同步执行；失败时 `Sleep(LoginFailureDelayMs)` 后 401；密码校验经 `Semaphore(4)`；成功 `Reset`、创建会话、设置 Cookie、按 `X-Session-Token == "1"` 决定是否返回 `token`）。`POST /api/auth/logout`（读取 token 并删除、清 Cookie、204 无体）。`GET /api/auth/session`（`RequireAuth` 包装，返回 `{user}`）。
- `me.go`：`GET /api/me` 返回 `{user}`；`PUT /api/me` 校验规则：`displayName` 若存在必须字符串、trim 后长度 1–40（按 rune 计数）；`avatar` 若存在必须在 `users.AvatarIDs`；至少一个字段；更新后返回 `{user}`。
- `app.go`：注册 auth 路由；为 `/api/me` 注册 `GET`/`PUT`（`RequireAuth` 包装）以及 `/api/me/` 子树兜底（先 `RequireAuth` 再 404 JSON）。

- [ ] **Step 4: 运行测试** `cd server && go test -race ./internal/routes/ ./internal/app/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/routes server/internal/app && git commit -m "refactor(server): port auth and profile routes to Go"`

---

### Task 10: 账号管理路由与 Navidrome 绑定接口

**Files:**
- Create: `server/internal/routes/admin.go`, `admin_test.go`, `navidrome_binding_test.go`
- Modify: `server/internal/app/app.go`（注册 admin 路由及 `/api/admin/` 兜底）

**Interfaces:**
- Consumes: Task 5 的 `navidrome.Ping`/`BindingError`，Task 3 的用户仓库，Task 2 的加密与密码哈希，Task 8 的 httpx/中间件/testutil。
- Produces:
  - `routes.AdminDeps{Config config.Config; Users *users.Repo; Sessions *auth.SessionRepo; HTTPClient *http.Client}`；`routes.RegisterAdmin(mux *http.ServeMux, deps AdminDeps)`

- [ ] **Step 1: 写失败测试**

- `admin_test.go` 移植 `server/routes/adminUsers.test.ts`：未登录 401；普通成员 403；管理员 `POST /api/admin/users` 创建成员（201、`role=member`、响应与列表不含密码哈希）、支持自定义显示名；重复用户名 409 `username_taken`「用户名已被占用」；校验用户名（空/非字符串「用户名不能为空」）、显示名（非字符串「显示名格式不正确」、长度「显示名长度需为 1–40 个字符」）、密码（非字符串「密码格式不正确」、`ValidatePassword` 文案）；`PATCH /api/admin/users/:id` 改显示名、停用（吊销该用户会话）、重置密码（吊销该用户会话）；管理员不能停用自己（400 `cannot_disable_self`「不能停用自己的账号」）；`PATCH` 字段校验与「至少一个字段」；不存在的用户 404 `user_not_found`「用户不存在」；非法 id（`0`、`abc`、`-1`）也 404。
- `navidrome_binding_test.go` 移植 `server/routes/navidromeBinding.test.ts`（用 `httptest.NewServer` 模拟 Navidrome ping）：绑定成功调用 `rest/ping`、加密入库、响应不含 API key、`hasNavidromeBinding=true`；username/apiKey 去首尾空白后使用；ping 返回 failed → 422 `navidrome_invalid`「Navidrome 凭据校验失败」且不落库；网络不可达 → 502 `navidrome_unreachable`「无法连接 Navidrome 服务」；apiKey 不以 `nds_` 开头或为空 → 400「API key 必须以 nds_ 开头」且不请求上游；apiKey 非字符串 → 400「API key 格式不正确」；username 为空/非字符串 → 400「Navidrome 用户名不能为空」；不存在的用户 404 且不请求上游；`DELETE /api/admin/users/:id/navidrome` 清除绑定；未登录 401、普通成员 403。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/routes/ -run 'TestAdmin|TestNavidromeBinding'` → FAIL。

- [ ] **Step 3: 实现**

- `admin.go`：按 TS `routes/adminUsers.ts` 实现五个处理器与解析函数，错误文案逐字一致。`PUT .../navidrome` 顺序：解析 id（非法 404）→ 查用户（不存在 404）→ 解析 body → `navidrome.Ping(ctx, deps.HTTPClient, deps.Config.NavidromeURL, apiKey)` → 按 `BindingError.Kind` 返回 422/502 → `security.EncryptSecret(apiKey, deps.Config.SessionSecret)` → 落库。`PATCH` 在停用或改密码后调用 `Sessions.DeleteForUser`。用户名唯一冲突（错误文本含 `UNIQUE constraint failed: users.username`）映射 409。
- `app.go`：为每条 admin 路由加 `RequireAuth` + `RequireAdmin` 包装；注册 `/api/admin/` 子树兜底（同样两层中间件后 404）。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/routes/ -run 'TestAdmin|TestNavidromeBinding'` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/routes server/internal/app && git commit -m "refactor(server): port admin and Navidrome binding routes to Go"`

---

### Task 11: 音乐路由（曲库、详情与歌词）

**Files:**
- Create: `server/internal/routes/music.go`（依赖结构、共享解析辅助、`RegisterMusic`、`RequireAuth`+`RequireNavidromeBinding` 包装）
- Create: `server/internal/routes/music_library.go`、`music_detail.go`
- Create: `server/internal/routes/music_test.go`、`music_detail_test.go`
- Modify: `server/internal/app/app.go`（注册音乐路由）

**Interfaces:**
- Consumes: Task 5/6/7 的客户端、DTO、曲库缓存。
- Produces:
  - `routes.MusicDeps{Config config.Config; Users *users.Repo; Sessions *auth.SessionRepo; HTTPClient *http.Client; Now func() int64; Catalog *navidrome.CatalogService; CoverTimeout time.Duration}`（`CoverTimeout<=0` 时默认 5 秒，测试可注入短超时）
  - `routes.RegisterMusic(mux *http.ServeMux, deps MusicDeps)`
  - 本任务注册：`GET /api/library/stats`、`GET /api/songs`、`GET /api/albums`、`GET /api/artists`、`GET /api/playlists`、`GET /api/tracks/{id}`、`GET /api/albums/{id}`、`GET /api/artists/{id}`、`GET /api/playlists/{id}`、`GET /api/tracks/{id}/lyrics`

- [ ] **Step 1: 写失败测试**

- `music_test.go` 移植 `server/routes/music.test.ts`（模拟上游用 `httptest.NewServer` 或自定义 `http.RoundTripper`）：
  - 未绑定 409 `navidrome_not_bound`；未登录访问各音乐接口 401。
  - `stats` 返回四个数量；`songs` 默认 `sort=recent&order=desc&offset=0&limit=50`，`sort=title&order=asc` 按标题升序，`sort=duration&order=desc` 按时长降序，`artistId` 过滤，分页 `total/offset/limit` 正确；中文标题按拼音/本地化顺序排序（新增用例：`['乙','甲','A']` 在 `zh-Hans-CN` 下顺序与 Node `localeCompare` 一致，即 `['A','甲','乙']`，用固定期望值）。
  - `albums` 调用 `getAlbumList2`，`sort` 映射 `newest/recent/frequent/starred/alphabetical→alphabeticalByName/random`，传 `size=limit`、`offset`，返回 `{albums, offset, limit}`。
  - 非法 `sort`/`order`/`limit=0`/`limit=501`/`offset=-1`/`offset=abc` 返回 400 `invalid_request`。
  - `tracks/:id` 上游无 `song` 返回 404 `not_found`；上游错误映射为 Navidrome 错误而不是 401。
  - 挂载后 `/api/auth/login` 与 `/api/me` 仍可用。
  - 响应不包含 API key。
- `music_detail_test.go` 移植 `server/routes/musicDetail.test.ts`：专辑详情按 disc/track 排序；歌手详情返回 `albums` 并用缓存快照聚合 `songs`；歌单详情映射 `entry`；歌词优先 `getLyricsBySongId`（毫秒转秒、保留 translation），无同步歌词回退 `getSong` + `getLyrics`，`getLyrics` 返回 code 70 时返回空歌词 `{synced:false, lines:[]}`，其他错误继续映射；详情与歌词未登录 401、未绑定 409；缺失资源 404。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/routes/ -run 'TestMusic'` → FAIL。

- [ ] **Step 3: 实现**

- `music.go`：`MusicDeps`、`musicHandler` 结构（持有 `*navidrome.Client`、`*navidrome.CatalogService`、deps），`RegisterMusic` 用 `httpx.Adapter` 包装每个处理器再套 `auth.RequireAuth` 与 `auth.RequireNavidromeBinding`。辅助函数：`queryValue(r, key) (string, bool)`（区分缺省与空串，取第一个值）、`parseEnum`、`parseInteger`（`^\d+$`、上限 `MAX_OFFSET=1_000_000_000`、`DEFAULT_LIMIT=50`、`MAX_LIMIT=500`）、`invalidRequest(w)`、`notFound(w)`（`not_found`「内容不存在」）。
- `music_library.go`：`stats`、`songs`、`albums`、`artists`、`playlists`。`songs` 排序：`title` 用 `collate.New(language.MustParse("zh-Hans-CN"))`（每次请求创建，`CompareString`），`duration` 数值比较，`recent` 用 `created` 字符串 collate；`sort.SliceStable` 按方向取反；结果切片非 nil。`albums` 的 `albumsFromAlbumList2` 取 `res["albumList2"].(map[string]any)["album"]` 再 `MapAlbums`。
- `music_detail.go`：`tracks/:id`、`albums/:id`、`artists/:id`（额外从曲库快照过滤 `artistId == id` 的歌曲）、`playlists/:id`、`tracks/:id/lyrics`。`SubsonicError` 直接返回给 `httpx.Adapter` 映射；`getLyrics` 的 code 70 用 `errors.As` 判断后返回空歌词。
- `app.go`：构造 `*navidrome.Client`（`BaseURL: cfg.NavidromeURL`、`HTTPClient: deps.HTTPClient`、默认超时 10s）；`Catalog` 若 `deps.Catalog == nil` 则用 `navidrome.NewCatalogService(client, ...)`（`Now: deps.Now`）创建；调用 `routes.RegisterMusic`。

- [ ] **Step 4: 运行测试** `cd server && go test ./internal/routes/ -run 'TestMusic'` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/routes server/internal/app && git commit -m "refactor(server): port music library and detail routes to Go"`

---

### Task 12: 音乐路由（搜索、发现、心情、收藏与播放上报）

**Files:**
- Create: `server/internal/routes/music_discover.go`
- Create: `server/internal/routes/music_search_test.go`、`music_state_test.go`
- Modify: `server/internal/routes/music.go`（`RegisterMusic` 注册新路由）

**Interfaces:**
- Produces（注册到同一 mux，同样带鉴权与绑定校验）：
  - `GET /api/search`、`GET /api/discover`、`GET /api/moods`、`GET /api/moods/{id}`、`GET /api/starred`、`PUT /api/star`、`POST /api/scrobble`

- [ ] **Step 1: 写失败测试**

- `music_search_test.go` 移植 `server/routes/musicSearch.test.ts`：`search` 对缓存全库做包含匹配（不区分大小写，支持中文），`type` 过滤 `all/song/album/artist/playlist`，`q` 为空不调用上游返回空结果，非法 `type` 400；`discover` 并发调用五种 `getAlbumList2`（`size=20`）与 `getGenres`，响应含 `newest/frequent/recent/starred/random/genres`；`moods` 返回 `foryou` + 曲风项（`id=genre:<name>`）；`moods/foryou` 调 `getAlbumList2 {type:random,size:12}`，`moods/genre:<genre>` 调 `{type:byGenre,genre,size:12}`，未知 id 或空 genre 404；未登录 401、未绑定 409。
- `music_state_test.go` 移植 `server/routes/musicState.test.ts`：`PUT /api/star` 按 `type` 映射参数（`song→id`、`album→albumId`、`artist→artistId`、`playlist→playlistId`），`starred=true` 调 `star`、`false` 调 `unstar`，成功后使该用户曲库缓存失效（后续 `/api/artists` 重新拉取上游）；非法 body 400 且不调用上游；`GET /api/starred` 映射 `getStarred2` 的 `song/album/artist/playlist`，缺失 `starred2` 或数组返回空数组；`POST /api/scrobble` 批量顺序转发，缺省 `time=now()`（毫秒）与 `submission=true`，保留显式 `time` 与 `submission:false`，超过 100 条或空数组/非法字段 400；三者未登录 401、未绑定 409。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/routes/ -run 'TestMusicSearch|TestMusicState|TestMusicDiscover|TestMoods|TestStar|TestScrobble'` → FAIL。

- [ ] **Step 3: 实现**

- `music_discover.go`：按 `server/routes/music.ts` 对应处理器实现。`discover` 用 `sync.WaitGroup` 并发 6 个请求、收集错误（任一失败返回第一个错误，与 `Promise.all` 语义一致）；`extractGenres` 支持字符串数组与 `{value}` 对象数组；`search` 用 `strings.ToLower` 做包含匹配，结果数组非 nil；`scrobble` 的 body 解析用 `map[string]any` 并校验 `submissions` 长度 1..100、每项 `id` 非空字符串、`time` 若存在为有限数字、`submission` 若存在为 bool，缺省值与 TS `??` 语义一致（`time` 为 0 时保留 0）。
- `music.go`：在 `RegisterMusic` 中注册新路由（同样包装）。

- [ ] **Step 4: 运行测试** `cd server && go test -race ./internal/routes/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/routes && git commit -m "refactor(server): port music search, discover, moods, star and scrobble routes to Go"`

---

### Task 13: 封面与音频代理

**Files:**
- Create: `server/internal/routes/music_media.go`
- Create: `server/internal/routes/music_media_test.go`
- Modify: `server/internal/routes/music.go`（注册路由）

**Interfaces:**
- Produces：`GET /api/cover/{coverArtId}`、`GET /api/tracks/{id}/audio`

- [ ] **Step 1: 写失败测试**

移植 `server/routes/musicMedia.test.ts`：
- 音频转发 `Range` 与 `If-Range`，上游 `206` 原样返回并透传 `Content-Range`、`Accept-Ranges`、`Content-Type`、`Content-Length`、`ETag`、`Last-Modified`，设置 `Cache-Control: private, max-age=0`；无 Range 返回 200 并透传基础头。
- 上游 `416` 原样透传状态与 `Content-Range`/`Accept-Ranges`。
- 上游错误：404 → 404 `not_found`；429 → 429 `rate_limited`「请求过于频繁，请稍后重试」并透传 `Retry-After`；其他 → 502 `navidrome_error`。
- 封面：默认 `size=512`，自定义合法 size 透传，非法 size（非数字、31、2049）400 且不请求上游；成功设置 `Cache-Control: private, max-age=86400` 并透传 `Content-Type`/`Content-Length`；上游 429 时 `Retry-After` 缺省为 `5` 并返回 429「封面请求过于频繁，请稍后重试」；404/500 映射且不缓存错误。
- 媒体接口未登录 401、未绑定 409。
- 上游 200 但 `Content-Type` 为 JSON：失败信封映射为对应 Navidrome 错误且不缓存；非法 JSON 或缺少 `subsonic-response` → 502 `navidrome_unreachable`；上游 401 → 502 `navidrome_auth_failed`（音频与封面都覆盖）。
- 错误路径关闭未消费的上游响应体（用自定义 RoundTripper 记录 `Body.Close` 是否被调用），416 透传路径不提前关闭。
- 封面请求上游超时为 5 秒（用阻塞的上游与短超时验证返回 502 `navidrome_unreachable`）。

- [ ] **Step 2: 运行确认失败** `cd server && go test ./internal/routes/ -run 'TestMusicMedia|TestCover|TestAudio'` → FAIL。

- [ ] **Step 3: 实现**

按 `server/routes/music.ts` 的 `mediaUpstreamFailure`、`inspectMediaSuccess`、`upstreamFailure` 逻辑实现：
- `inspectMediaSuccess`：仅当 `Content-Type` 的 MIME（分号前、trim、小写）为 `application/json` 或 `text/json` 时读取并解析 JSON；`subsonic-response` 非对象 → `SubsonicError{unreachable}`；`status=="failed"` 或（`status!="ok"` 且存在 `error` 对象）→ `SubsonicError{failed, code, message}`；其他（含 status=ok）→ `SubsonicError{unreachable}`。非 JSON 视为媒体成功。
- `mediaUpstreamFailure`：先关闭响应体；401 → 映射 code 40 的 auth_failed；否则 404 → `notFound`；429 → 透传 `Retry-After` 并返回 429；其他 502 `navidrome_error`。
- 封面：`context.WithTimeout(r.Context(), coverTimeout)`（`coverTimeout` 取 `deps.CoverTimeout`，`<=0` 时为 5 秒） 调 `client.Raw(ctx, "getCoverArt", map[string]any{"id": id, "size": size}, creds, nil)`；错误（`SubsonicError`）返回给适配器；成功时复制 `content-type`、`content-length`，设置 `Cache-Control: private, max-age=86400`，状态 200，`io.Copy` 流式输出后关闭。
- 音频：构造转发头 `range`、`if-range`（仅在请求中存在时）；调 `client.Raw(ctx, "download", map[string]any{"id": id}, creds, headers)`；416 时复制 `content-range`、`accept-ranges`，写 416 并流式输出后关闭；`!ok`（非 2xx）走 `mediaUpstreamFailure`；否则 `inspectMediaSuccess`；成功复制指定头并设置 `Cache-Control: private, max-age=0`，按上游状态码输出并流式复制。

- [ ] **Step 4: 运行测试** `cd server && go test -race ./internal/routes/` → PASS。

- [ ] **Step 5: 提交** `git add server/internal/routes && git commit -m "refactor(server): port cover and audio proxy routes to Go"`

---

### Task 14: 应用集成测试

**Files:**
- Create: `server/internal/routes/music_integration_test.go`
- Modify: `server/internal/app/app_test.go`（如需要补充路由挂载断言）

**Interfaces:**
- Consumes: 前面全部任务。

- [ ] **Step 1: 写失败测试**

移植 `server/routes/musicIntegration.test.ts`：
- 两个绑定不同 Navidrome 凭据的成员各自使用自己的凭据、看到各自曲库；管理员不能借用他人凭据（各自请求上游的 `apiKey` 与各自绑定一致，缓存隔离）。
- 未绑定成员访问音乐接口 409 且不调用上游。
- Subsonic 错误码与网络异常映射：70→404、43→502 `navidrome_auth_failed`、50→403、网络异常→502 `navidrome_unreachable`。
- 挂载全部路由后登录、`/api/auth/session`、`/api/me` 与未知路径仍正常。

- [ ] **Step 2: 运行确认失败**（若已有实现应直接通过；若失败则修复实现）`cd server && go test -race ./...`

- [ ] **Step 3: 修复发现的问题并确认全量通过**

```bash
cd server && go vet ./... && go test -race ./...
```

- [ ] **Step 4: 提交** `git add server && git commit -m "test(server): add Go integration tests for music routes"`

---

### Task 15: 入口程序、移除 TS 代码、脚本与文档

**Files:**
- Create: `server/cmd/server/main.go`
- Create: `server/cmd/hash-password/main.go`
- Delete: `server/**/*.ts`、`server/tsconfig.json`
- Modify: `package.json`、`package-lock.json`、`vitest.config.ts`、`README.md`、`.gitignore`

**Interfaces:**
- Consumes: `config.Load`、`db.Open`、`app.New`、`auth.HashPassword`、`auth.ValidatePassword`。

- [ ] **Step 1: 实现两个入口**

- `cmd/server/main.go`：若当前目录存在 `.env`，解析为 `map[string]string` 并合并进 `os.Environ()`（已存在的环境变量优先，不覆盖）；`config.Load` → `db.Open` → `app.New` → 监听 `cfg.Host:cfg.Port`（`http.Server{Addr, Handler}`）；启动日志 `SHIYIN API listening on http://<host>:<port>`；启动失败 `log.Fatal`。
- `cmd/hash-password/main.go`：取 `os.Args[1]` 作为密码；缺失打印 `用法: npm run hash-password -- <密码>（长度 8–128）` 并退出 1；`ValidatePassword` 失败打印错误与用法并退出 1；成功打印哈希。

- [ ] **Step 2: 手动验证入口**

```bash
cd server && go build ./... && go vet ./...
cd /opt/src/music-player && go -C server run ./cmd/hash-password -- test-pass-1
```

预期输出一行 `$argon2id$v=19$m=19456,t=2,p=1$...`。再用临时 `DB_PATH`、`SESSION_SECRET`、`NAVIDROME_URL`、`ADMIN_USERNAME`、`ADMIN_PASSWORD` 启动服务，`curl http://127.0.0.1:8787/api/health` 返回 `{"ok":true}` 后停止进程。

- [ ] **Step 3: 删除 TS 服务端代码**

```bash
cd /opt/src/music-player && git rm -r server/tsconfig.json $(git ls-files 'server/**/*.ts' 'server/*.ts')
```

- [ ] **Step 4: 更新脚本与配置**

- `package.json`：
  - `dev`: `concurrently -k -n web,api -c cyan,magenta "vite web" "go -C server run ./cmd/server"`
  - `dev:web`: `vite web`
  - `dev:server`: `go -C server run ./cmd/server`
  - `start:server`: `go -C server run ./cmd/server`
  - `hash-password`: `go -C server run ./cmd/hash-password`
  - `test`: `vitest run && go -C server test ./...`
  - `test:web`: `vitest run`
  - `test:server`: `go -C server test ./...`
  - `build`: `vue-tsc --noEmit -p web/tsconfig.json && vite build web && go -C server build ./...`
  - `typecheck`: `vue-tsc --noEmit -p web/tsconfig.json && go -C server vet ./...`
  - 依赖：删除 `hono`、`@hono/node-server`、`@node-rs/argon2`、`tsx`；检查 `@types/node` 是否仅 web 使用，若无引用也删除。
- `vitest.config.ts`：`include` 改为 `['web/src/**/*.test.ts']`。
- `.gitignore`：加入 `server/bin/`。
- `README.md`：技术栈描述改为 Go 1.23（`net/http` + `modernc.org/sqlite`）；脚本说明；`server/` 目录树改为 Go 结构；把引用的 `server/auth/cookies.ts`、`server/routes/auth.ts`、`server/auth/cors.ts`、`server/app.ts`、`server/routes/music.ts` 等路径更新为对应 `.go` 路径；注明需要 Go 1.23+ 与 `go test ./...` / `go vet ./...`。
- 运行 `npm install` 更新 `package-lock.json` 与 `node_modules`。

- [ ] **Step 5: 全量验证**

```bash
cd /opt/src/music-player && npm run test && npm run typecheck && npm run build
```

预期：`vitest run` 仅运行 web 测试且全部通过；`go test ./...` 全部通过；`vue-tsc`、`vite build`、`go vet`、`go build` 成功。

- [ ] **Step 6: 提交**

```bash
cd /opt/src/music-player && git add -A server package.json package-lock.json vitest.config.ts README.md .gitignore && git commit -m "refactor(server): replace TypeScript BFF with Go implementation"
```
