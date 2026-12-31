# 服务器 BFF 改写为 Go — 设计

日期：2026-12-31
分支：`refactor/server-go`

## 意图与原因

现有 `server/` 是用 Hono + `node:sqlite` 写的 BFF（约 3000 行业务代码 + 21 个 vitest 测试文件）。希望用 Go 重写整个 BFF，作为唯一的后端实现。客户端（`web/` 管理后台与 `app/` NSH 原生播放器）不变，因此所有对外行为必须与现有 TS 实现保持一致。

## 目标

- 用 Go 重新实现 `server/` 的全部现有功能：登录 / 会话 / 登出、账号管理、Navidrome 凭据绑定、登录限流、Origin 与 CORS 校验、曲库与播放相关全部 `/api/*` 接口（含缓存、搜索、发现、心情、收藏、播放上报、封面与音频代理）。
- 保持 HTTP 契约完全一致：路径、方法、请求体校验、状态码、JSON 结构（字段名与可选字段的省略 / `null` 语义）、错误码与错误文案、Cookie 属性、CORS 头、Range / 206 / 416 透传、`Retry-After`、404 / 401 / 409 的优先级。
- 复用现有 SQLite 数据库文件与已有数据：argon2id PHC 密码哈希、HKDF-SHA256 + AES-256-GCM 加密的 Navidrome API key、HMAC 存储的会话 token 均与现有数据逐字节兼容，升级后无需迁移或重置。
- 把现有 21 个 vitest 测试覆盖的行为全部移植为 Go 测试（`go test ./...`）。
- 更新 `package.json` 脚本、README 与 `.gitignore`，移除 TS 服务端代码与相关依赖。

## 非目标

- 不改变任何接口路径、字段或错误码，不新增功能。
- 不改动 `web/`、`app/` 与 `design/`。
- 不引入数据库迁移、不改变表结构。
- 不引入热重载工具（如 air）；开发时用 `go run` 启动。
- 不做容器化 / 部署脚本改造。

## 约束

- Go 1.23（环境已安装 1.23.4），使用 Go 1.22+ 标准库 `net/http` 路由（方法 + 路径模式）。
- 依赖仅：`modernc.org/sqlite`（纯 Go SQLite，无 cgo）、`golang.org/x/crypto`（argon2、hkdf）、`golang.org/x/text`（中文 `localeCompare` 等价排序）。
- 不使用 cgo，`CGO_ENABLED=0` 可编译。
- 测试使用 `httptest` 与可注入的 `*http.Client`，不访问真实网络。
- 时间戳统一毫秒（与现有 `Date.now()` 一致）。

## 方案

- **方案 A（已选）**：标准库 `net/http` 路由 + `modernc.org/sqlite` + `x/crypto/argon2`。依赖最少、无 cgo、交叉编译方便；中间件与路由用少量包装代码实现。
- 方案 B：`chi`/`gin` + `mattn/go-sqlite3`。路由中间件更顺手，但需要 cgo 与更多依赖，没有必须的理由。
- 方案 C：TS 与 Go 并存。两套实现重复维护，不采用。

## 已确定的设计决定

### 模块与目录

`server/` 作为 Go module 根目录，module 路径 `github.com/hbprotoss/music-player/server`。

```
server/
├── go.mod / go.sum
├── cmd/
│   ├── server/main.go            # 读取 .env、加载配置、打开 SQLite、监听
│   └── hash-password/main.go     # 生成密码哈希（等价原 scripts/hash-password.ts）
└── internal/
    ├── config/                   # 环境变量解析与校验
    ├── db/                       # SQLite 打开与建表
    ├── security/                 # token、HMAC、AES-GCM 加密
    ├── auth/                     # 密码（argon2id）、会话、限流、并发信号量、Cookie、IP、鉴权中间件、CORS、Origin、Navidrome 绑定
    ├── users/                    # 用户仓库与初始管理员
    ├── navidrome/                # Subsonic 客户端、绑定校验、DTO 映射、曲库缓存
    ├── httpx/                    # JSON / 错误响应辅助、错误映射、处理函数适配
    ├── routes/                   # auth / me / admin / music 路由
    ├── app/                      # 路由装配、全局中间件、应用入口
    └── testutil/                 # 测试辅助（建测试应用、登录、绑定）
```

