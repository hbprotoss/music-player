package app_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/app"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
)

func newTestApp(t *testing.T) *app.App {
	t.Helper()
	cfg, err := config.Load(map[string]string{
		"SESSION_SECRET": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
		"NAVIDROME_URL":  "https://music.example.com",
		"ADMIN_USERNAME": "admin",
		"ADMIN_PASSWORD": "admin-pass-1",
	})
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	application, err := app.New(app.Deps{Config: cfg, DB: database})
	if err != nil {
		t.Fatalf("app.New: %v", err)
	}
	return application
}

func serve(t *testing.T, h http.Handler, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec
}

func TestHealthReturnsOK(t *testing.T) {
	application := newTestApp(t)
	rec := serve(t, application.Handler, http.MethodGet, "/api/health")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/json; charset=UTF-8" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := rec.Body.String(); got != `{"ok":true}` {
		t.Fatalf("body = %q", got)
	}
}

func TestUnknownAPIPathReturnsJSON404(t *testing.T) {
	application := newTestApp(t)
	rec := serve(t, application.Handler, http.MethodGet, "/api/nope")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	const want = `{"error":{"code":"not_found","message":"接口不存在"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestUnknownMethodReturnsJSON404(t *testing.T) {
	application := newTestApp(t)
	for _, method := range []string{http.MethodDelete, http.MethodPost, http.MethodPut, http.MethodPatch} {
		rec := serve(t, application.Handler, method, "/api/health")
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s status = %d, want 404", method, rec.Code)
		}
		const want = `{"error":{"code":"not_found","message":"接口不存在"}}`
		if got := rec.Body.String(); got != want {
			t.Fatalf("%s body = %q, want %q", method, got, want)
		}
	}
}

func TestRootReturnsJSON404(t *testing.T) {
	application := newTestApp(t)
	rec := serve(t, application.Handler, http.MethodGet, "/")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	const want = `{"error":{"code":"not_found","message":"接口不存在"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestHTTPClientDefaultsAndInjection(t *testing.T) {
	cfg, err := config.Load(map[string]string{
		"SESSION_SECRET": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
		"NAVIDROME_URL":  "https://music.example.com",
		"ADMIN_USERNAME": "admin",
		"ADMIN_PASSWORD": "admin-pass-1",
	})
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}

	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	defaulted, err := app.New(app.Deps{Config: cfg, DB: database})
	if err != nil {
		t.Fatalf("app.New default: %v", err)
	}
	if defaulted.HTTPClient != http.DefaultClient {
		t.Fatal("nil HTTPClient was not defaulted to http.DefaultClient")
	}

	injected := &http.Client{}
	database2, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	t.Cleanup(func() { database2.Close() })
	custom, err := app.New(app.Deps{Config: cfg, DB: database2, HTTPClient: injected})
	if err != nil {
		t.Fatalf("app.New injected: %v", err)
	}
	if custom.HTTPClient != injected {
		t.Fatal("injected HTTPClient was not retained on App")
	}
}
