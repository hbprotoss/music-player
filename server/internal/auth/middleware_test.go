package auth_test

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/users"
)

func testConfig(t *testing.T) config.Config {
	t.Helper()
	cfg, err := config.Load(map[string]string{
		"SESSION_SECRET": strings.Repeat("x", 32),
		"NAVIDROME_URL":  "https://music.example.com",
	})
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	return cfg
}

type fixture struct {
	db       *sql.DB
	users    *users.Repo
	sessions *auth.SessionRepo
	cfg      config.Config
	mux      *http.ServeMux
}

func setup(t *testing.T) *fixture {
	t.Helper()
	cfg := testConfig(t)
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	if err := db.Migrate(database); err != nil {
		t.Fatalf("db.Migrate: %v", err)
	}
	userRepo := users.NewRepo(database)
	sessions := auth.NewSessionRepo(database, cfg.SessionSecret, nil)

	mux := http.NewServeMux()
	me := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		creds, ok := auth.NavidromeFromContext(r.Context())
		if !ok {
			t.Error("navidrome credentials missing from context")
		}
		type navidromeBody struct {
			Username string `json:"username"`
			APIKey   string `json:"apiKey"`
		}
		type meBody struct {
			Navidrome navidromeBody `json:"navidrome"`
		}
		httpx.WriteJSON(w, http.StatusOK, meBody{Navidrome: navidromeBody{
			Username: creds.Username,
			APIKey:   creds.APIKey,
		}})
	})
	requireAuth := auth.RequireAuth(userRepo, sessions)
	requireBinding := auth.RequireNavidromeBinding(cfg)
	mux.Handle("/music/me", requireAuth(requireBinding(me)))

	mux.Handle("/mapped/", httpx.Adapter(func(w http.ResponseWriter, r *http.Request) error {
		kind := strings.TrimPrefix(r.URL.Path, "/mapped/")
		if kind == "unreachable" {
			return &navidrome.SubsonicError{Kind: "unreachable", Message: "upstream secret detail"}
		}
		code, err := strconv.Atoi(kind)
		if err != nil {
			return err
		}
		return &navidrome.SubsonicError{Kind: "failed", Code: &code, Message: "upstream secret detail"}
	}))

	return &fixture{db: database, users: userRepo, sessions: sessions, cfg: cfg, mux: mux}
}

func (f *fixture) createUserWithSession(t *testing.T) (users.UserRecord, string) {
	t.Helper()
	user, err := f.users.Create(users.CreateInput{
		Username:     "a",
		DisplayName:  "A",
		PasswordHash: "h",
		Role:         users.RoleMember,
	})
	if err != nil {
		t.Fatalf("users.Create: %v", err)
	}
	token, _, err := f.sessions.Create(user.ID, 3600)
	if err != nil {
		t.Fatalf("sessions.Create: %v", err)
	}
	return *user, auth.SessionCookieName + "=" + token
}

func (f *fixture) request(t *testing.T, method, path, cookie string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, nil)
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	rec := httptest.NewRecorder()
	f.mux.ServeHTTP(rec, req)
	return rec
}

func TestNavidromeNotBoundReturns409(t *testing.T) {
	f := setup(t)
	user, cookie := f.createUserWithSession(t)

	const notBound = `{"error":{"code":"navidrome_not_bound","message":"当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定"}}`

	rec := f.request(t, http.MethodGet, "/music/me", cookie)
	if rec.Code != http.StatusConflict {
		t.Fatalf("unbound status = %d, want 409", rec.Code)
	}
	if got := rec.Body.String(); got != notBound {
		t.Fatalf("unbound body = %q", got)
	}

	if _, err := f.users.SetNavidromeBinding(user.ID, "xiaoman", "not-a-valid-encrypted-payload"); err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}
	rec = f.request(t, http.MethodGet, "/music/me", cookie)
	if rec.Code != http.StatusConflict {
		t.Fatalf("malformed status = %d, want 409", rec.Code)
	}
	if got := rec.Body.String(); got != notBound {
		t.Fatalf("malformed body = %q", got)
	}

	wrongEnc, err := security.EncryptSecret("nds_key", strings.Repeat("y", 32))
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	if _, err := f.users.SetNavidromeBinding(user.ID, "xiaoman", wrongEnc); err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}
	rec = f.request(t, http.MethodGet, "/music/me", cookie)
	if rec.Code != http.StatusConflict {
		t.Fatalf("wrong secret status = %d, want 409", rec.Code)
	}
	if got := rec.Body.String(); got != notBound {
		t.Fatalf("wrong secret body = %q", got)
	}
}

