package routes_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func createMemberViaAdmin(t *testing.T, h http.Handler, cookie, username, password string) map[string]any {
	t.Helper()
	body := `{"username":` + quoteJSON(username) + `,"password":` + quoteJSON(password) + `}`
	res := doRequest(t, h, http.MethodPost, "/api/admin/users", body, map[string]string{"Cookie": cookie})
	if res.Code != http.StatusCreated {
		t.Fatalf("create member status = %d, want 201; body = %s", res.Code, res.Body.String())
	}
	decoded := decodeJSON(t, res)
	user, ok := decoded["user"].(map[string]any)
	if !ok {
		t.Fatalf("create member body = %v", decoded)
	}
	return user
}

func errorCode(t *testing.T, body map[string]any) string {
	t.Helper()
	errBody, ok := body["error"].(map[string]any)
	if !ok {
		t.Fatalf("missing error object: %v", body)
	}
	code, _ := errBody["code"].(string)
	return code
}

func errorMessage(t *testing.T, body map[string]any) string {
	t.Helper()
	errBody, ok := body["error"].(map[string]any)
	if !ok {
		t.Fatalf("missing error object: %v", body)
	}
	message, _ := errBody["message"].(string)
	return message
}

func TestAdminRequiresAuthentication(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)

	listRes := doRequest(t, app.Handler, http.MethodGet, "/api/admin/users", "", nil)
	if listRes.Code != http.StatusUnauthorized {
		t.Fatalf("list status = %d, want 401", listRes.Code)
	}
	if code := errorCode(t, decodeJSON(t, listRes)); code != "unauthenticated" {
		t.Fatalf("list error code = %q", code)
	}

	createRes := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users",
		`{"username":"xiaoman","password":"member-pass-1"}`, nil)
	if createRes.Code != http.StatusUnauthorized {
		t.Fatalf("create status = %d, want 401", createRes.Code)
	}

	patchRes := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/1",
		`{"displayName":"新名字"}`, nil)
	if patchRes.Code != http.StatusUnauthorized {
		t.Fatalf("patch status = %d, want 401", patchRes.Code)
	}
}

func TestAdminForbidsMembers(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")

	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")

	listRes := doRequest(t, app.Handler, http.MethodGet, "/api/admin/users", "",
		map[string]string{"Cookie": memberCookie})
	if listRes.Code != http.StatusForbidden {
		t.Fatalf("list status = %d, want 403", listRes.Code)
	}
	if code := errorCode(t, decodeJSON(t, listRes)); code != "forbidden" {
		t.Fatalf("list error code = %q", code)
	}

	createRes := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users",
		`{"username":"momo","password":"member-pass-2"}`,
		map[string]string{"Cookie": memberCookie})
	if createRes.Code != http.StatusForbidden {
		t.Fatalf("create status = %d, want 403", createRes.Code)
	}
	if code := errorCode(t, decodeJSON(t, createRes)); code != "forbidden" {
		t.Fatalf("create error code = %q", code)
	}

	patchRes := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/1",
		`{"active":false}`, map[string]string{"Cookie": memberCookie})
	if patchRes.Code != http.StatusForbidden {
		t.Fatalf("patch status = %d, want 403", patchRes.Code)
	}
}

func TestAdminCreateMemberHidesSecrets(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users",
		`{"username":"xiaoman","password":"member-pass-1"}`,
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201; body = %s", res.Code, res.Body.String())
	}
	raw := res.Body.String()
	for _, forbidden := range []string{"member-pass-1", "passwordHash", "password_hash", "navidromeApiKeyEnc"} {
		if strings.Contains(raw, forbidden) {
			t.Fatalf("create response contains %q: %s", forbidden, raw)
		}
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["username"] != "xiaoman" || user["displayName"] != "xiaoman" ||
		user["role"] != "member" || user["active"] != true {
		t.Fatalf("user = %v", user)
	}

	listRes := doRequest(t, app.Handler, http.MethodGet, "/api/admin/users", "",
		map[string]string{"Cookie": cookie})
	if listRes.Code != http.StatusOK {
		t.Fatalf("list status = %d, want 200", listRes.Code)
	}
	listRaw := listRes.Body.String()
	for _, forbidden := range []string{"member-pass-1", "passwordHash", "admin-pass-1"} {
		if strings.Contains(listRaw, forbidden) {
			t.Fatalf("list response contains %q: %s", forbidden, listRaw)
		}
	}
	listBody := decodeJSON(t, listRes)
	list, ok := listBody["users"].([]any)
	if !ok || len(list) != 2 {
		t.Fatalf("users = %v, want 2 entries", listBody["users"])
	}
	found := false
	for _, item := range list {
		u, _ := item.(map[string]any)
		if u["username"] == "xiaoman" && u["displayName"] == "xiaoman" &&
			u["role"] == "member" && u["active"] == true {
			found = true
		}
	}
	if !found {
		t.Fatalf("created member not found in list: %v", list)
	}
}

