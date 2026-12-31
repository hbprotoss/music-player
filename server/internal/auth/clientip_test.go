package auth_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
)

func TestClientIPTrustProxyUsesFirstForwardedFor(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.Header.Set("X-Forwarded-For", " 203.0.113.7 , 10.0.0.1")
	r.RemoteAddr = "127.0.0.1:1234"
	if got := auth.ClientIP(r, true); got != "203.0.113.7" {
		t.Fatalf("ClientIP = %q, want 203.0.113.7", got)
	}
}

func TestClientIPTrustProxyFallsBackWhenHeaderMissingOrEmpty(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.RemoteAddr = "192.168.1.5:4321"
	if got := auth.ClientIP(r, true); got != "192.168.1.5" {
		t.Fatalf("ClientIP = %q, want 192.168.1.5", got)
	}
	r.Header.Set("X-Forwarded-For", " , 10.0.0.1")
	if got := auth.ClientIP(r, true); got != "192.168.1.5" {
		t.Fatalf("ClientIP with blank first segment = %q, want 192.168.1.5", got)
	}
}

func TestClientIPIgnoresForwardedWhenNotTrusted(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.Header.Set("X-Forwarded-For", "203.0.113.7")
	r.RemoteAddr = "192.168.1.5:4321"
	if got := auth.ClientIP(r, false); got != "192.168.1.5" {
		t.Fatalf("ClientIP = %q, want 192.168.1.5", got)
	}
}

func TestClientIPFallbacksAndUnknown(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.RemoteAddr = ""
	if got := auth.ClientIP(r, false); got != "unknown" {
		t.Fatalf("ClientIP empty = %q, want unknown", got)
	}
	r.RemoteAddr = "192.168.1.5"
	if got := auth.ClientIP(r, false); got != "192.168.1.5" {
		t.Fatalf("ClientIP raw host = %q, want 192.168.1.5", got)
	}
	r.RemoteAddr = "[::1]:9999"
	if got := auth.ClientIP(r, false); got != "::1" {
		t.Fatalf("ClientIP ipv6 = %q, want ::1", got)
	}
}
