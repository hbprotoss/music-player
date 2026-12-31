package routes

import (
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

const (
	coverDefaultSize = 512
	coverMinSize     = 32
	coverMaxSize     = 2048
)

func copySelectedHeaders(dst http.Header, src http.Header, names ...string) {
	for _, name := range names {
		if value := src.Get(name); value != "" {
			dst.Set(name, value)
		}
	}
}

func closeResponseBody(resp *http.Response) {
	if resp != nil && resp.Body != nil {
		_ = resp.Body.Close()
	}
}

func isJSONContentType(value string) bool {
	mime := strings.ToLower(strings.TrimSpace(strings.SplitN(value, ";", 2)[0]))
	return mime == "application/json" || mime == "text/json"
}

// inspectMediaSuccess inspects a 2xx media response. When the upstream
// responded with a Subsonic JSON envelope it returns the mapped error and
// closes the body; otherwise it returns nil and leaves the body open for
// streaming.
func inspectMediaSuccess(resp *http.Response) error {
	if !isJSONContentType(resp.Header.Get("Content-Type")) {
		return nil
	}
	body, err := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if err != nil {
		return &navidrome.SubsonicError{Kind: "unreachable", Message: "Navidrome 响应不是合法 JSON"}
	}
	var payload any
	if err := json.Unmarshal(body, &payload); err != nil {
		return &navidrome.SubsonicError{Kind: "unreachable", Message: "Navidrome 响应不是合法 JSON"}
	}
	root, _ := payload.(map[string]any)
	subsonic, _ := root["subsonic-response"].(map[string]any)
	if subsonic == nil {
		return &navidrome.SubsonicError{Kind: "unreachable", Message: "Navidrome 响应格式不正确"}
	}
	errorRec, _ := subsonic["error"].(map[string]any)
	var code *int
	if num, ok := errorRec["code"].(float64); ok &&
		num == math.Trunc(num) && num >= math.MinInt32 && num <= math.MaxInt32 {
		n := int(num)
		code = &n
	}
	message := "Navidrome 请求失败"
	if msg, ok := errorRec["message"].(string); ok && msg != "" {
		message = msg
	}
	status, _ := subsonic["status"].(string)
	if status == "failed" || (status != "ok" && errorRec != nil) {
		return &navidrome.SubsonicError{Kind: "failed", Code: code, Message: message}
	}
	return &navidrome.SubsonicError{Kind: "unreachable", Message: "Navidrome 响应格式不正确"}
}

func upstreamFailure(w http.ResponseWriter, resp *http.Response) {
	switch resp.StatusCode {
	case http.StatusNotFound:
		notFound(w)
	case http.StatusTooManyRequests:
		if retryAfter := resp.Header.Get("Retry-After"); retryAfter != "" {
			w.Header().Set("Retry-After", retryAfter)
		}
		httpx.WriteError(w, http.StatusTooManyRequests, "rate_limited", "请求过于频繁，请稍后重试")
	default:
		httpx.WriteError(w, http.StatusBadGateway, "navidrome_error", "Navidrome 请求失败")
	}
}

func mediaUpstreamFailure(w http.ResponseWriter, resp *http.Response) {
	closeResponseBody(resp)
	if resp.StatusCode == http.StatusUnauthorized {
		code := 40
		httpx.MapNavidromeError(w, &navidrome.SubsonicError{
			Kind:    "failed",
			Code:    &code,
			Message: "Navidrome 凭据无效，请重新绑定",
		})
		return
	}
	upstreamFailure(w, resp)
}

func (h *musicHandler) cover(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("coverArtId")
	rawSize, present := queryValue(r, "size")
	size, ok := parseInteger(rawSize, present, coverDefaultSize, coverMinSize, coverMaxSize)
	if !ok {
		invalidRequest(w)
		return nil
	}

	ctx, cancel := context.WithTimeout(r.Context(), h.deps.CoverTimeout)
	defer cancel()
	resp, err := h.client.Raw(ctx, "getCoverArt", map[string]any{"id": id, "size": size}, h.creds(r), nil)
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if resp.StatusCode == http.StatusTooManyRequests {
			closeResponseBody(resp)
			retryAfter := resp.Header.Get("Retry-After")
			if retryAfter == "" {
				retryAfter = "5"
			}
			w.Header().Set("Retry-After", retryAfter)
			httpx.WriteError(w, http.StatusTooManyRequests, "rate_limited", "封面请求过于频繁，请稍后重试")
			return nil
		}
		mediaUpstreamFailure(w, resp)
		return nil
	}
	if mediaErr := inspectMediaSuccess(resp); mediaErr != nil {
		return mediaErr
	}
	defer closeResponseBody(resp)
	copySelectedHeaders(w.Header(), resp.Header, "Content-Type", "Content-Length")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, resp.Body)
	return nil
}

func (h *musicHandler) audio(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	forwarded := make(http.Header)
	if values := r.Header.Values("Range"); len(values) > 0 {
		forwarded.Set("Range", strings.Join(values, ", "))
	}
	if values := r.Header.Values("If-Range"); len(values) > 0 {
		forwarded.Set("If-Range", strings.Join(values, ", "))
	}

	resp, err := h.client.Raw(r.Context(), "download", map[string]any{"id": id}, h.creds(r), forwarded)
	if err != nil {
		return err
	}
	if resp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
		defer closeResponseBody(resp)
		copySelectedHeaders(w.Header(), resp.Header, "Content-Range", "Accept-Ranges")
		w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
		_, _ = io.Copy(w, resp.Body)
		return nil
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		mediaUpstreamFailure(w, resp)
		return nil
	}
	if mediaErr := inspectMediaSuccess(resp); mediaErr != nil {
		return mediaErr
	}
	defer closeResponseBody(resp)
	copySelectedHeaders(w.Header(), resp.Header,
		"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified")
	w.Header().Set("Cache-Control", "private, max-age=0")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
	return nil
}
