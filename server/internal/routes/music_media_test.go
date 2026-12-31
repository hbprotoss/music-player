package routes_test

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hbprotoss/music-player/server/internal/routes"
	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func newUpstreamResponse(req *http.Request, status int, headers http.Header, body []byte) *http.Response {
	if headers == nil {
		headers = make(http.Header)
	}
	return &http.Response{
		StatusCode:    status,
		Status:        http.StatusText(status),
		Header:        headers,
		Body:          io.NopCloser(bytes.NewReader(body)),
		ContentLength: int64(len(body)),
		Request:       req,
	}
}

func mediaTestApp(t *testing.T, rt http.RoundTripper) (*testutil.TestApp, string) {
	t.Helper()
	app := testutil.MakeTestApp(t, nil, &http.Client{Transport: rt})
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	return app, cookie
}

func failedMediaJSON(code int, message string) []byte {
	return []byte(`{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":` +
		itoa(int64(code)) + `,"message":` + quoteJSON(message) + `}}}`)
}

func assertNoAPIKey(t *testing.T, rec interface {
	Result() *http.Response
}) {
	t.Helper()
	res := rec.Result()
	for name, values := range res.Header {
		for _, value := range values {
			if strings.Contains(value, musicTestAPIKey) {
				t.Fatalf("response header %s leaks API key: %q", name, value)
			}
		}
	}
}

func TestMusicMediaAudioRangeForwarding(t *testing.T) {
	var upstream *http.Request
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		upstream = req
		if req.URL.Path != "/rest/download" {
			t.Errorf("path = %q, want /rest/download", req.URL.Path)
		}
		if got := req.URL.Query().Get("id"); got != "t1" {
			t.Errorf("id = %q, want t1", got)
		}
		if got := req.Header.Get("Range"); got != "bytes=100-199" {
			t.Errorf("range = %q, want bytes=100-199", got)
		}
		if got := req.Header.Get("If-Range"); got != `"e1"` {
			t.Errorf("if-range = %q, want %q", got, `"e1"`)
		}
		headers := make(http.Header)
		headers.Set("Content-Type", "audio/flac")
		headers.Set("Content-Range", "bytes 100-199/1000")
		headers.Set("Accept-Ranges", "bytes")
		headers.Set("Content-Length", "3")
		headers.Set("ETag", `"e1"`)
		headers.Set("Last-Modified", "Wed, 01 Jan 2026 00:00:00 GMT")
		return newUpstreamResponse(req, http.StatusPartialContent, headers, []byte{1, 2, 3}), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie, "Range": "bytes=100-199", "If-Range": `"e1"`})
	if res.Code != http.StatusPartialContent {
		t.Fatalf("status = %d, want 206; body = %s", res.Code, res.Body.String())
	}
	if upstream == nil {
		t.Fatal("upstream was not called")
	}
	wantHeaders := map[string]string{
		"Content-Type":   "audio/flac",
		"Content-Range":  "bytes 100-199/1000",
		"Accept-Ranges":  "bytes",
		"Content-Length": "3",
		"ETag":           `"e1"`,
		"Last-Modified":  "Wed, 01 Jan 2026 00:00:00 GMT",
		"Cache-Control":  "private, max-age=0",
	}
	for name, want := range wantHeaders {
		if got := res.Header().Get(name); got != want {
			t.Fatalf("%s = %q, want %q", name, got, want)
		}
	}
	if !bytes.Equal(res.Body.Bytes(), []byte{1, 2, 3}) {
		t.Fatalf("body = %v, want [1 2 3]", res.Body.Bytes())
	}
	assertNoAPIKey(t, res)
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatal("response body leaks API key")
	}
}

func TestMusicMediaAudioNoRangeReturns200(t *testing.T) {
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		if got := req.URL.Query().Get("id"); got != "t2" {
			t.Errorf("id = %q, want t2", got)
		}
		if req.Header.Get("Range") != "" || req.Header.Get("If-Range") != "" {
			t.Errorf("unexpected forwarded range headers: %v", req.Header)
		}
		headers := make(http.Header)
		headers.Set("Content-Type", "audio/mpeg")
		headers.Set("Content-Length", "2")
		return newUpstreamResponse(req, http.StatusOK, headers, []byte{4, 5}), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t2/audio", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if got := res.Header().Get("Content-Type"); got != "audio/mpeg" {
		t.Fatalf("Content-Type = %q, want audio/mpeg", got)
	}
	if got := res.Header().Get("Content-Length"); got != "2" {
		t.Fatalf("Content-Length = %q, want 2", got)
	}
	if got := res.Header().Get("Cache-Control"); got != "private, max-age=0" {
		t.Fatalf("Cache-Control = %q, want private, max-age=0", got)
	}
	if !bytes.Equal(res.Body.Bytes(), []byte{4, 5}) {
		t.Fatalf("body = %v, want [4 5]", res.Body.Bytes())
	}
}