func TestRequireAuthRunsBeforeBindingCheck(t *testing.T) {
	f := setup(t)
	rec := f.request(t, http.MethodGet, "/music/me", "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
	const want = `{"error":{"code":"unauthenticated","message":"请先登录"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestBindingSuccessStoresCredentialsInContext(t *testing.T) {
	f := setup(t)
	user, cookie := f.createUserWithSession(t)
	enc, err := security.EncryptSecret("nds_key", f.cfg.SessionSecret)
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	if _, err := f.users.SetNavidromeBinding(user.ID, "xiaoman", enc); err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}

	rec := f.request(t, http.MethodGet, "/music/me", cookie)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", rec.Code, rec.Body.String())
	}
	const want = `{"navidrome":{"username":"xiaoman","apiKey":"nds_key"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestMapNavidromeError(t *testing.T) {
	f := setup(t)
	cases := []struct {
		path     string
		status   int
		wantBody string
	}{
		{"/mapped/43", http.StatusBadGateway, `{"error":{"code":"navidrome_auth_failed","message":"Navidrome 凭据无效，请重新绑定"}}`},
		{"/mapped/50", http.StatusForbidden, `{"error":{"code":"navidrome_forbidden","message":"Navidrome 账号无权限执行此操作"}}`},
		{"/mapped/70", http.StatusNotFound, `{"error":{"code":"not_found","message":"内容不存在"}}`},
		{"/mapped/unreachable", http.StatusBadGateway, `{"error":{"code":"navidrome_unreachable","message":"无法连接 Navidrome 服务"}}`},
	}
	for _, tc := range cases {
		rec := f.request(t, http.MethodGet, tc.path, "")
		if rec.Code != tc.status {
			t.Fatalf("%s status = %d, want %d", tc.path, rec.Code, tc.status)
		}
		if got := rec.Body.String(); got != tc.wantBody {
			t.Fatalf("%s body = %q, want %q", tc.path, got, tc.wantBody)
		}
	}
}

func TestMapNavidromeErrorAuthCodesAndFallback(t *testing.T) {
	f := setup(t)
	authFailed := `{"error":{"code":"navidrome_auth_failed","message":"Navidrome 凭据无效，请重新绑定"}}`
	for _, code := range []string{"40", "42"} {
		rec := f.request(t, http.MethodGet, "/mapped/"+code, "")
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("%s status = %d, want 502", code, rec.Code)
		}
		if got := rec.Body.String(); got != authFailed {
			t.Fatalf("%s body = %q, want %q", code, got, authFailed)
		}
	}

	const fallback = `{"error":{"code":"navidrome_error","message":"Navidrome 请求失败"}}`
	for _, code := range []string{"0", "10", "41", "60", "71", "999"} {
		rec := f.request(t, http.MethodGet, "/mapped/"+code, "")
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("%s status = %d, want 502", code, rec.Code)
		}
		if got := rec.Body.String(); got != fallback {
			t.Fatalf("%s body = %q, want %q", code, got, fallback)
		}
		if strings.Contains(rec.Body.String(), "upstream secret detail") {
			t.Fatalf("%s body leaked upstream detail", code)
		}
	}
}

func TestRequireAdminAndContextAccessors(t *testing.T) {
	f := setup(t)
	member, memberCookie := f.createUserWithSession(t)
	admin, err := f.users.Create(users.CreateInput{
		Username:     "root",
		DisplayName:  "Root",
		PasswordHash: "h",
		Role:         users.RoleAdmin,
	})
	if err != nil {
		t.Fatalf("users.Create admin: %v", err)
	}
	adminToken, _, err := f.sessions.Create(admin.ID, 3600)
	if err != nil {
		t.Fatalf("sessions.Create admin: %v", err)
	}
	adminCookie := auth.SessionCookieName + "=" + adminToken

	handler := auth.RequireAuth(f.users, f.sessions)(auth.RequireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := auth.UserFromContext(r.Context())
		if !ok {
			t.Error("user missing from context")
		}
		token := auth.TokenFromContext(r.Context())
		if token == "" {
			t.Error("token missing from context")
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"id": user.ID, "role": user.Role})
	})))

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/admin", nil)
	req.Header.Set("Cookie", memberCookie)
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("member status = %d, want 403", rec.Code)
	}
	const forbidden = `{"error":{"code":"forbidden","message":"无权限执行此操作"}}`
	if got := rec.Body.String(); got != forbidden {
		t.Fatalf("member body = %q", got)
	}

	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin", nil)
	req.Header.Set("Cookie", adminCookie)
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin status = %d, want 200", rec.Code)
	}
	if strings.Contains(rec.Body.String(), strconv.FormatInt(member.ID, 10)) {
		t.Fatal("unexpected member id in admin response")
	}
}

