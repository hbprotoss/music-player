package auth

import (
	"context"
	"log"
	"net/http"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/users"
)

type userContextKey struct{}
type tokenContextKey struct{}

// RequireAuth validates the session token and stores the active user and token in the context.
func RequireAuth(usersRepo *users.Repo, sessions *SessionRepo) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			token := ReadSessionToken(r)
			var (
				session *SessionInfo
				user    *users.UserRecord
				err     error
			)
			if token != "" {
				session, err = sessions.Find(token)
			}
			if err == nil && session != nil {
				user, err = usersRepo.FindByID(session.UserID)
			}
			if err != nil {
				log.Println(err)
				httpx.WriteError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
				return
			}
			if token == "" || session == nil || user == nil || !user.Active {
				httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
				return
			}
			ctx := context.WithValue(r.Context(), userContextKey{}, *user)
			ctx = context.WithValue(ctx, tokenContextKey{}, token)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// RequireAdmin rejects requests whose authenticated user is not an admin.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := UserFromContext(r.Context())
		if !ok || user.Role != users.RoleAdmin {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "无权限执行此操作")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// UserFromContext returns the authenticated user stored by RequireAuth.
func UserFromContext(ctx context.Context) (users.UserRecord, bool) {
	user, ok := ctx.Value(userContextKey{}).(users.UserRecord)
	return user, ok
}

// TokenFromContext returns the session token stored by RequireAuth.
func TokenFromContext(ctx context.Context) string {
	token, _ := ctx.Value(tokenContextKey{}).(string)
	return token
}