func TestMusicMediaAudio416Passthrough(t *testing.T) {
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		headers.Set("Content-Range", "bytes */1000")
		headers.Set("Accept-Ranges", "bytes")
		return newUpstreamResponse(req, http.StatusRequestedRangeNotSatisfiable, headers, nil), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie, "Range": "bytes=2000-"})
	if res.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("status = %d, want 416", res.Code)
	}
	if got := res.Header().Get("Content-Range"); got != "bytes */1000" {
		t.Fatalf("Content-Range = %q, want bytes */1000", got)
	}
	if got := res.Header().Get("Accept-Ranges"); got != "bytes" {
		t.Fatalf("Accept-Ranges = %q, want bytes", got)
	}
	if got := res.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("Cache-Control = %q, want empty", got)
	}
}

func TestMusicMediaAudioUpstreamErrors(t *testing.T) {
	mode := "404"
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		switch mode {
		case "404":
			return newUpstreamResponse(req, http.StatusNotFound, headers, []byte("missing")), nil
		case "429":
			headers.Set("Retry-After", "7")
			return newUpstreamResponse(req, http.StatusTooManyRequests, headers, []byte("slow down")), nil
		default:
			return newUpstreamResponse(req, http.StatusInternalServerError, headers, []byte("boom")), nil
		}
	})
	app, cookie := mediaTestApp(t, rt)

	r404 := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if r404.Code != http.StatusNotFound {
		t.Fatalf("404 status = %d, want 404", r404.Code)
	}
	if code := errorCode(t, decodeJSON(t, r404)); code != "not_found" {
		t.Fatalf("404 code = %q, want not_found", code)
	}
	if got := r404.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("404 Cache-Control = %q, want empty", got)
	}

	mode = "429"
	r429 := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if r429.Code != http.StatusTooManyRequests {
		t.Fatalf("429 status = %d, want 429", r429.Code)
	}
	body429 := decodeJSON(t, r429)
	if code := errorCode(t, body429); code != "rate_limited" {
		t.Fatalf("429 code = %q, want rate_limited", code)
	}
	if msg := errorMessage(t, body429); msg != "请求过于频繁，请稍后重试" {
		t.Fatalf("429 message = %q", msg)
	}
	if got := r429.Header().Get("Retry-After"); got != "7" {
		t.Fatalf("429 Retry-After = %q, want 7", got)
	}

	mode = "500"
	r502 := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if r502.Code != http.StatusBadGateway {
		t.Fatalf("500 status = %d, want 502", r502.Code)
	}
	if code := errorCode(t, decodeJSON(t, r502)); code != "navidrome_error" {
		t.Fatalf("500 code = %q, want navidrome_error", code)
	}
}

func TestMusicMediaCoverDefaultSizeAndPrivateCache(t *testing.T) {
	var upstream *http.Request
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		upstream = req
		if req.URL.Path != "/rest/getCoverArt" {
			t.Errorf("path = %q, want /rest/getCoverArt", req.URL.Path)
		}
		if got := req.URL.Query().Get("id"); got != "c1" {
			t.Errorf("id = %q, want c1", got)
		}
		if got := req.URL.Query().Get("size"); got != "512" {
			t.Errorf("size = %q, want 512", got)
		}
		if got := req.URL.Query().Get("apiKey"); got != musicTestAPIKey {
			t.Errorf("apiKey = %q, want %q", got, musicTestAPIKey)
		}
		headers := make(http.Header)
		headers.Set("Content-Type", "image/jpeg")
		headers.Set("Content-Length", "3")
		return newUpstreamResponse(req, http.StatusOK, headers, []byte{9, 8, 7}), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if upstream == nil {
		t.Fatal("upstream was not called")
	}
	if got := res.Header().Get("Content-Type"); got != "image/jpeg" {
		t.Fatalf("Content-Type = %q, want image/jpeg", got)
	}
	if got := res.Header().Get("Content-Length"); got != "3" {
		t.Fatalf("Content-Length = %q, want 3", got)
	}
	if got := res.Header().Get("Cache-Control"); got != "private, max-age=86400" {
		t.Fatalf("Cache-Control = %q, want private, max-age=86400", got)
	}
	if !bytes.Equal(res.Body.Bytes(), []byte{9, 8, 7}) {
		t.Fatalf("body = %v, want [9 8 7]", res.Body.Bytes())
	}
	assertNoAPIKey(t, res)
}