### HTTP 层

- 路由用 Go 1.22+ `http.ServeMux` 模式（如 `GET /api/tracks/{id}/lyrics`）。
- 处理函数签名 `func(w http.ResponseWriter, r *http.Request) error`，由 `httpx.Adapter` 统一兜底：`*navidrome.SubsonicError` 按现有规则映射，其余记录日志并返回 500 `internal_error`。
- 注册一个无方法的 `/` 兜底返回 JSON 404 `not_found`「接口不存在」，保证未知路径、未知方法都返回与 Hono 一致的 404（而不是 Go 默认的 405）。
- `/api/me/` 子树兜底先过 `RequireAuth` 再 404；`/api/admin/` 子树兜底先过 `RequireAuth` + `RequireAdmin` 再 404；音乐接口逐路由挂 `RequireAuth` + `RequireNavidromeBinding`，未知 `/api/*` 不鉴权直接 404。
- 全局中间件顺序：`CORS` → `OriginGuard` → mux；仅作用于 `/api/` 前缀。白名单来源的 `OPTIONS` 在 CORS 中直接 204。
- JSON 输出用不转义 HTML 的编码器且不带尾随换行；空集合序列化为 `[]` 而不是 `null`。
- 鉴权信息（当前用户、会话 token、Navidrome 凭据）通过 `r.Context()` 传递。

### 数据兼容

- 密码：argon2id，`m=19456,t=2,p=1`，salt 16 字节，key 32 字节，PHC 字符串格式与 `@node-rs/argon2` 一致；校验时解析任意合法参数。
- API key：HKDF-SHA256（salt 为空、info `shiyin:navidrome-api-key:v1`、32 字节）派生密钥，AES-256-GCM，12 字节 IV，格式 `v1.<iv>.<tag>.<ciphertext>`（base64url 无填充）。
- 会话 token：32 字节随机 base64url；库中存 `HMAC-SHA256(secret, token)` 的 base64url。
- SQLite 连接设置 `MaxOpenConns(1)` 并开启 `PRAGMA foreign_keys = ON`；`DB_PATH=:memory:` 时不创建目录。

### 依赖注入与可测试性

`app.New(Deps)` 接收 `Config`、`*sql.DB`、可选 `HTTPClient *http.Client`、`Now func() int64`、`Sleep func(time.Duration)`、可选 `Catalog *catalog.CatalogService`。测试通过 `testutil` 构造内存数据库应用，并用 `httptest.Server` 模拟 Navidrome。

### 脚本与文档

- `package.json`：`dev` / `dev:server` / `start:server` 改为 `go -C server run ./cmd/server`；`hash-password` 改为 `go -C server run ./cmd/hash-password`；`build` / `typecheck` 去掉 server 的 `tsc`，改为 `go -C server vet ./...` / `go -C server build ./...`；`test` 改为 `vitest run && go -C server test ./...`，另加 `test:web`、`test:server`；移除 `hono`、`@hono/node-server`、`@node-rs/argon2`、`tsx` 等仅服务端依赖。
- `vitest.config.ts` 只包含 `web/src/**/*.test.ts`。
- 删除 `server/**/*.ts` 与 `server/tsconfig.json`。
- README 同步更新技术栈、脚本、目录结构与代码引用；`.gitignore` 忽略 `server/bin/`。

## 留给实现者

- 按计划逐步移植每个包及其测试，最后统一删除 TS 代码并更新脚本 / README。
- Go 与 JS 在个别边缘语义上的差异（如 JS `Boolean()` 真值规则、`String(number)` 格式、中文排序规则）按计划中的约定实现，并在测试中覆盖。
