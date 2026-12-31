package navidrome

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

var testCreds = Credentials{Username: "xiaoman", APIKey: "nds_test_key"}

func TestBuildURLUsesBaseSubpathAndAuthParams(t *testing.T) {
	c := NewClient(ClientOptions{BaseURL: "https://music.example.com/sub/"})
	raw := c.BuildURL("getAlbum", map[string]any{"id": "al-1"}, testCreds)
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	if u.Path != "/sub/rest/getAlbum" {
		t.Fatalf("path = %q, want /sub/rest/getAlbum", u.Path)
	}
	q := u.Query()
	if q.Has("u") {
		t.Fatalf("unexpected u param in %q", raw)
	}
	checks := map[string]string{
		"apiKey": "nds_test_key",
		"v":      "1.16.1",
		"c":      "shiyin",
		"f":      "json",
		"id":     "al-1",
	}
	for key, want := range checks {
		if got := q.Get(key); got != want {
			t.Errorf("%s = %q, want %q", key, got, want)
		}
	}
}

func TestBuildURLHandlesTrailingSlashAndSubpath(t *testing.T) {
	cases := []struct {
		base string
		want string
	}{
		{"https://music.example.com", "/rest/ping"},
		{"https://music.example.com/", "/rest/ping"},
		{"https://music.example.com/sub", "/sub/rest/ping"},
		{"https://music.example.com/sub/", "/sub/rest/ping"},
	}
	for _, tc := range cases {
		c := NewClient(ClientOptions{BaseURL: tc.base})
		raw := c.BuildURL("ping", nil, testCreds)
		u, err := url.Parse(raw)
		if err != nil {
			t.Fatalf("%s: parse url: %v", tc.base, err)
		}
		if u.Path != tc.want {
			t.Errorf("base %q: path = %q, want %q", tc.base, u.Path, tc.want)
		}
	}
}

func TestBuildURLParamsCannotOverrideAuthAndNoU(t *testing.T) {
	c := NewClient(ClientOptions{BaseURL: "https://music.example.com"})
	raw := c.BuildURL("search3", map[string]any{
		"u": "evil", "apiKey": "evil", "v": "9", "c": "evil", "f": "xml", "query": "a",
	}, testCreds)
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	q := u.Query()
	if q.Has("u") {
		t.Fatalf("u must not be sent, got %q", raw)
	}
	if q.Get("apiKey") != "nds_test_key" || q.Get("v") != "1.16.1" || q.Get("c") != "shiyin" || q.Get("f") != "json" {
		t.Fatalf("auth params overridden: %q", raw)
	}
	if q.Get("query") != "a" {
		t.Fatalf("query = %q, want a", q.Get("query"))
	}
}

func TestBuildURLFormatsValuesAndSkipsNil(t *testing.T) {
	c := NewClient(ClientOptions{BaseURL: "https://music.example.com"})
	raw := c.BuildURL("search3", map[string]any{
		"flag":  true,
		"off":   false,
		"count": 3,
		"ratio": 1.5,
		"skip":  nil,
		"name":  "abc",
	}, testCreds)
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse url: %v", err)
	}
	q := u.Query()
	if q.Get("flag") != "true" || q.Get("off") != "false" {
		t.Errorf("bool formatting wrong: %q", raw)
	}
	if q.Get("count") != "3" || q.Get("ratio") != "1.5" {
		t.Errorf("number formatting wrong: %q", raw)
	}
	if q.Has("skip") {
		t.Errorf("nil param should be skipped: %q", raw)
	}
	if q.Get("name") != "abc" {
		t.Errorf("string param = %q, want abc", q.Get("name"))
	}
}

func TestClientDefaults(t *testing.T) {
	c := NewClient(ClientOptions{BaseURL: "https://music.example.com"})
	if c.timeout != 10*time.Second {
		t.Errorf("default timeout = %v, want 10s", c.timeout)
	}
	if c.apiVersion != "1.16.1" {
		t.Errorf("default apiVersion = %q, want 1.16.1", c.apiVersion)
	}
	if c.clientName != "shiyin" {
		t.Errorf("default clientName = %q, want shiyin", c.clientName)
	}
}