func TestMusicMediaCoverCustomSize(t *testing.T) {
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		if got := req.URL.Query().Get("size"); got != "2048" {
			t.Errorf("size = %q, want 2048", got)
		}
		headers := make(http.Header)
		headers.Set("Content-Type", "image/png")
		return newUpstreamResponse(req, http.StatusOK, headers, []byte{1}), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1?size=2048", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
}

func TestMusicMediaCoverInvalidSize(t *testing.T) {
	var calls atomic.Int32
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		calls.Add(1)
		return newUpstreamResponse(req, http.StatusInternalServerError, nil, []byte("unexpected")), nil
	})
	app, cookie := mediaTestApp(t, rt)

	for _, size := range []string{"0", "31", "2049", "abc", "32.5", "-1", ""} {
		res := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1?size="+size, "",
			map[string]string{"Cookie": cookie})
		if res.Code != http.StatusBadRequest {
			t.Fatalf("size=%q status = %d, want 400; body = %s", size, res.Code, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "invalid_request" {
			t.Fatalf("size=%q code = %q, want invalid_request", size, code)
		}
	}
	if got := calls.Load(); got != 0 {
		t.Fatalf("upstream calls = %d, want 0", got)
	}
}

func TestMusicMediaCoverUpstreamErrors(t *testing.T) {
	mode := "429"
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		switch mode {
		case "429":
			headers.Set("Retry-After", "9")
			return newUpstreamResponse(req, http.StatusTooManyRequests, headers, []byte("slow")), nil
		case "429-no-header":
			return newUpstreamResponse(req, http.StatusTooManyRequests, headers, []byte("slow")), nil
		case "404":
			return newUpstreamResponse(req, http.StatusNotFound, headers, []byte("none")), nil
		default:
			return newUpstreamResponse(req, http.StatusInternalServerError, headers, []byte("err")), nil
		}
	})
	app, cookie := mediaTestApp(t, rt)

	r429 := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r429.Code != http.StatusTooManyRequests {
		t.Fatalf("429 status = %d, want 429", r429.Code)
	}
	body429 := decodeJSON(t, r429)
	if code := errorCode(t, body429); code != "rate_limited" {
		t.Fatalf("429 code = %q, want rate_limited", code)
	}
	if msg := errorMessage(t, body429); msg != "封面请求过于频繁，请稍后重试" {
		t.Fatalf("429 message = %q", msg)
	}
	if got := r429.Header().Get("Retry-After"); got != "9" {
		t.Fatalf("429 Retry-After = %q, want 9", got)
	}
	if got := r429.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("429 Cache-Control = %q, want empty", got)
	}

	mode = "429-no-header"
	r429b := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r429b.Code != http.StatusTooManyRequests {
		t.Fatalf("429-no-header status = %d, want 429", r429b.Code)
	}
	if got := r429b.Header().Get("Retry-After"); got != "5" {
		t.Fatalf("429-no-header Retry-After = %q, want 5", got)
	}

	mode = "404"
	r404 := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r404.Code != http.StatusNotFound {
		t.Fatalf("404 status = %d, want 404", r404.Code)
	}
	if code := errorCode(t, decodeJSON(t, r404)); code != "not_found" {
		t.Fatalf("404 code = %q, want not_found", code)
	}
	if got := r404.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("404 Cache-Control = %q, want empty", got)
	}

	mode = "500"
	r502 := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r502.Code != http.StatusBadGateway {
		t.Fatalf("500 status = %d, want 502", r502.Code)
	}
	if code := errorCode(t, decodeJSON(t, r502)); code != "navidrome_error" {
		t.Fatalf("500 code = %q, want navidrome_error", code)
	}
	if got := r502.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("500 Cache-Control = %q, want empty", got)
	}
}

func TestMusicMediaRequiresAuthAndBinding(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	for _, path := range []string{"/api/tracks/t1/audio", "/api/cover/c1"} {
		unauth := doRequest(t, app.Handler, http.MethodGet, path, "", nil)
		if unauth.Code != http.StatusUnauthorized {
			t.Fatalf("%s unauth status = %d, want 401", path, unauth.Code)
		}
	}
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	for _, path := range []string{"/api/tracks/t1/audio", "/api/cover/c1"} {
		unbound := doRequest(t, app.Handler, http.MethodGet, path, "",
			map[string]string{"Cookie": cookie})
		if unbound.Code != http.StatusConflict {
			t.Fatalf("%s unbound status = %d, want 409", path, unbound.Code)
		}
		if code := errorCode(t, decodeJSON(t, unbound)); code != "navidrome_not_bound" {
			t.Fatalf("%s unbound code = %q, want navidrome_not_bound", path, code)
		}
	}
}

