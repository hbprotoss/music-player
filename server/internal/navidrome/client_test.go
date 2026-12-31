package navidrome

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

const testAPIKey = "nds_test"

func okPingResponse(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"subsonic-response":{"status":"ok"}}`)
}

func TestPingSendsAuthParamsAndAcceptsOK(t *testing.T) {
	var hits int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path != "/rest/ping" {
			t.Errorf("path = %q, want /rest/ping", r.URL.Path)
		}
		q := r.URL.Query()
		if q.Has("u") {
			t.Errorf("u must not be sent: %s", r.URL.RawQuery)
		}
		if q.Get("apiKey") != testAPIKey || q.Get("v") != "1.16.1" || q.Get("c") != "shiyin" || q.Get("f") != "json" {
			t.Errorf("unexpected query: %s", r.URL.RawQuery)
		}
		okPingResponse(w)
	}))
	defer srv.Close()

	if err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey); err != nil {
		t.Fatalf("ping: %v", err)
	}
	if hits != 1 {
		t.Errorf("hits = %d, want 1", hits)
	}
}

func TestPingBasePathAndTrailingSlash(t *testing.T) {
	var gotPaths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPaths = append(gotPaths, r.URL.Path)
		okPingResponse(w)
	}))
	defer srv.Close()

	for _, base := range []string{srv.URL + "/nav/", srv.URL + "/nav"} {
		if err := Ping(context.Background(), srv.Client(), base, testAPIKey); err != nil {
			t.Fatalf("base %q: %v", base, err)
		}
	}
	for _, p := range gotPaths {
		if p != "/nav/rest/ping" {
			t.Errorf("path = %q, want /nav/rest/ping", p)
		}
	}
}

func TestPingFailedReturnsInvalidWithCode(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong username or password"}}}`)
	}))
	defer srv.Close()

	err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
	var be *BindingError
	if !errors.As(err, &be) {
		t.Fatalf("err = %v, want *BindingError", err)
	}
	if be.Kind != "invalid" {
		t.Errorf("kind = %q, want invalid", be.Kind)
	}
	if be.Code == nil || *be.Code != 40 {
		t.Errorf("code = %v, want 40", be.Code)
	}
	if be.Message != "Wrong username or password" {
		t.Errorf("message = %q, want upstream message", be.Message)
	}
}

func TestPingFailedWithoutMessageUsesFallback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":40}}}`)
	}))
	defer srv.Close()

	err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
	var be *BindingError
	if !errors.As(err, &be) {
		t.Fatalf("err = %v, want *BindingError", err)
	}
	if be.Kind != "invalid" || be.Message != "Navidrome 校验失败" {
		t.Errorf("unexpected error: %#v", be)
	}
	if be.Code == nil || *be.Code != 40 {
		t.Errorf("code = %v, want 40", be.Code)
	}
}

func TestPingUnreachableCases(t *testing.T) {
	t.Run("network error", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		base := srv.URL
		srv.Close()
		err := Ping(context.Background(), srv.Client(), base, testAPIKey)
		assertBindingKind(t, err, "unreachable")
	})

	t.Run("non-2xx", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "bad gateway", http.StatusBadGateway)
		}))
		defer srv.Close()
		err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
		assertBindingKind(t, err, "unreachable")
	})

	t.Run("invalid json", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, "not json")
		}))
		defer srv.Close()
		err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
		assertBindingKind(t, err, "unreachable")
	})

	t.Run("missing subsonic-response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, `{"something":"else"}`)
		}))
		defer srv.Close()
		err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
		assertBindingKind(t, err, "unreachable")
	})

	t.Run("non-object subsonic-response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, `{"subsonic-response":[]}`)
		}))
		defer srv.Close()
		err := Ping(context.Background(), srv.Client(), srv.URL, testAPIKey)
		assertBindingKind(t, err, "unreachable")
	})

	t.Run("timeout", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			<-r.Context().Done()
		}))
		defer srv.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
		defer cancel()
		start := time.Now()
		err := Ping(ctx, srv.Client(), srv.URL, testAPIKey)
		assertBindingKind(t, err, "unreachable")
		if elapsed := time.Since(start); elapsed > time.Second {
			t.Errorf("timeout took too long: %v", elapsed)
		}
	})
}

func TestPingNilHTTPClientUsesDefault(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		okPingResponse(w)
	}))
	defer srv.Close()
	if err := Ping(context.Background(), nil, srv.URL, testAPIKey); err != nil {
		t.Fatalf("ping with nil client: %v", err)
	}
}

func TestPingErrorMessageDoesNotContainAPIKey(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":40}}}`)
	}))
	defer srv.Close()
	dead := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	deadURL := dead.URL
	dead.Close()

	for _, base := range []string{srv.URL, deadURL} {
		err := Ping(context.Background(), nil, base, testAPIKey)
		if err == nil {
			t.Fatalf("expected error for %s", base)
		}
		if strings.Contains(err.Error(), testAPIKey) {
			t.Errorf("error leaks apiKey: %v", err)
		}
	}
}

func TestPingBuildsEncodedURL(t *testing.T) {
	var rawQuery string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawQuery = r.URL.RawQuery
		okPingResponse(w)
	}))
	defer srv.Close()

	key := "a+b/c=d&e"
	if err := Ping(context.Background(), srv.Client(), srv.URL, key); err != nil {
		t.Fatalf("ping: %v", err)
	}
	values, err := url.ParseQuery(rawQuery)
	if err != nil {
		t.Fatalf("parse query: %v", err)
	}
	if values.Get("apiKey") != key {
		t.Errorf("apiKey = %q, want %q", values.Get("apiKey"), key)
	}
}

func assertBindingKind(t *testing.T, err error, want string) {
	t.Helper()
	var be *BindingError
	if !errors.As(err, &be) {
		t.Fatalf("err = %v (%T), want *BindingError", err, err)
	}
	if be.Kind != want {
		t.Errorf("kind = %q, want %q (message: %s)", be.Kind, want, be.Message)
	}
	if be.Message == "" {
		t.Errorf("message should not be empty")
	}
}
