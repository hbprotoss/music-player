package routes

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// AuthDeps holds the dependencies of the auth routes.
type AuthDeps struct {
	Config   config.Config
	Users    *users.Repo
	Sessions *auth.SessionRepo
	Limiter  *auth.LoginRateLimiter
	Sleep    func(time.Duration)
}

type loginInput struct {
	username string
	password string
	remember bool
}

type loginResponse struct {
	User  users.PublicUser `json:"user"`
	Token string           `json:"token,omitempty"`
}

type userResponse struct {
	User users.PublicUser `json:"user"`
}

type authRoutes struct {
	deps                  AuthDeps
	passwordVerifications *auth.Semaphore
}

func decodeJSONBody(r *http.Request) (any, bool) {
	data, err := io.ReadAll(r.Body)
	if err != nil {
		return nil, false
	}
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, false
	}
	return raw, true
}

func writeInvalidRequest(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusBadRequest, "invalid_request", "请求参数不合法")
}

func parseLoginBody(raw any) (loginInput, bool) {
	var input loginInput
	body, ok := raw.(map[string]any)
	if !ok {
		return input, false
	}

	usernameValue, ok := body["username"]
	if !ok {
		return input, false
	}
	username, ok := usernameValue.(string)
	if !ok || strings.TrimSpace(username) == "" {
		return input, false
	}

	passwordValue, ok := body["password"]
	if !ok {
		return input, false
	}
	password, ok := passwordValue.(string)
	if !ok || password == "" {
		return input, false
	}

	remember := false
	if rememberValue, exists := body["remember"]; exists {
		parsed, ok := rememberValue.(bool)
		if !ok {
			return input, false
		}
		remember = parsed
	}

	return loginInput{
		username: strings.TrimSpace(username),
		password: password,
		remember: remember,
	}, true
}

// RegisterAuth registers the login, logout and session routes.
func RegisterAuth(mux *http.ServeMux, deps AuthDeps) {
	passwordVerifications, err := auth.NewSemaphore(4)
	if err != nil {
		panic(err)
	}
	routes := &authRoutes{deps: deps, passwordVerifications: passwordVerifications}
	mux.Handle("POST /api/auth/login", httpx.Adapter(routes.login))
	mux.Handle("POST /api/auth/logout", httpx.Adapter(routes.logout))
	requireAuth := auth.RequireAuth(deps.Users, deps.Sessions)
	mux.Handle("GET /api/auth/session", requireAuth(httpx.Adapter(routes.session)))
}

func (a *authRoutes) login(w http.ResponseWriter, r *http.Request) error {
	raw, ok := decodeJSONBody(r)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	input, ok := parseLoginBody(raw)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}

	key := auth.ClientIP(r, a.deps.Config.TrustProxy) + ":" + strings.ToLower(strings.TrimSpace(input.username))
	// Consume an attempt synchronously before any password verification so
	// concurrent requests cannot bypass the login rate limit.
	limit := a.deps.Limiter.Attempt(key)
	if limit.Blocked {
		retryAfter := limit.RetryAfterSeconds
		if retryAfter <= 0 {
			retryAfter = 60
		}
		w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
		httpx.WriteError(w, http.StatusTooManyRequests, "rate_limited", "登录尝试过于频繁，请稍后再试")
		return nil
	}

	failLogin := func() error {
		if a.deps.Sleep != nil {
			a.deps.Sleep(time.Duration(a.deps.Config.LoginFailureDelayMs) * time.Millisecond)
		}
		httpx.WriteError(w, http.StatusUnauthorized, "invalid_credentials", "用户名或密码错误")
		return nil
	}

	user, err := a.deps.Users.FindByUsername(input.username)
	if err != nil {
		return err
	}
	if user == nil || !user.Active {
		return failLogin()
	}

	var passwordOk bool
	if err := a.passwordVerifications.Run(func() error {
		passwordOk = security.VerifyPassword(user.PasswordHash, input.password)
		return nil
	}); err != nil {
		return err
	}
	if !passwordOk {
		return failLogin()
	}

	a.deps.Limiter.Reset(key)
	ttlSeconds := a.deps.Config.SessionTTLSeconds
	var maxAgeSeconds *int
	if input.remember {
		ttlSeconds = a.deps.Config.RememberSessionTTLSeconds
		rememberTTL := a.deps.Config.RememberSessionTTLSeconds
		maxAgeSeconds = &rememberTTL
	}
	token, _, err := a.deps.Sessions.Create(user.ID, ttlSeconds)
	if err != nil {
		return err
	}
	auth.SetSessionCookie(w, token, a.deps.Config.CookieSecure, maxAgeSeconds)

	response := loginResponse{User: users.ToPublicUser(*user)}
	if r.Header.Get("X-Session-Token") == "1" {
		response.Token = token
	}
	httpx.WriteJSON(w, http.StatusOK, response)
	return nil
}

func (a *authRoutes) logout(w http.ResponseWriter, r *http.Request) error {
	token := auth.ReadSessionToken(r)
	if token != "" {
		if err := a.deps.Sessions.Delete(token); err != nil {
			return err
		}
	}
	auth.ClearSessionCookie(w, a.deps.Config.CookieSecure)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *authRoutes) session(w http.ResponseWriter, r *http.Request) error {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(user)})
	return nil
}
