package routes_test

import (
	"database/sql"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/testutil"
)

type pingServer struct {
	srv     *httptest.Server
	hits    atomic.Int32
	mu      sync.Mutex
	paths   []string
	apiKeys []string
	hasU    []bool
}

func newPingServer(t *testing.T, response func(w http.ResponseWriter)) *pingServer {
	t.Helper()
	p := &pingServer{}
	p.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p.hits.Add(1)
		p.mu.Lock()
		p.paths = append(p.paths, r.URL.Path)
		p.apiKeys = append(p.apiKeys, r.URL.Query().Get("apiKey"))
		p.hasU = append(p.hasU, r.URL.Query().Has("u"))
		p.mu.Unlock()
		if response != nil {
			response(w)
			return
		}
		writeOKPing(w)
	}))
	t.Cleanup(p.srv.Close)
	return p
}

func writeOKPing(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"subsonic-response":{"status":"ok"}}`)
}

func writeFailedPing(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong username or password"}}}`)
}

func (p *pingServer) app(t *testing.T) *testutil.TestApp {
	t.Helper()
	return testutil.MakeTestApp(t, func(cfg *config.Config) {
		cfg.NavidromeURL = p.srv.URL
	}, p.srv.Client())
}

func bindNavidrome(t *testing.T, h http.Handler, cookie string, id string, body string) *httptest.ResponseRecorder {
	t.Helper()
	return doRequest(t, h, http.MethodPut, "/api/admin/users/"+id+"/navidrome", body,
		map[string]string{"Cookie": cookie})
}

func bindingRow(t *testing.T, app *testutil.TestApp, id int64) (sql.NullString, sql.NullString) {
	t.Helper()
	var username, apiKeyEnc sql.NullString
	err := app.DB.QueryRow(
		`SELECT navidrome_username, navidrome_api_key_enc FROM users WHERE id = ?`, id,
	).Scan(&username, &apiKeyEnc)
	if err != nil {
		t.Fatalf("query binding row: %v", err)
	}
	return username, apiKeyEnc
}

