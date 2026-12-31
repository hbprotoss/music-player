package routes_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func loginWithToken(t *testing.T, h http.Handler) (int, string, string) {
	t.Helper()
	res := doRequest(t, h, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"),
		map[string]string{"X-Session-Token": "1"})
	body := struct {
		User  map[string]any `json:"user"`
		Token string         `json:"token"`
	}{}
	if err := json.Unmarshal(res.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode login body %q: %v", res.Body.String(), err)
	}
	return res.Code, body.Token, res.Body.String()
}

func TestLoginReturnsTokenOnlyWhenRequested(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	status, token, raw := loginWithToken(t, app.Handler)
	if status != http.StatusOK {
		t.Fatalf("status = %d, want 200", status)
	}
	if len(token) <= 20 {
		t.Fatalf("token length = %d, want > 20", len(token))
	}
	if strings.Contains(raw, "password") {
		t.Fatalf("login body leaks password: %s", raw)
	}

	web := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"), nil)
	if web.Code != http.StatusOK {
		t.Fatalf("web login status = %d, want 200", web.Code)
	}
	webBody := decodeJSON(t, web)
	if _, ok := webBody["token"]; ok {
		t.Fatalf("web login body contains token: %v", webBody)
	}
}

func TestBearerTokenAuthenticatesProtectedRoutes(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	_, token, _ := loginWithToken(t, app.Handler)
	headers := map[string]string{"Authorization": "Bearer " + token}

	session := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", headers)
	if session.Code != http.StatusOK {
		t.Fatalf("session status = %d, want 200", session.Code)
	}
	body := decodeJSON(t, session)
	user, _ := body["user"].(map[string]any)
	if user["username"] != "admin" {
		t.Fatalf("user = %v", user)
	}

	me := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", headers)
	if me.Code != http.StatusOK {
		t.Fatalf("me status = %d, want 200", me.Code)
	}

	bad := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "",
		map[string]string{"Authorization": "Bearer not-a-real-token"})
	if bad.Code != http.StatusUnauthorized {
		t.Fatalf("bad bearer status = %d, want 401", bad.Code)
	}
}

func TestLogoutRevokesBearerSession(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	_, token, _ := loginWithToken(t, app.Handler)
	headers := map[string]string{"Authorization": "Bearer " + token}
	logout := doRequest(t, app.Handler, http.MethodPost, "/api/auth/logout", "", headers)
	if logout.Code != http.StatusNoContent {
		t.Fatalf("logout status = %d, want 204", logout.Code)
	}
	session := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", headers)
	if session.Code != http.StatusUnauthorized {
		t.Fatalf("session after logout status = %d, want 401", session.Code)
	}
}

func TestQueryTokenAuthenticates(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	_, token, _ := loginWithToken(t, app.Handler)
	res := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session?st="+token, "", nil)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.Code)
	}
	missing := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session?st=bad-token", "", nil)
	if missing.Code != http.StatusUnauthorized {
		t.Fatalf("bad st status = %d, want 401", missing.Code)
	}
}

func TestCORSPreflightForWhitelistedOrigin(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	allowed := doRequest(t, app.Handler, http.MethodOptions, "/api/auth/login", "",
		map[string]string{
			"Origin":                         "http://localhost:5173",
			"Access-Control-Request-Method":  "POST",
			"Access-Control-Request-Headers": "content-type, authorization",
		})
	if allowed.Code != http.StatusNoContent {
		t.Fatalf("preflight status = %d, want 204", allowed.Code)
	}
	if got := allowed.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Fatalf("Access-Control-Allow-Origin = %q", got)
	}
	allowHeaders := allowed.Header().Get("Access-Control-Allow-Headers")
	if !strings.Contains(allowHeaders, "Authorization") || !strings.Contains(allowHeaders, "X-Session-Token") {
		t.Fatalf("Access-Control-Allow-Headers = %q", allowHeaders)
	}

	denied := doRequest(t, app.Handler, http.MethodOptions, "/api/auth/login", "",
		map[string]string{"Origin": "https://evil.example.com"})
	if denied.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("denied preflight echoed origin: %q", denied.Header().Get("Access-Control-Allow-Origin"))
	}
	if denied.Code != http.StatusNotFound {
		t.Fatalf("denied preflight status = %d, want 404", denied.Code)
	}
}

func TestCORSHeadersOnWhitelistedOriginAndWriteBlockedForEvilOrigin(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	_, token, _ := loginWithToken(t, app.Handler)
	res := doRequest(t, app.Handler, http.MethodPut, "/api/me",
		`{"displayName":"拾音用户"}`,
		map[string]string{
			"Authorization": "Bearer " + token,
			"Origin":        "http://localhost:5173",
		})
	if res.Code != http.StatusOK {
		t.Fatalf("PUT status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if got := res.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:5173" {
		t.Fatalf("Access-Control-Allow-Origin = %q", got)
	}
	if !strings.Contains(res.Header().Get("Vary"), "Origin") {
		t.Fatalf("Vary = %q, want Origin", res.Header().Get("Vary"))
	}

	blocked := doRequest(t, app.Handler, http.MethodPost, "/api/auth/logout", "",
		map[string]string{
			"Authorization": "Bearer " + token,
			"Origin":        "https://evil.example.com",
		})
	if blocked.Code != http.StatusForbidden {
		t.Fatalf("evil origin logout status = %d, want 403", blocked.Code)
	}
}
