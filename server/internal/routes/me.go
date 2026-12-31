package routes

import (
	"net/http"
	"slices"
	"strings"
	"unicode/utf16"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// MeDeps holds the dependencies of the profile routes.
type MeDeps struct {
	Users    *users.Repo
	Sessions *auth.SessionRepo
}

type meRoutes struct {
	deps MeDeps
}

func parseProfilePatch(raw any) (users.ProfilePatch, bool) {
	var patch users.ProfilePatch
	body, ok := raw.(map[string]any)
	if !ok {
		return patch, false
	}

	if value, exists := body["displayName"]; exists {
		displayName, ok := value.(string)
		if !ok {
			return patch, false
		}
		displayName = strings.TrimSpace(displayName)
		// Match JavaScript String.length, which counts UTF-16 code units.
		length := len(utf16.Encode([]rune(displayName)))
		if length < 1 || length > 40 {
			return patch, false
		}
		patch.DisplayName = &displayName
	}

	if value, exists := body["avatar"]; exists {
		avatar, ok := value.(string)
		if !ok || !slices.Contains(users.AvatarIDs, avatar) {
			return patch, false
		}
		patch.Avatar = &avatar
	}

	if patch.DisplayName == nil && patch.Avatar == nil {
		return patch, false
	}
	return patch, true
}

// RegisterMe registers GET/PUT /api/me and a protected subtree fallback.
func RegisterMe(mux *http.ServeMux, deps MeDeps) {
	routes := &meRoutes{deps: deps}
	requireAuth := auth.RequireAuth(deps.Users, deps.Sessions)
	mux.Handle("GET /api/me", requireAuth(httpx.Adapter(routes.get)))
	mux.Handle("PUT /api/me", requireAuth(httpx.Adapter(routes.put)))
	mux.Handle("/api/me/", requireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "接口不存在")
	})))
}

func (m *meRoutes) get(w http.ResponseWriter, r *http.Request) error {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(user)})
	return nil
}

func (m *meRoutes) put(w http.ResponseWriter, r *http.Request) error {
	raw, ok := decodeJSONBody(r)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	patch, ok := parseProfilePatch(raw)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
		return nil
	}
	updated, err := m.deps.Users.UpdateProfile(user.ID, patch)
	if err != nil {
		return err
	}
	if updated == nil {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(*updated)})
	return nil
}