func TestRequestReturnsSubsonicResponseAndFailedCode(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Has("u") {
			t.Errorf("request must not include u: %s", r.URL.RawQuery)
		}
		if q.Get("apiKey") != testCreds.APIKey || q.Get("v") != "1.16.1" || q.Get("c") != "shiyin" || q.Get("f") != "json" {
			t.Errorf("missing auth params: %s", r.URL.RawQuery)
		}
		if r.URL.Path != "/rest/getAlbum" {
			t.Errorf("path = %q, want /rest/getAlbum", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		switch q.Get("id") {
		case "al-1":
			_, _ = io.WriteString(w, `{"subsonic-response":{"status":"ok","album":{"id":"al-1"}}}`)
		case "nope":
			_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":70,"message":"not found"}}}`)
		default:
			http.Error(w, "unexpected", http.StatusBadRequest)
		}
	}))
	defer srv.Close()

	c := NewClient(ClientOptions{BaseURL: srv.URL})
	ok, err := c.Request(context.Background(), "getAlbum", map[string]any{"id": "al-1"}, testCreds)
	if err != nil {
		t.Fatalf("request ok: %v", err)
	}
	album, _ := ok["album"].(map[string]any)
	if album == nil || album["id"] != "al-1" {
		t.Fatalf("unexpected album: %#v", ok)
	}

	_, err = c.Request(context.Background(), "getAlbum", map[string]any{"id": "nope"}, testCreds)
	var se *SubsonicError
	if !errors.As(err, &se) {
		t.Fatalf("err = %v, want *SubsonicError", err)
	}
	if se.Kind != "failed" {
		t.Errorf("kind = %q, want failed", se.Kind)
	}
	if se.Code == nil || *se.Code != 70 {
		t.Errorf("code = %v, want 70", se.Code)
	}
	if se.Message != "not found" {
		t.Errorf("message = %q, want not found", se.Message)
	}
}

func TestRequestUnreachableCases(t *testing.T) {
	t.Run("network error", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		url := srv.URL
		srv.Close()
		c := NewClient(ClientOptions{BaseURL: url})
		_, err := c.Request(context.Background(), "ping", nil, testCreds)
		assertSubsonicKind(t, err, "unreachable")
	})

	t.Run("non-2xx", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "bad gateway", http.StatusBadGateway)
		}))
		defer srv.Close()
		c := NewClient(ClientOptions{BaseURL: srv.URL})
		_, err := c.Request(context.Background(), "ping", nil, testCreds)
		assertSubsonicKind(t, err, "unreachable")
	})

	t.Run("invalid json", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, "not json")
		}))
		defer srv.Close()
		c := NewClient(ClientOptions{BaseURL: srv.URL})
		_, err := c.Request(context.Background(), "ping", nil, testCreds)
		assertSubsonicKind(t, err, "unreachable")
	})

	t.Run("missing subsonic-response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, `{"something":"else"}`)
		}))
		defer srv.Close()
		c := NewClient(ClientOptions{BaseURL: srv.URL})
		_, err := c.Request(context.Background(), "ping", nil, testCreds)
		assertSubsonicKind(t, err, "unreachable")
	})

	t.Run("non-object subsonic-response", func(t *testing.T) {
		for _, body := range []string{
			`{"subsonic-response":null}`,
			`{"subsonic-response":"ok"}`,
			`{"subsonic-response":[{"status":"ok"}]}`,
		} {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = io.WriteString(w, body)
			}))
			c := NewClient(ClientOptions{BaseURL: srv.URL})
			_, err := c.Request(context.Background(), "ping", nil, testCreds)
			assertSubsonicKind(t, err, "unreachable")
			srv.Close()
		}
	})
}