func TestMusicMediaAudioJSONFailureEnvelope(t *testing.T) {
	code := 40
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		headers.Set("Content-Type", "application/json; charset=utf-8")
		return newUpstreamResponse(req, http.StatusOK, headers, failedMediaJSON(code, "failed")), nil
	})
	app, cookie := mediaTestApp(t, rt)

	r40 := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if r40.Code != http.StatusBadGateway {
		t.Fatalf("code 40 status = %d, want 502", r40.Code)
	}
	if ct := r40.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Fatalf("code 40 Content-Type = %q, want application/json", ct)
	}
	if got := r40.Header().Get("Cache-Control"); got == "private, max-age=0" {
		t.Fatalf("code 40 Cache-Control = %q, must not be private, max-age=0", got)
	}
	if errCode := errorCode(t, decodeJSON(t, r40)); errCode != "navidrome_auth_failed" {
		t.Fatalf("code 40 error = %q, want navidrome_auth_failed", errCode)
	}

	code = 70
	r70 := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if r70.Code != http.StatusNotFound {
		t.Fatalf("code 70 status = %d, want 404", r70.Code)
	}
	if got := r70.Header().Get("Cache-Control"); got == "private, max-age=0" {
		t.Fatalf("code 70 Cache-Control = %q, must not be private, max-age=0", got)
	}
	if errCode := errorCode(t, decodeJSON(t, r70)); errCode != "not_found" {
		t.Fatalf("code 70 error = %q, want not_found", errCode)
	}
}

func TestMusicMediaAudioJSONUnreachable(t *testing.T) {
	payload := []byte(`{"unexpected":true}`)
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		headers.Set("Content-Type", "application/json")
		return newUpstreamResponse(req, http.StatusOK, headers, payload), nil
	})
	app, cookie := mediaTestApp(t, rt)

	badShape := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if badShape.Code != http.StatusBadGateway {
		t.Fatalf("bad shape status = %d, want 502", badShape.Code)
	}
	if code := errorCode(t, decodeJSON(t, badShape)); code != "navidrome_unreachable" {
		t.Fatalf("bad shape code = %q, want navidrome_unreachable", code)
	}

	payload = []byte(`{not-json`)
	badJSON := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if badJSON.Code != http.StatusBadGateway {
		t.Fatalf("bad JSON status = %d, want 502", badJSON.Code)
	}
	if code := errorCode(t, decodeJSON(t, badJSON)); code != "navidrome_unreachable" {
		t.Fatalf("bad JSON code = %q, want navidrome_unreachable", code)
	}
}

func TestMusicMediaAudioUpstream401(t *testing.T) {
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		return newUpstreamResponse(req, http.StatusUnauthorized, nil, []byte("denied")), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", res.Code)
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_auth_failed" {
		t.Fatalf("code = %q, want navidrome_auth_failed", code)
	}
}

func TestMusicMediaCoverJSONFailureEnvelope(t *testing.T) {
	code := 40
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		headers := make(http.Header)
		headers.Set("Content-Type", "application/json; charset=utf-8")
		return newUpstreamResponse(req, http.StatusOK, headers, failedMediaJSON(code, "failed")), nil
	})
	app, cookie := mediaTestApp(t, rt)

	r40 := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r40.Code != http.StatusBadGateway {
		t.Fatalf("code 40 status = %d, want 502", r40.Code)
	}
	if got := r40.Header().Get("Cache-Control"); got == "private, max-age=86400" {
		t.Fatalf("code 40 Cache-Control = %q, must not be cached", got)
	}
	if errCode := errorCode(t, decodeJSON(t, r40)); errCode != "navidrome_auth_failed" {
		t.Fatalf("code 40 error = %q, want navidrome_auth_failed", errCode)
	}

	code = 70
	r70 := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if r70.Code != http.StatusNotFound {
		t.Fatalf("code 70 status = %d, want 404", r70.Code)
	}
	if got := r70.Header().Get("Cache-Control"); got == "private, max-age=86400" {
		t.Fatalf("code 70 Cache-Control = %q, must not be cached", got)
	}
	if errCode := errorCode(t, decodeJSON(t, r70)); errCode != "not_found" {
		t.Fatalf("code 70 error = %q, want not_found", errCode)
	}
}

