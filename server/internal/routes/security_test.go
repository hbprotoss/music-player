package routes_test

import (
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/hbprotoss/music-player/server/internal/app"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func TestRateLimitBlocksSixthAttemptWithRetryAfter(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.TrustProxy = true }, nil)
	for i := 0; i < 5; i++ {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong"),
			map[string]string{"X-Forwarded-For": "203.0.113.9"})
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d, want 401", i, res.Code)
		}
	}
	blocked := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"X-Forwarded-For": "203.0.113.9"})
	if blocked.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", blocked.Code)
	}
	retryAfter := blocked.Header().Get("Retry-After")
	if retryAfter == "" {
		t.Fatal("Retry-After missing")
	}
	seconds, err := strconv.Atoi(retryAfter)
	if err != nil || seconds < 1 {
		t.Fatalf("Retry-After = %q, want positive integer", retryAfter)
	}
	body := decodeJSON(t, blocked)
	errBody, _ := body["error"].(map[string]any)
	if errBody["code"] != "rate_limited" || errBody["message"] != "登录尝试过于频繁，请稍后再试" {
		t.Fatalf("error = %v", body)
	}
}

func TestSuccessfulLoginResetsRateLimitCount(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.TrustProxy = true }, nil)
	fail := func() int {
		return doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong"),
			map[string]string{"X-Forwarded-For": "203.0.113.10"}).Code
	}
	for i := 0; i < 4; i++ {
		if status := fail(); status != http.StatusUnauthorized {
			t.Fatalf("failure %d status = %d, want 401", i, status)
		}
	}
	success := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"X-Forwarded-For": "203.0.113.10"})
	if success.Code != http.StatusOK {
		t.Fatalf("success status = %d, want 200", success.Code)
	}
	for i := 0; i < 5; i++ {
		if status := fail(); status != http.StatusUnauthorized {
			t.Fatalf("post-reset failure %d status = %d, want 401", i, status)
		}
	}
	if status := fail(); status != http.StatusTooManyRequests {
		t.Fatalf("limited status = %d, want 429", status)
	}
}

func TestRateLimitKeyUsesLowercasedTrimmedUsernameAndFirstForwardedFor(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.TrustProxy = true }, nil)
	attempt := func(xff, username string) int {
		return doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody(username, "wrong"),
			map[string]string{"X-Forwarded-For": xff}).Code
	}
	for i := 0; i < 5; i++ {
		if status := attempt("198.51.100.1, 10.0.0.1", " Admin "); status != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d, want 401", i, status)
		}
	}
	if status := attempt("198.51.100.1", "admin"); status != http.StatusTooManyRequests {
		t.Fatalf("same key status = %d, want 429", status)
	}
	if status := attempt("198.51.100.2", "admin"); status != http.StatusUnauthorized {
		t.Fatalf("other IP status = %d, want 401", status)
	}
}

func TestTrustProxyFalseIgnoresForwardedFor(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.TrustProxy = false }, nil)
	for i := 0; i < 5; i++ {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong"),
			map[string]string{"X-Forwarded-For": "203.0.113." + strconv.Itoa(i)})
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status = %d, want 401", i, res.Code)
		}
	}
	blocked := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"X-Forwarded-For": "198.51.100.200"})
	if blocked.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", blocked.Code)
	}
}

func TestOriginGuardRejectsDisallowedOrigin(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"Origin": "https://evil.example"})
	if res.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", res.Code)
	}
	const want = `{"error":{"code":"origin_not_allowed","message":"请求来源不被允许"}}`
	if res.Body.String() != want {
		t.Fatalf("body = %q, want %q", res.Body.String(), want)
	}
}

func TestOriginGuardAllowsWhitelistedAndMissingOrigin(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	allowed := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"Origin": "http://localhost:5173"})
	if allowed.Code != http.StatusOK {
		t.Fatalf("allowed origin status = %d, want 200", allowed.Code)
	}
	missing := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"), nil)
	if missing.Code != http.StatusOK {
		t.Fatalf("missing origin status = %d, want 200", missing.Code)
	}
}

func TestOriginGuardIgnoresGetRequests(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodGet, "/api/health", "",
		map[string]string{"Origin": "https://evil.example"})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.Code)
	}
}

func TestOriginGuardChecksPutPatchDelete(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	for _, method := range []string{http.MethodPut, http.MethodPatch, http.MethodDelete} {
		res := doRequest(t, app.Handler, method, "/api/me", "",
			map[string]string{"Origin": "https://evil.example"})
		if res.Code != http.StatusForbidden {
			t.Fatalf("%s status = %d, want 403", method, res.Code)
		}
		body := decodeJSON(t, res)
		errBody, _ := body["error"].(map[string]any)
		if errBody["code"] != "origin_not_allowed" {
			t.Fatalf("%s error = %v", method, body)
		}
	}
}

func TestRateLimitedRequestDoesNotVerifyPasswordOrSetCookie(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.TrustProxy = true }, nil)
	for i := 0; i < 5; i++ {
		doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong"),
			map[string]string{"X-Forwarded-For": "203.0.113.20"})
	}
	blocked := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"X-Forwarded-For": "203.0.113.20"})
	if blocked.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", blocked.Code)
	}
	if blocked.Header().Get("Set-Cookie") != "" {
		t.Fatalf("blocked response set cookie: %q", blocked.Header().Get("Set-Cookie"))
	}
}

func TestFailedLoginSleepsConfiguredDelayAndSuccessDoesNot(t *testing.T) {
	cfg, err := config.Load(map[string]string{
		"SESSION_SECRET": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
		"NAVIDROME_URL":  "https://music.example.com",
		"ADMIN_USERNAME": "admin",
		"ADMIN_PASSWORD": "admin-pass-1",
	})
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	cfg.CookieSecure = false
	cfg.LoginFailureDelayMs = 300
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	var sleeps []time.Duration
	application, err := app.New(app.Deps{
		Config: cfg,
		DB:     database,
		Sleep: func(d time.Duration) {
			sleeps = append(sleeps, d)
		},
	})
	if err != nil {
		t.Fatalf("app.New: %v", err)
	}
	fail := doRequest(t, application.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "wrong"), nil)
	if fail.Code != http.StatusUnauthorized {
		t.Fatalf("fail status = %d, want 401", fail.Code)
	}
	if len(sleeps) != 1 || sleeps[0] != 300*time.Millisecond {
		t.Fatalf("sleeps = %v, want [300ms]", sleeps)
	}
	success := doRequest(t, application.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"), nil)
	if success.Code != http.StatusOK {
		t.Fatalf("success status = %d, want 200", success.Code)
	}
	if len(sleeps) != 1 {
		t.Fatalf("successful login slept: %v", sleeps)
	}
}
