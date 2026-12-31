package auth

import (
	"net/http"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/config"
)

const (
	corsAllowMethods  = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
	corsAllowHeaders  = "Content-Type, Authorization, X-Session-Token, Range, If-Range"
	corsExposeHeaders = "Content-Range, Accept-Ranges, Retry-After"
)

// CORS allows whitelisted origins to call /api/* endpoints cross-origin and
// answers preflight requests. Non-/api/ paths pass through untouched.
func CORS(cfg config.Config) func(http.Handler) http.Handler {
	allowed := originSet(cfg.AllowedOrigins)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, "/api/") {
				next.ServeHTTP(w, r)
				return
			}
			origins := r.Header.Values("Origin")
			if len(origins) == 0 || !allowed[origins[0]] {
				next.ServeHTTP(w, r)
				return
			}
			origin := origins[0]
			header := w.Header()
			header.Set("Access-Control-Allow-Origin", origin)
			header.Set("Access-Control-Allow-Credentials", "true")
			header.Set("Access-Control-Expose-Headers", corsExposeHeaders)
			header.Set("Vary", "Origin")
			if strings.EqualFold(r.Method, http.MethodOptions) {
				header.Set("Access-Control-Allow-Methods", corsAllowMethods)
				header.Set("Access-Control-Allow-Headers", corsAllowHeaders)
				header.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func originSet(origins []string) map[string]bool {
	set := make(map[string]bool, len(origins))
	for _, origin := range origins {
		set[origin] = true
	}
	return set
}
