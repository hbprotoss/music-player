package httpx_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

func TestWriteJSONSetsContentTypeAndNoTrailingNewline(t *testing.T) {
	rec := httptest.NewRecorder()
	httpx.WriteJSON(rec, http.StatusCreated, map[string]string{"html": "<b>&</b>"})

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusCreated)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/json; charset=UTF-8" {
		t.Fatalf("Content-Type = %q", got)
	}
	const want = `{"html":"<b>&</b>"}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
	if strings.HasSuffix(rec.Body.String(), "\n") {
		t.Fatal("body has trailing newline")
	}
}

func TestWriteErrorShape(t *testing.T) {
	rec := httptest.NewRecorder()
	httpx.WriteError(rec, http.StatusBadRequest, "bad_request", "出错了")

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d", rec.Code)
	}
	const want = `{"error":{"code":"bad_request","message":"出错了"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestAdapterPassesThroughSuccess(t *testing.T) {
	h := httpx.Adapter(func(w http.ResponseWriter, r *http.Request) error {
		httpx.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return nil
	})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/x", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	if got := rec.Body.String(); got != `{"ok":true}` {
		t.Fatalf("body = %q", got)
	}
}

func TestAdapterMapsSubsonicError(t *testing.T) {
	code := 70
	h := httpx.Adapter(func(w http.ResponseWriter, r *http.Request) error {
		return &navidrome.SubsonicError{Kind: "failed", Code: &code, Message: "upstream secret detail"}
	})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/x", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	const want = `{"error":{"code":"not_found","message":"内容不存在"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestAdapterMapsGenericErrorToInternal(t *testing.T) {
	h := httpx.Adapter(func(w http.ResponseWriter, r *http.Request) error {
		return errors.New("secret internal detail")
	})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/x", nil))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rec.Code)
	}
	const want = `{"error":{"code":"internal_error","message":"服务器内部错误"}}`
	if got := rec.Body.String(); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
	if strings.Contains(rec.Body.String(), "secret internal detail") {
		t.Fatal("internal error detail leaked")
	}
}
