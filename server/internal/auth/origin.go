package auth

import (
	"net/http"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/httpx"
)

var unsafeMethods = map[string]bool{
	http.MethodPost:   true,
	http.MethodPut:    true,
	http.MethodPatch:  true,
	http.MethodDelete: true,
}

// OriginGuard rejects unsafe /api/* requests whose Origin header is not whitelisted.
func OriginGuard(cfg config.Config) func(http.Handler) http.Handler {
	allowed := originSet(cfg.AllowedOrigins)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, "/api/") {
				next.ServeHTTP(w, r)
				return
			}
			if unsafeMethods[strings.ToUpper(r.Method)] {
				if origins := r.Header.Values("Origin"); len(origins) > 0 && !allowed[origins[0]] {
					httpx.WriteError(w, http.StatusForbidden, "origin_not_allowed", "请求来源不被允许")
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}