func TestAdminCreateMemberCustomDisplayNameAndRoleFixed(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users",
		`{"username":"  xiaoman  ","displayName":"  小满  ","password":"member-pass-1","role":"admin"}`,
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["username"] != "xiaoman" || user["displayName"] != "小满" || user["role"] != "member" {
		t.Fatalf("user = %v", user)
	}
}

func TestAdminCreateDuplicateUsernameReturns409(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	createMemberViaAdmin(t, app.Handler, cookie, "xiaoman", "member-pass-1")

	for _, username := range []string{"xiaoman", "XiaoMan"} {
		body := `{"username":` + quoteJSON(username) + `,"password":"member-pass-2"}`
		res := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users", body,
			map[string]string{"Cookie": cookie})
		if res.Code != http.StatusConflict {
			t.Fatalf("username %q: status = %d, want 409; body = %s", username, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "username_taken" {
			t.Fatalf("username %q: error code = %q", username, code)
		}
		if message := errorMessage(t, decoded); message != "用户名已被占用" {
			t.Fatalf("username %q: message = %q", username, message)
		}
	}
}

func TestAdminCreateValidation(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	cases := []struct {
		body    string
		message string
	}{
		{`{"username":"   ","password":"member-pass-1"}`, "用户名不能为空"},
		{`{"username":123,"password":"member-pass-1"}`, "用户名不能为空"},
		{`{"password":"member-pass-1"}`, "用户名不能为空"},
		{`{"username":"xiaoman","displayName":"   ","password":"member-pass-1"}`, "显示名长度需为 1–40 个字符"},
		{`{"username":"xiaoman","displayName":"` + strings.Repeat("a", 41) + `","password":"member-pass-1"}`, "显示名长度需为 1–40 个字符"},
		{`{"username":"xiaoman","displayName":123,"password":"member-pass-1"}`, "显示名格式不正确"},
		{`{"username":"xiaoman","password":"short"}`, "密码长度至少为 8 个字符"},
		{`{"username":"xiaoman","password":"` + strings.Repeat("a", 129) + `"}`, "密码长度不能超过 128 个字符"},
		{`{"username":"xiaoman","password":12345678}`, "密码格式不正确"},
		{`{"username":"xiaoman"}`, "密码格式不正确"},
		{`{"username":"xiaoman","password":null}`, "密码格式不正确"},
		{`{bad`, "请求参数不合法"},
		{`[]`, "请求参数不合法"},
		{`null`, "请求参数不合法"},
	}
	for _, tc := range cases {
		res := doRequest(t, app.Handler, http.MethodPost, "/api/admin/users", tc.body,
			map[string]string{"Cookie": cookie})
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
}

func TestAdminDisableMemberRevokesSessions(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	meRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if meRes.Code != http.StatusOK {
		t.Fatalf("member /api/me status = %d, want 200", meRes.Code)
	}

	patchBody := `{"active":false}`
	res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+itoa(id), patchBody,
		map[string]string{"Cookie": adminCookie})
	if res.Code != http.StatusOK {
		t.Fatalf("patch status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), "passwordHash") {
		t.Fatalf("patch response leaks passwordHash: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["id"] != float64(id) || user["active"] != false {
		t.Fatalf("patched user = %v", user)
	}

	meAfter := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if meAfter.Code != http.StatusUnauthorized {
		t.Fatalf("member /api/me after disable status = %d, want 401", meAfter.Code)
	}
	if code := errorCode(t, decodeJSON(t, meAfter)); code != "unauthenticated" {
		t.Fatalf("error code = %q", code)
	}

	_, reloginRes, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	if reloginRes.Code != http.StatusUnauthorized {
		t.Fatalf("relogin status = %d, want 401", reloginRes.Code)
	}
}

func TestAdminPasswordResetRevokesSessions(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	meRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if meRes.Code != http.StatusOK {
		t.Fatalf("member /api/me status = %d, want 200", meRes.Code)
	}

	res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+itoa(id),
		`{"password":"new-member-pass-1"}`,
		map[string]string{"Cookie": adminCookie})
	if res.Code != http.StatusOK {
		t.Fatalf("patch status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), "new-member-pass-1") || strings.Contains(res.Body.String(), "passwordHash") {
		t.Fatalf("patch response leaks password: %s", res.Body.String())
	}

	meAfter := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if meAfter.Code != http.StatusUnauthorized {
		t.Fatalf("member /api/me after reset status = %d, want 401", meAfter.Code)
	}

	_, oldLogin, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	if oldLogin.Code != http.StatusUnauthorized {
		t.Fatalf("old password login status = %d, want 401", oldLogin.Code)
	}
	_, newLogin, _ := testutil.Login(t, app.Handler, "xiaoman", "new-member-pass-1")
	if newLogin.Code != http.StatusOK {
		t.Fatalf("new password login status = %d, want 200", newLogin.Code)
	}
}

func TestAdminPatchDisplayName(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))

	res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+itoa(id),
		`{"displayName":"  小满同学  "}`, map[string]string{"Cookie": adminCookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["id"] != float64(id) || user["username"] != "xiaoman" ||
		user["displayName"] != "小满同学" || user["role"] != "member" || user["active"] != true {
		t.Fatalf("user = %v", user)
	}
}

func TestAdminCannotDisableSelf(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, login := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	user, _ := login["user"].(map[string]any)
	adminID := int64(user["id"].(float64))

	res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+itoa(adminID),
		`{"active":false}`, map[string]string{"Cookie": cookie})
	if res.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body = %s", res.Code, res.Body.String())
	}
	decoded := decodeJSON(t, res)
	if code := errorCode(t, decoded); code != "cannot_disable_self" {
		t.Fatalf("error code = %q", code)
	}
	if message := errorMessage(t, decoded); message != "不能停用自己的账号" {
		t.Fatalf("message = %q", message)
	}

	meRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": cookie})
	if meRes.Code != http.StatusOK {
		t.Fatalf("admin /api/me status = %d, want 200", meRes.Code)
	}
}

