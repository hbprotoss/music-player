package routes_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func doRequest(t *testing.T, h http.Handler, method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var req *http.Request
	if body == "" {
		req = httptest.NewRequest(method, path, nil)
	} else {
		req = httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func sessionCookie(rec *httptest.ResponseRecorder) string {
	for _, c := range rec.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			return auth.SessionCookieName + "=" + c.Value
		}
	}
	return ""
}

func decodeJSON(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	body := map[string]any{}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode JSON %q: %v", rec.Body.String(), err)
	}
	return body
}

func loginBody(username, password string) string {
	return `{"username":` + quoteJSON(username) + `,"password":` + quoteJSON(password) + `}`
}

func quoteJSON(s string) string {
	data, _ := json.Marshal(s)
	return string(data)
}

func TestLoginSetsHttpOnlyLaxCookieAndRememberMaxAge(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		`{"username":"admin","password":"admin-pass-1","remember":true}`, nil)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	cookie := res.Header().Get("Set-Cookie")
	for _, want := range []string{"shiyin_session=", "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=2592000"} {
		if !strings.Contains(cookie, want) {
			t.Fatalf("Set-Cookie %q missing %q", cookie, want)
		}
	}
	if strings.Contains(res.Body.String(), "password") {
		t.Fatalf("response body leaks password: %s", res.Body.String())
	}
}

func TestLoginWithoutRememberOmitsMaxAge(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		`{"username":"admin","password":"admin-pass-1"}`, nil)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.Code)
	}
	cookie := res.Header().Get("Set-Cookie")
	for _, want := range []string{"shiyin_session=", "HttpOnly", "SameSite=Lax", "Path=/"} {
		if !strings.Contains(cookie, want) {
			t.Fatalf("Set-Cookie %q missing %q", cookie, want)
		}
	}
	if strings.Contains(cookie, "Max-Age") {
		t.Fatalf("Set-Cookie %q must not include Max-Age", cookie)
	}
}

func TestLoginCookieSecureFlag(t *testing.T) {
	app := testutil.MakeTestApp(t, func(cfg *config.Config) { cfg.CookieSecure = true }, nil)
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		`{"username":"admin","password":"admin-pass-1"}`, nil)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", res.Code)
	}
	if !strings.Contains(res.Header().Get("Set-Cookie"), "Secure") {
		t.Fatalf("Set-Cookie %q missing Secure", res.Header().Get("Set-Cookie"))
	}
}

func TestLoginWrongPasswordAndMissingUserReturnSame401(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	wrong := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "wrong-password"), nil)
	missing := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("nobody", "wrong-password"), nil)
	if wrong.Code != http.StatusUnauthorized || missing.Code != http.StatusUnauthorized {
		t.Fatalf("statuses = %d, %d; want 401, 401", wrong.Code, missing.Code)
	}
	const want = `{"error":{"code":"invalid_credentials","message":"用户名或密码错误"}}`
	if wrong.Body.String() != want {
		t.Fatalf("wrong body = %q, want %q", wrong.Body.String(), want)
	}
	if missing.Body.String() != want {
		t.Fatalf("missing body = %q, want %q", missing.Body.String(), want)
	}
}

func TestSessionRequiresAuth(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", nil)
	if res.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.Code)
	}
	body := decodeJSON(t, res)
	errBody, _ := body["error"].(map[string]any)
	if errBody["code"] != "unauthenticated" {
		t.Fatalf("error = %v, want code unauthenticated", body)
	}
}

func TestLoginThenSessionReturnsCurrentUser(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, loginRes, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if loginRes.Code != http.StatusOK {
		t.Fatalf("login status = %d, want 200", loginRes.Code)
	}
	res := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["username"] != "admin" || user["role"] != "admin" {
		t.Fatalf("user = %v", user)
	}
	if strings.Contains(res.Body.String(), "password") {
		t.Fatalf("response body leaks password: %s", res.Body.String())
	}
}

func TestLogoutInvalidatesSessionCookie(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	logout := doRequest(t, app.Handler, http.MethodPost, "/api/auth/logout", "", map[string]string{"Cookie": cookie})
	if logout.Code != http.StatusNoContent {
		t.Fatalf("logout status = %d, want 204", logout.Code)
	}
	after := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", map[string]string{"Cookie": cookie})
	if after.Code != http.StatusUnauthorized {
		t.Fatalf("session after logout status = %d, want 401", after.Code)
	}
}

func TestLogoutWithoutCookieReturns204(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/logout", "", nil)
	if res.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204", res.Code)
	}
}

func TestDisabledUserCannotLogin(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	if _, err := app.DB.Exec("UPDATE users SET active = 0 WHERE username = ?", "admin"); err != nil {
		t.Fatalf("update active: %v", err)
	}
	res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"), nil)
	if res.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", res.Code)
	}
	const want = `{"error":{"code":"invalid_credentials","message":"用户名或密码错误"}}`
	if res.Body.String() != want {
		t.Fatalf("body = %q, want %q", res.Body.String(), want)
	}
}

func TestLoginInvalidRequestBodies(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cases := []string{
		`{"username":"admin"}`,
		`{"username":"admin","password":""}`,
		`{"username":"","password":"admin-pass-1"}`,
		`{"username":"   ","password":"admin-pass-1"}`,
		`{"username":"admin","password":"admin-pass-1","remember":"yes"}`,
		`{"username":"admin","password":"admin-pass-1","remember":null}`,
		`{bad json`,
		`[]`,
		`null`,
		`"string"`,
	}
	for _, body := range cases {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login", body, nil)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("body %q: status = %d, want 400", body, res.Code)
		}
		decoded := decodeJSON(t, res)
		errBody, _ := decoded["error"].(map[string]any)
		if errBody["code"] != "invalid_request" || errBody["message"] != "请求参数不合法" {
			t.Fatalf("body %q: error = %v", body, decoded)
		}
	}
}

func TestConcurrentWrongPasswordsAllowOnlyFive(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	const total = 6
	results := make([]*httptest.ResponseRecorder, total)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func(index int) {
			defer wg.Done()
			<-start
			results[index] = doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
				loginBody("admin", "wrong-password"), nil)
		}(i)
	}
	close(start)
	wg.Wait()

	counts := map[int]int{}
	for _, res := range results {
		counts[res.Code]++
		if res.Code == http.StatusTooManyRequests && res.Header().Get("Retry-After") == "" {
			t.Fatal("429 response missing Retry-After")
		}
	}
	if counts[http.StatusUnauthorized] != 5 || counts[http.StatusTooManyRequests] != 1 || counts[http.StatusOK] != 0 {
		t.Fatalf("status counts = %v, want 5x401 and 1x429", counts)
	}
}

func TestSuccessfulLoginResetsFailureCount(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	for i := 0; i < 4; i++ {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong-password"), nil)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("failure %d status = %d, want 401", i, res.Code)
		}
	}
	ok := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "admin-pass-1"), nil)
	if ok.Code != http.StatusOK {
		t.Fatalf("success status = %d, want 200", ok.Code)
	}
	for i := 0; i < 5; i++ {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
			loginBody("admin", "wrong-password"), nil)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("post-reset failure %d status = %d, want 401", i, res.Code)
		}
	}
	limited := doRequest(t, app.Handler, http.MethodPost, "/api/auth/login",
		loginBody("admin", "wrong-password"), nil)
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("limited status = %d, want 429", limited.Code)
	}
}
