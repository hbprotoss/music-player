package auth_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
)

func TestSessionCookieName(t *testing.T) {
	if auth.SessionCookieName != "shiyin_session" {
		t.Fatalf("SessionCookieName = %q", auth.SessionCookieName)
	}
}

func TestReadSessionTokenOrder(t *testing.T) {
	t.Run("bearer header", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x", nil)
		r.Header.Set("Authorization", "  bEaReR   tok123  ")
		if got := auth.ReadSessionToken(r); got != "tok123" {
			t.Fatalf("ReadSessionToken = %q, want tok123", got)
		}
	})
	t.Run("bearer wins over query and cookie", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x?st=qtok", nil)
		r.Header.Set("Authorization", "Bearer btok")
		r.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: "ctok"})
		if got := auth.ReadSessionToken(r); got != "btok" {
			t.Fatalf("ReadSessionToken = %q, want btok", got)
		}
	})
	t.Run("query wins over cookie", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x?st=qtok", nil)
		r.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: "ctok"})
		if got := auth.ReadSessionToken(r); got != "qtok" {
			t.Fatalf("ReadSessionToken = %q, want qtok", got)
		}
	})
	t.Run("cookie fallback", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x", nil)
		r.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: "ctok"})
		if got := auth.ReadSessionToken(r); got != "ctok" {
			t.Fatalf("ReadSessionToken = %q, want ctok", got)
		}
	})
	t.Run("missing returns empty", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x", nil)
		if got := auth.ReadSessionToken(r); got != "" {
			t.Fatalf("ReadSessionToken = %q, want empty", got)
		}
	})
	t.Run("non-bearer auth falls through", func(t *testing.T) {
		r := httptest.NewRequest(http.MethodGet, "/api/x?st=qtok", nil)
		r.Header.Set("Authorization", "Basic abc")
		if got := auth.ReadSessionToken(r); got != "qtok" {
			t.Fatalf("ReadSessionToken = %q, want qtok", got)
		}
	})
}

func TestSetSessionCookieAttributes(t *testing.T) {
	rec := httptest.NewRecorder()
	auth.SetSessionCookie(rec, "tok", true, nil)
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies = %d, want 1", len(cookies))
	}
	c := cookies[0]
	if c.Name != auth.SessionCookieName || c.Value != "tok" {
		t.Fatalf("cookie = %s=%q", c.Name, c.Value)
	}
	if c.Path != "/" || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || !c.Secure {
		t.Fatalf("cookie attrs = %+v", c)
	}
	if c.MaxAge != 0 {
		t.Fatalf("MaxAge = %d, want unspecified (0)", c.MaxAge)
	}
	raw := rec.Header().Get("Set-Cookie")
	for _, want := range []string{"Path=/", "HttpOnly", "SameSite=Lax", "Secure"} {
		if !strings.Contains(raw, want) {
			t.Fatalf("Set-Cookie %q missing %q", raw, want)
		}
	}
	if strings.Contains(raw, "Max-Age") {
		t.Fatalf("Set-Cookie %q must not include Max-Age when maxAgeSeconds is nil", raw)
	}
}

func TestSetSessionCookieMaxAgeAndInsecure(t *testing.T) {
	rec := httptest.NewRecorder()
	maxAge := 3600
	auth.SetSessionCookie(rec, "tok", false, &maxAge)
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies = %d, want 1", len(cookies))
	}
	c := cookies[0]
	if c.Secure {
		t.Fatal("Secure must be false when secure=false")
	}
	if c.MaxAge != 3600 {
		t.Fatalf("MaxAge = %d, want 3600", c.MaxAge)
	}
	raw := rec.Header().Get("Set-Cookie")
	if !strings.Contains(raw, "Max-Age=3600") {
		t.Fatalf("Set-Cookie %q missing Max-Age=3600", raw)
	}
	if strings.Contains(raw, "Secure") {
		t.Fatalf("Set-Cookie %q must not include Secure", raw)
	}
}

func TestClearSessionCookieExpiresCookie(t *testing.T) {
	rec := httptest.NewRecorder()
	auth.ClearSessionCookie(rec, true)
	raw := rec.Header().Get("Set-Cookie")
	for _, want := range []string{auth.SessionCookieName + "=", "Max-Age=0", "Path=/", "HttpOnly", "SameSite=Lax", "Secure"} {
		if !strings.Contains(raw, want) {
			t.Fatalf("Set-Cookie %q missing %q", raw, want)
		}
	}
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Value != "" || cookies[0].MaxAge >= 0 {
		t.Fatalf("cleared cookie = %+v", cookies)
	}
}
