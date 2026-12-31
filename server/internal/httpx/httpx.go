package httpx

import (
	"bytes"
	"encoding/json"
	"errors"
	"log"
	"net/http"

	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

type errorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type errorBody struct {
	Error errorDetail `json:"error"`
}

// WriteJSON writes v as JSON with the given status code.
// HTML escaping is disabled and no trailing newline is written.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	data := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	w.Header().Set("Content-Type", "application/json; charset=UTF-8")
	w.WriteHeader(status)
	_, _ = w.Write(data)
}

// WriteError writes the standard error envelope.
func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, errorBody{Error: errorDetail{Code: code, Message: message}})
}

// HandlerFunc is an HTTP handler that may return an error for Adapter to map.
type HandlerFunc func(w http.ResponseWriter, r *http.Request) error

// Adapter converts a HandlerFunc into an http.Handler, mapping Subsonic errors
// and logging any other error as an internal server error.
func Adapter(h HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := h(w, r); err != nil {
			var subsonicErr *navidrome.SubsonicError
			if errors.As(err, &subsonicErr) {
				MapNavidromeError(w, subsonicErr)
				return
			}
			log.Println(err)
			WriteError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		}
	})
}

// MapNavidromeError maps a SubsonicError to the public error envelope.
func MapNavidromeError(w http.ResponseWriter, err *navidrome.SubsonicError) {
	if err.Kind == "unreachable" {
		WriteError(w, http.StatusBadGateway, "navidrome_unreachable", "无法连接 Navidrome 服务")
		return
	}
	if err.Code != nil {
		switch *err.Code {
		case 40, 42, 43, 44:
			WriteError(w, http.StatusBadGateway, "navidrome_auth_failed", "Navidrome 凭据无效，请重新绑定")
			return
		case 50:
			WriteError(w, http.StatusForbidden, "navidrome_forbidden", "Navidrome 账号无权限执行此操作")
			return
		case 70:
			WriteError(w, http.StatusNotFound, "not_found", "内容不存在")
			return
		}
	}
	WriteError(w, http.StatusBadGateway, "navidrome_error", "Navidrome 请求失败")
}
