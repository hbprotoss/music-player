package testutil

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/app"
	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// TestApp bundles a test application with its config, database and handler.
type TestApp struct {
	App     *app.App
	Config  config.Config
	DB      *sql.DB
	Handler http.Handler
}

// MakeTestApp builds an in-memory application for tests.
func MakeTestApp(t *testing.T, overrides func(*config.Config), httpClient *http.Client) *TestApp {
	t.Helper()
	cfg, err := config.Load(map[string]string{
		"SESSION_SECRET": strings.Repeat("x", 32),
		"NAVIDROME_URL":  "https://music.example.com",
		"ADMIN_USERNAME": "admin",
		"ADMIN_PASSWORD": "admin-pass-1",
	})
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	cfg.CookieSecure = false
	cfg.LoginFailureDelayMs = 0
	if overrides != nil {
		overrides(&cfg)
	}

	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })

	application, err := app.New(app.Deps{
		Config:     cfg,
		DB:         database,
		HTTPClient: httpClient,
	})
	if err != nil {
		t.Fatalf("app.New: %v", err)
	}
	return &TestApp{App: application, Config: cfg, DB: database, Handler: application.Handler}
}

// Login posts credentials to /api/auth/login and returns the session cookie,
// the response recorder and the decoded JSON body.
func Login(t *testing.T, h http.Handler, username, password string) (string, *httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	payload, err := json.Marshal(map[string]any{"username": username, "password": password})
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	cookie := ""
	for _, c := range rec.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			cookie = auth.SessionCookieName + "=" + c.Value
			break
		}
	}
	body := map[string]any{}
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	return cookie, rec, body
}

// BindTestNavidrome encrypts apiKey and stores it as the user's Navidrome binding.
func BindTestNavidrome(t *testing.T, database *sql.DB, cfg config.Config, userID int64, username, apiKey string) {
	t.Helper()
	apiKeyEnc, err := security.EncryptSecret(apiKey, cfg.SessionSecret)
	if err != nil {
		t.Fatalf("security.EncryptSecret: %v", err)
	}
	if _, err := users.NewRepo(database).SetNavidromeBinding(userID, username, apiKeyEnc); err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}
}
