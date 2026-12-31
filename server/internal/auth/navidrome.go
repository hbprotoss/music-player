package auth

import (
	"context"
	"net/http"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/security"
)

// NavidromeCredentials holds the decrypted Navidrome credentials for a request.
type NavidromeCredentials struct {
	Username string
	APIKey   string
}

type navidromeContextKey struct{}

// RequireNavidromeBinding decrypts the user's Navidrome API key and stores the
// credentials in the context. It must run after RequireAuth.
func RequireNavidromeBinding(cfg config.Config) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, ok := UserFromContext(r.Context())
			if !ok {
				httpx.WriteError(w, http.StatusConflict, "navidrome_not_bound",
					"当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定")
				return
			}
			username := ""
			if user.NavidromeUsername != nil {
				username = strings.TrimSpace(*user.NavidromeUsername)
			}
			apiKeyEnc := ""
			if user.NavidromeAPIKeyEnc != nil {
				apiKeyEnc = strings.TrimSpace(*user.NavidromeAPIKeyEnc)
			}
			if username == "" || apiKeyEnc == "" {
				httpx.WriteError(w, http.StatusConflict, "navidrome_not_bound",
					"当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定")
				return
			}
			apiKey, err := security.DecryptSecret(apiKeyEnc, cfg.SessionSecret)
			if err != nil || apiKey == "" {
				httpx.WriteError(w, http.StatusConflict, "navidrome_not_bound",
					"当前账号尚未绑定 Navidrome 或绑定已失效，请联系管理员重新绑定")
				return
			}
			ctx := context.WithValue(r.Context(), navidromeContextKey{}, NavidromeCredentials{
				Username: username,
				APIKey:   apiKey,
			})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// NavidromeFromContext returns the credentials stored by RequireNavidromeBinding.
func NavidromeFromContext(ctx context.Context) (NavidromeCredentials, bool) {
	creds, ok := ctx.Value(navidromeContextKey{}).(NavidromeCredentials)
	return creds, ok
}