func TestMusicMediaCoverUpstream401(t *testing.T) {
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		return newUpstreamResponse(req, http.StatusUnauthorized, nil, []byte("denied")), nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502", res.Code)
	}
	if got := res.Header().Get("Cache-Control"); got != "" {
		t.Fatalf("Cache-Control = %q, want empty", got)
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_auth_failed" {
		t.Fatalf("code = %q, want navidrome_auth_failed", code)
	}
}

type trackingBody struct {
	data        []byte
	pos         int
	closed      bool
	closedEarly bool
}

func (b *trackingBody) Read(p []byte) (int, error) {
	if b.pos >= len(b.data) {
		return 0, io.EOF
	}
	n := copy(p, b.data[b.pos:])
	b.pos += n
	return n, nil
}

func (b *trackingBody) Close() error {
	b.closed = true
	if b.pos < len(b.data) {
		b.closedEarly = true
	}
	return nil
}

func TestMusicMediaUpstreamErrorClosesBody(t *testing.T) {
	var coverBody, audioBody *trackingBody
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		body := &trackingBody{data: []byte{1, 2, 3}}
		if strings.HasSuffix(req.URL.Path, "/rest/getCoverArt") {
			coverBody = body
		} else {
			audioBody = body
		}
		return &http.Response{
			StatusCode: http.StatusInternalServerError,
			Status:     http.StatusText(http.StatusInternalServerError),
			Header:     make(http.Header),
			Body:       body,
			Request:    req,
		}, nil
	})
	app, cookie := mediaTestApp(t, rt)

	coverRes := doRequest(t, app.Handler, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	if coverRes.Code != http.StatusBadGateway {
		t.Fatalf("cover status = %d, want 502", coverRes.Code)
	}
	if coverBody == nil || !coverBody.closed {
		t.Fatal("cover error path must close upstream body")
	}

	audioRes := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie})
	if audioRes.Code != http.StatusBadGateway {
		t.Fatalf("audio status = %d, want 502", audioRes.Code)
	}
	if audioBody == nil || !audioBody.closed {
		t.Fatal("audio error path must close upstream body")
	}
}

func TestMusicMedia416DoesNotCloseBodyEarly(t *testing.T) {
	var body *trackingBody
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		body = &trackingBody{data: []byte{7, 8}}
		headers := make(http.Header)
		headers.Set("Content-Range", "bytes */1000")
		headers.Set("Accept-Ranges", "bytes")
		return &http.Response{
			StatusCode: http.StatusRequestedRangeNotSatisfiable,
			Status:     http.StatusText(http.StatusRequestedRangeNotSatisfiable),
			Header:     headers,
			Body:       body,
			Request:    req,
		}, nil
	})
	app, cookie := mediaTestApp(t, rt)

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/audio", "",
		map[string]string{"Cookie": cookie, "Range": "bytes=2000-"})
	if res.Code != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("status = %d, want 416", res.Code)
	}
	if !bytes.Equal(res.Body.Bytes(), []byte{7, 8}) {
		t.Fatalf("body = %v, want [7 8]", res.Body.Bytes())
	}
	if body == nil {
		t.Fatal("upstream was not called")
	}
	if body.closedEarly {
		t.Fatal("416 passthrough closed upstream body before streaming it")
	}
	if !body.closed {
		t.Fatal("416 passthrough must close upstream body after copy")
	}
}

func TestMusicMediaCoverTimeoutReturnsUnreachable(t *testing.T) {
	blocked := make(chan struct{})
	defer close(blocked)
	rt := roundTripFunc(func(req *http.Request) (*http.Response, error) {
		select {
		case <-req.Context().Done():
			return nil, req.Context().Err()
		case <-blocked:
			return nil, req.Context().Err()
		}
	})
	app := testutil.MakeTestApp(t, nil, &http.Client{Transport: rt})
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	mux := http.NewServeMux()
	routes.RegisterMusic(mux, routes.MusicDeps{
		Config:       app.Config,
		Users:        app.App.Users,
		Sessions:     app.App.Sessions,
		HTTPClient:   &http.Client{Transport: rt},
		CoverTimeout: 50 * time.Millisecond,
	})

	start := time.Now()
	res := doRequest(t, mux, http.MethodGet, "/api/cover/c1", "",
		map[string]string{"Cookie": cookie})
	elapsed := time.Since(start)
	if res.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502; body = %s", res.Code, res.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_unreachable" {
		t.Fatalf("code = %q, want navidrome_unreachable", code)
	}
	if elapsed > 2*time.Second {
		t.Fatalf("cover timeout took %v, want well under 2s", elapsed)
	}
}
