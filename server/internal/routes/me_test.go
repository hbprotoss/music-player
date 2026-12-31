package routes_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/testutil"
	"github.com/hbprotoss/music-player/server/internal/users"
)

func TestGetAndUpdateMe(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	getRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", map[string]string{"Cookie": cookie})
	if getRes.Code != http.StatusOK {
		t.Fatalf("GET status = %d, want 200", getRes.Code)
	}
	getBody := decodeJSON(t, getRes)
	user, _ := getBody["user"].(map[string]any)
	if user["username"] != "admin" {
		t.Fatalf("GET user = %v", user)
	}

	putRes := doRequest(t, app.Handler, http.MethodPut, "/api/me",
		`{"displayName":"小满","avatar":"rose"}`,
		map[string]string{"Cookie": cookie})
	if putRes.Code != http.StatusOK {
		t.Fatalf("PUT status = %d, want 200; body = %s", putRes.Code, putRes.Body.String())
	}
	putBody := decodeJSON(t, putRes)
	updated, _ := putBody["user"].(map[string]any)
	if updated["displayName"] != "小满" || updated["avatar"] != "rose" {
		t.Fatalf("PUT user = %v", updated)
	}

	after := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", map[string]string{"Cookie": cookie})
	afterBody := decodeJSON(t, after)
	afterUser, _ := afterBody["user"].(map[string]any)
	if afterUser["displayName"] != "小满" || afterUser["avatar"] != "rose" {
		t.Fatalf("GET after PUT user = %v", afterUser)
	}
}

func TestUpdateMeRejectsInvalidAvatar(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	res := doRequest(t, app.Handler, http.MethodPut, "/api/me",
		`{"avatar":"unknown"}`, map[string]string{"Cookie": cookie})
	if res.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", res.Code)
	}
	body := decodeJSON(t, res)
	errBody, _ := body["error"].(map[string]any)
	if errBody["code"] != "invalid_request" {
		t.Fatalf("error = %v", body)
	}
}

func TestUpdateMeRejectsInvalidBodies(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	bodies := []string{
		`{"displayName":"   "}`,
		`{"displayName":"` + strings.Repeat("a", 41) + `"}`,
		`{}`,
		`{"displayName":123}`,
		`{"avatar":null}`,
		`{"avatar":123}`,
		`[]`,
		`null`,
		`{bad json`,
	}
	for _, body := range bodies {
		res := doRequest(t, app.Handler, http.MethodPut, "/api/me", body,
			map[string]string{"Cookie": cookie})
		if res.Code != http.StatusBadRequest {
			t.Fatalf("body %q: status = %d, want 400", body, res.Code)
		}
		decoded := decodeJSON(t, res)
		errBody, _ := decoded["error"].(map[string]any)
		if errBody["code"] != "invalid_request" {
			t.Fatalf("body %q: error = %v", body, decoded)
		}
	}
}

func TestMeRequiresAuthIncludingSubpaths(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	getRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", nil)
	if getRes.Code != http.StatusUnauthorized {
		t.Fatalf("GET status = %d, want 401", getRes.Code)
	}
	body := decodeJSON(t, getRes)
	errBody, _ := body["error"].(map[string]any)
	if errBody["code"] != "unauthenticated" {
		t.Fatalf("GET error = %v", body)
	}

	putRes := doRequest(t, app.Handler, http.MethodPut, "/api/me", `{"displayName":"小满"}`, nil)
	if putRes.Code != http.StatusUnauthorized {
		t.Fatalf("PUT status = %d, want 401", putRes.Code)
	}

	subRes := doRequest(t, app.Handler, http.MethodGet, "/api/me/anything", "", nil)
	if subRes.Code != http.StatusUnauthorized {
		t.Fatalf("subpath status = %d, want 401", subRes.Code)
	}
	subBody := decodeJSON(t, subRes)
	subErr, _ := subBody["error"].(map[string]any)
	if subErr["code"] != "unauthenticated" {
		t.Fatalf("subpath error = %v", subBody)
	}
}

func TestMeSubpathAuthenticatedReturns404(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	res := doRequest(t, app.Handler, http.MethodGet, "/api/me/anything", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", res.Code)
	}
	body := decodeJSON(t, res)
	errBody, _ := body["error"].(map[string]any)
	if errBody["code"] != "not_found" || errBody["message"] != "接口不存在" {
		t.Fatalf("error = %v", body)
	}
}

func TestMemberCanAccessMeButRequireAdminForbids(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	passwordHash, err := security.HashPassword("member-pass-1")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if _, err := users.NewRepo(app.DB).Create(users.CreateInput{
		Username:     "momo",
		DisplayName:  "Momo",
		PasswordHash: passwordHash,
		Role:         users.RoleMember,
	}); err != nil {
		t.Fatalf("Create member: %v", err)
	}

	cookie, _, _ := testutil.Login(t, app.Handler, "momo", "member-pass-1")
	res := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("member GET /api/me status = %d, want 200", res.Code)
	}
	body := decodeJSON(t, res)
	user, _ := body["user"].(map[string]any)
	if user["username"] != "momo" || user["role"] != "member" {
		t.Fatalf("user = %v", user)
	}

	probe := http.NewServeMux()
	requireAuth := auth.RequireAuth(users.NewRepo(app.DB), app.App.Sessions)
	probe.Handle("GET /admin", requireAuth(auth.RequireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))))
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/admin", nil)
	req.Header.Set("Cookie", cookie)
	probe.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("RequireAdmin status = %d, want 403", rec.Code)
	}
	denied := decodeJSON(t, rec)
	errBody, _ := denied["error"].(map[string]any)
	if errBody["code"] != "forbidden" {
		t.Fatalf("RequireAdmin error = %v", denied)
	}
}