func TestAdminPatchNotFound(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	for _, id := range []string{"9999", "abc", "0", "-1"} {
		res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+id,
			`{"displayName":"新名字"}`, map[string]string{"Cookie": cookie})
		if res.Code != http.StatusNotFound {
			t.Fatalf("id %q: status = %d, want 404; body = %s", id, res.Code, res.Body.String())
		}
		decoded := decodeJSON(t, res)
		if code := errorCode(t, decoded); code != "user_not_found" {
			t.Fatalf("id %q: error code = %q", id, code)
		}
		if message := errorMessage(t, decoded); message != "用户不存在" {
			t.Fatalf("id %q: message = %q", id, message)
		}
	}
}

func TestAdminPatchValidation(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	created := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	id := int64(created["id"].(float64))
	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")

	cases := []struct {
		body    string
		message string
	}{
		{`{}`, "请求参数不合法"},
		{`{"displayName":"   "}`, "显示名长度需为 1–40 个字符"},
		{`{"displayName":"` + strings.Repeat("a", 41) + `"}`, "显示名长度需为 1–40 个字符"},
		{`{"displayName":123}`, "显示名格式不正确"},
		{`{"active":"false"}`, "启用状态格式不正确"},
		{`{"active":0}`, "启用状态格式不正确"},
		{`{"password":"short"}`, "密码长度至少为 8 个字符"},
		{`{"password":"` + strings.Repeat("a", 129) + `"}`, "密码长度不能超过 128 个字符"},
		{`{"password":null}`, "密码格式不正确"},
		{`not-json`, "请求参数不合法"},
		{`[]`, "请求参数不合法"},
	}
	for _, tc := range cases {
		res := doRequest(t, app.Handler, http.MethodPatch, "/api/admin/users/"+itoa(id), tc.body,
			map[string]string{"Cookie": adminCookie})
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

	// Validation failures must not revoke the member's existing session.
	meRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if meRes.Code != http.StatusOK {
		t.Fatalf("member /api/me after invalid patches status = %d, want 200", meRes.Code)
	}
}

func TestAdminSubpathRequiresAdminAndReturnsJSON404(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)

	unauth := doRequest(t, app.Handler, http.MethodGet, "/api/admin/anything", "", nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("unauth subpath status = %d, want 401", unauth.Code)
	}

	adminCookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	memberCookie, _, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")

	forbidden := doRequest(t, app.Handler, http.MethodGet, "/api/admin/anything", "",
		map[string]string{"Cookie": memberCookie})
	if forbidden.Code != http.StatusForbidden {
		t.Fatalf("member subpath status = %d, want 403", forbidden.Code)
	}

	notFound := doRequest(t, app.Handler, http.MethodGet, "/api/admin/anything", "",
		map[string]string{"Cookie": adminCookie})
	if notFound.Code != http.StatusNotFound {
		t.Fatalf("admin subpath status = %d, want 404", notFound.Code)
	}
	decoded := decodeJSON(t, notFound)
	if code := errorCode(t, decoded); code != "not_found" {
		t.Fatalf("error code = %q", code)
	}
	if message := errorMessage(t, decoded); message != "接口不存在" {
		t.Fatalf("message = %q", message)
	}
}

func itoa(n int64) string {
	return strconv.FormatInt(n, 10)
}