func TestCORSAndOriginGuard(t *testing.T) {
	f := setup(t)
	handler := auth.CORS(f.cfg)(auth.OriginGuard(f.cfg)(f.mux))
	allowedOrigin := "http://localhost:5173"

	// Allowed preflight returns 204 with CORS headers.
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodOptions, "/api/health", nil)
	req.Header.Set("Origin", allowedOrigin)
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("preflight status = %d, want 204", rec.Code)
	}
	wantHeaders := map[string]string{
		"Access-Control-Allow-Origin":      allowedOrigin,
		"Access-Control-Allow-Credentials": "true",
		"Access-Control-Expose-Headers":    "Content-Range, Accept-Ranges, Retry-After",
		"Access-Control-Allow-Methods":     "GET, POST, PUT, PATCH, DELETE, OPTIONS",
		"Access-Control-Allow-Headers":     "Content-Type, Authorization, X-Session-Token, Range, If-Range",
		"Access-Control-Max-Age":           "600",
		"Vary":                             "Origin",
	}
	for name, want := range wantHeaders {
		if got := rec.Header().Get(name); got != want {
			t.Fatalf("%s = %q, want %q", name, got, want)
		}
	}
	if rec.Body.Len() != 0 {
		t.Fatalf("preflight body = %q, want empty", rec.Body.String())
	}

	// Non-allowed preflight falls through without CORS headers.
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodOptions, "/api/health", nil)
	req.Header.Set("Origin", "https://evil.example")
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("disallowed preflight status = %d, want 404", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("disallowed preflight ACAO = %q, want empty", got)
	}

	// Non-/api/ paths are untouched.
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodOptions, "/other", nil)
	req.Header.Set("Origin", allowedOrigin)
	handler.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("CORS headers applied outside /api/")
	}

	// Unsafe request with disallowed Origin is rejected.
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/health", nil)
	req.Header.Set("Origin", "https://evil.example")
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("bad origin status = %d, want 403", rec.Code)
	}
	const want = `{"error":{"code":"origin_not_allowed","message":"请求来源不被允许"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("bad origin body = %q, want %q", got, want)
	}

	// Unsafe request with allowed Origin and missing Origin both pass.
	for _, origin := range []string{allowedOrigin, ""} {
		rec = httptest.NewRecorder()
		req = httptest.NewRequest(http.MethodPost, "/api/health", nil)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("origin %q status = %d, want 404 from mux", origin, rec.Code)
		}
	}

	// Safe method with disallowed Origin passes.
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.Header.Set("Origin", "https://evil.example")
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET bad origin status = %d, want 404 from mux", rec.Code)
	}
}