func TestRawDoesNotParseAndDoesNotSetOwnTimeout(t *testing.T) {
	var gotRange string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotRange = r.Header.Get("Range")
		time.Sleep(60 * time.Millisecond)
		w.WriteHeader(http.StatusPartialContent)
		_, _ = io.WriteString(w, "partial")
	}))
	defer srv.Close()

	// Very small client timeout: Raw must ignore it and rely on ctx.
	c := NewClient(ClientOptions{BaseURL: srv.URL, Timeout: 10 * time.Millisecond})
	resp, err := c.Raw(context.Background(), "download", map[string]any{"id": "t1"}, testCreds, http.Header{"Range": []string{"bytes=0-10"}})
	if err != nil {
		t.Fatalf("raw: %v", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if resp.StatusCode != http.StatusPartialContent {
		t.Errorf("status = %d, want 206", resp.StatusCode)
	}
	if string(body) != "partial" {
		t.Errorf("body = %q, want partial", body)
	}
	if gotRange != "bytes=0-10" {
		t.Errorf("Range header = %q, want bytes=0-10", gotRange)
	}
}

func TestRawNetworkErrorIsUnreachable(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	url := srv.URL
	srv.Close()
	c := NewClient(ClientOptions{BaseURL: url})
	_, err := c.Raw(context.Background(), "download", nil, testCreds, nil)
	assertSubsonicKind(t, err, "unreachable")
}

func TestRequestTimeout(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		<-r.Context().Done()
	}))
	defer srv.Close()

	c := NewClient(ClientOptions{BaseURL: srv.URL, Timeout: 30 * time.Millisecond})
	start := time.Now()
	_, err := c.Request(context.Background(), "ping", nil, testCreds)
	assertSubsonicKind(t, err, "unreachable")
	if elapsed := time.Since(start); elapsed > time.Second {
		t.Errorf("timeout took too long: %v", elapsed)
	}
	if hits.Load() != 1 {
		t.Errorf("hits = %d, want 1", hits.Load())
	}
}

func TestErrorMessageDoesNotContainAPIKey(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("case") {
		case "non-2xx":
			http.Error(w, "bad", http.StatusInternalServerError)
		case "failed":
			_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":40}}}`)
		default:
			_, _ = io.WriteString(w, "not json")
		}
	}))
	defer srv.Close()
	dead := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	deadURL := dead.URL
	dead.Close()

	cases := []struct {
		base string
		url  string
	}{
		{deadURL, ""},
		{srv.URL, "non-2xx"},
		{srv.URL, "invalid"},
		{srv.URL, "failed"},
	}
	for _, tc := range cases {
		c := NewClient(ClientOptions{BaseURL: tc.base})
		params := map[string]any{}
		if tc.url != "" {
			params["case"] = tc.url
		}
		_, err := c.Request(context.Background(), "ping", params, testCreds)
		if err == nil {
			t.Fatalf("expected error for %+v", tc)
		}
		if strings.Contains(err.Error(), testCreds.APIKey) {
			t.Errorf("error leaks apiKey: %v", err)
		}
	}

	// Failed without message uses fallback.
	c := NewClient(ClientOptions{BaseURL: srv.URL})
	_, err := c.Request(context.Background(), "ping", map[string]any{"case": "failed"}, testCreds)
	var se *SubsonicError
	if !errors.As(err, &se) {
		t.Fatalf("err = %v, want *SubsonicError", err)
	}
	if se.Kind != "failed" || se.Code == nil || *se.Code != 40 || se.Message != "Navidrome 请求失败" {
		t.Errorf("unexpected error: %#v", se)
	}
}

func assertSubsonicKind(t *testing.T, err error, want string) {
	t.Helper()
	var se *SubsonicError
	if !errors.As(err, &se) {
		t.Fatalf("err = %v (%T), want *SubsonicError", err, err)
	}
	if se.Kind != want {
		t.Errorf("kind = %q, want %q (message: %s)", se.Kind, want, se.Message)
	}
	if se.Message == "" {
		t.Errorf("message should not be empty")
	}
}