func TestNavidromeBindingSuccess(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	res := bindNavidrome(t, app.Handler, cookie, itoa(id),
		`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), "nds_super_secret") {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["hasNavidromeBinding"] != true || user["navidromeUsername"] != "xiaoman" {
		t.Fatalf("user = %v", user)
	}

	if got := p.hits.Load(); got != 1 {
		t.Fatalf("ping hits = %d, want 1", got)
	}
	p.mu.Lock()
	path := p.paths[0]
	apiKey := p.apiKeys[0]
	hasU := p.hasU[0]
	p.mu.Unlock()
	if path != "/rest/ping" {
		t.Fatalf("ping path = %q, want /rest/ping", path)
	}
	if apiKey != "nds_super_secret" {
		t.Fatalf("ping apiKey = %q", apiKey)
	}
	if hasU {
		t.Fatal("ping must not send u parameter")
	}

	username, enc := bindingRow(t, app, id)
	if !username.Valid || username.String != "xiaoman" {
		t.Fatalf("stored navidrome_username = %+v", username)
	}
	if !enc.Valid || enc.String == "" {
		t.Fatalf("stored navidrome_api_key_enc = %+v", enc)
	}
	if strings.Contains(enc.String, "nds_super_secret") {
		t.Fatalf("stored encrypted key contains plaintext: %q", enc.String)
	}
	decrypted, err := security.DecryptSecret(enc.String, app.Config.SessionSecret)
	if err != nil {
		t.Fatalf("DecryptSecret: %v", err)
	}
	if decrypted != "nds_super_secret" {
		t.Fatalf("decrypted = %q, want nds_super_secret", decrypted)
	}
}

func TestNavidromeBindingTrimsInput(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	res := bindNavidrome(t, app.Handler, cookie, itoa(id),
		`{"username":"  xiaoman  ","apiKey":"  nds_super_secret  "}`)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	p.mu.Lock()
	apiKey := p.apiKeys[0]
	hasU := p.hasU[0]
	p.mu.Unlock()
	if apiKey != "nds_super_secret" || hasU {
		t.Fatalf("ping apiKey = %q, hasU = %v", apiKey, hasU)
	}
	username, _ := bindingRow(t, app, id)
	if !username.Valid || username.String != "xiaoman" {
		t.Fatalf("stored navidrome_username = %+v", username)
	}
}

func TestNavidromeBindingPingFailedReturns422(t *testing.T) {
	p := newPingServer(t, writeFailedPing)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	res := bindNavidrome(t, app.Handler, cookie, itoa(id),
		`{"username":"xiaoman","apiKey":"nds_bad_key"}`)
	if res.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, want 422; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), "nds_bad_key") {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	if code := errorCode(t, body); code != "navidrome_invalid" {
		t.Fatalf("error code = %q", code)
	}
	if message := errorMessage(t, body); message != "Navidrome 凭据校验失败" {
		t.Fatalf("message = %q", message)
	}
	username, enc := bindingRow(t, app, id)
	if username.Valid || enc.Valid {
		t.Fatalf("binding should not be stored: username = %+v, enc = %+v", username, enc)
	}
}

func TestNavidromeBindingUnreachableReturns502(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeOKPing(w)
	}))
	url := srv.URL
	client := srv.Client()
	srv.Close()

	app := testutil.MakeTestApp(t, func(cfg *config.Config) {
		cfg.NavidromeURL = url
	}, client)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	res := bindNavidrome(t, app.Handler, cookie, itoa(id),
		`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
	if res.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	if code := errorCode(t, body); code != "navidrome_unreachable" {
		t.Fatalf("error code = %q", code)
	}
	if message := errorMessage(t, body); message != "无法连接 Navidrome 服务" {
		t.Fatalf("message = %q", message)
	}
	_, enc := bindingRow(t, app, id)
	if enc.Valid {
		t.Fatalf("binding should not be stored: enc = %+v", enc)
	}
}

func TestNavidromeBindingRejectsBadAPIKey(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	cases := []struct {
		body    string
		message string
	}{
		{`{"username":"xiaoman","apiKey":"plain_secret"}`, "API key 必须以 nds_ 开头"},
		{`{"username":"xiaoman","apiKey":"nds_"}`, "API key 必须以 nds_ 开头"},
		{`{"username":"xiaoman","apiKey":123}`, "API key 格式不正确"},
		{`{"username":"xiaoman"}`, "API key 格式不正确"},
	}
	for _, tc := range cases {
		res := bindNavidrome(t, app.Handler, cookie, itoa(id), tc.body)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("body %q: status = %d, want 400; body = %s", tc.body, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "invalid_request" {
			t.Fatalf("body %q: error code = %q", tc.body, code)
		}
		if message := errorMessage(t, decoded); message != tc.message {
			t.Fatalf("body %q: message = %q, want %q", tc.body, message, tc.message)
		}
	}
	if got := p.hits.Load(); got != 0 {
		t.Fatalf("ping hits = %d, want 0", got)
	}
	_, enc := bindingRow(t, app, id)
	if enc.Valid {
		t.Fatalf("binding should not be stored: enc = %+v", enc)
	}
}

func TestNavidromeBindingRejectsBadUsername(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	cases := []struct {
		body    string
		message string
	}{
		{`{"username":"   ","apiKey":"nds_super_secret"}`, "Navidrome 用户名不能为空"},
		{`{"username":123,"apiKey":"nds_super_secret"}`, "Navidrome 用户名不能为空"},
		{`{"apiKey":"nds_super_secret"}`, "Navidrome 用户名不能为空"},
		{`null`, "请求参数不合法"},
		{`[]`, "请求参数不合法"},
		{`{bad`, "请求参数不合法"},
	}
	for _, tc := range cases {
		res := bindNavidrome(t, app.Handler, cookie, itoa(id), tc.body)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("body %q: status = %d, want 400; body = %s", tc.body, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "invalid_request" {
			t.Fatalf("body %q: error code = %q", tc.body, code)
		}
		if message := errorMessage(t, decoded); message != tc.message {
			t.Fatalf("body %q: message = %q, want %q", tc.body, message, tc.message)
		}
	}
	if got := p.hits.Load(); got != 0 {
		t.Fatalf("ping hits = %d, want 0", got)
	}
}

func TestNavidromeBindingNotFoundDoesNotPing(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	for _, id := range []string{"9999", "0", "abc"} {
		res := bindNavidrome(t, app.Handler, cookie, id,
			`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
		if res.Code != http.StatusNotFound {
			t.Fatalf("id %q: status = %d, want 404; body = %s", id, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "user_not_found" {
			t.Fatalf("id %q: error code = %q", id, code)
		}
	}
	if got := p.hits.Load(); got != 0 {
		t.Fatalf("ping hits = %d, want 0", got)
	}
}

func TestNavidromeBindingDelete(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	bindRes := bindNavidrome(t, app.Handler, cookie, itoa(id),
		`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
	if bindRes.Code != http.StatusOK {
		t.Fatalf("bind status = %d, want 200; body = %s", bindRes.Code, bindRes.Body.String())
	}

	res := doRequest(t, app.Handler, http.MethodDelete, "/api/admin/users/"+itoa(id)+"/navidrome", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("delete status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), "nds_super_secret") {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["hasNavidromeBinding"] != false || user["navidromeUsername"] != nil {
		t.Fatalf("user = %v", user)
	}
	username, enc := bindingRow(t, app, id)
	if username.Valid || enc.Valid {
		t.Fatalf("binding should be cleared: username = %+v, enc = %+v", username, enc)
	}
}

func TestNavidromeBindingDeleteNotFound(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	for _, id := range []string{"9999", "0", "abc"} {
		res := doRequest(t, app.Handler, http.MethodDelete, "/api/admin/users/"+id+"/navidrome", "",
			map[string]string{"Cookie": cookie})
		if res.Code != http.StatusNotFound {
			t.Fatalf("id %q: status = %d, want 404; body = %s", id, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "user_not_found" {
			t.Fatalf("id %q: error code = %q", id, code)
		}
	}
}

func TestNavidromeBindingAuth(t *testing.T) {
	p := newPingServer(t, nil)
	app := p.app(t)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	id := itoa(int64(created["id"].(float64)))
	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")

	unauthPut := bindNavidrome(t, app.Handler, "", id,
		`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
	if unauthPut.Code != http.StatusUnauthorized {
		t.Fatalf("unauth PUT status = %d, want 401", unauthPut.Code)
	}
	if code := errorCode(t, decodeJSON(t, unauthPut)); code != "unauthenticated" {
		t.Fatalf("unauth PUT error code = %q", code)
	}

	unauthDelete := doRequest(t, app.Handler, http.MethodDelete,
		"/api/admin/users/"+id+"/navidrome", "", nil)
	if unauthDelete.Code != http.StatusUnauthorized {
		t.Fatalf("unauth DELETE status = %d, want 401", unauthDelete.Code)
	}

	memberPut := bindNavidrome(t, app.Handler, memberCookie, id,
		`{"username":"xiaoman","apiKey":"nds_super_secret"}`)
	if memberPut.Code != http.StatusForbidden {
		t.Fatalf("member PUT status = %d, want 403", memberPut.Code)
	}
	if code := errorCode(t, decodeJSON(t, memberPut)); code != "forbidden" {
		t.Fatalf("member PUT error code = %q", code)
	}

	memberDelete := doRequest(t, app.Handler, http.MethodDelete,
		"/api/admin/users/"+id+"/navidrome", "",
		map[string]string{"Cookie": memberCookie})
	if memberDelete.Code != http.StatusForbidden {
		t.Fatalf("member DELETE status = %d, want 403", memberDelete.Code)
	}

	if got := p.hits.Load(); got != 0 {
		t.Fatalf("ping hits = %d, want 0", got)
	}
}
