package routes

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// AdminDeps holds the dependencies of the admin routes.
type AdminDeps struct {
	Config     config.Config
	Users      *users.Repo
	Sessions   *auth.SessionRepo
	HTTPClient *http.Client
}

type adminRoutes struct {
	deps AdminDeps
}

type adminListResponse struct {
	Users []users.PublicUser `json:"users"`
}

type createUserInput struct {
	username    string
	displayName string
	password    string
}

type adminPatchInput struct {
	displayName *string
	active      *bool
	password    *string
}

type bindingInput struct {
	username string
	apiKey   string
}

var userIDPattern = regexp.MustCompile(`^[1-9]\d*$`)

const maxSafeInteger = 1<<53 - 1

func utf16Length(s string) int {
	return len(utf16.Encode([]rune(s)))
}

func writeInvalidRequestMessage(w http.ResponseWriter, message string) {
	httpx.WriteError(w, http.StatusBadRequest, "invalid_request", message)
}

func writeUserNotFound(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusNotFound, "user_not_found", "用户不存在")
}

func parseUserID(raw string) (int64, bool) {
	if !userIDPattern.MatchString(raw) {
		return 0, false
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id > maxSafeInteger {
		return 0, false
	}
	return id, true
}

func parseCreateBody(raw any) (createUserInput, string, bool) {
	var input createUserInput
	body, ok := raw.(map[string]any)
	if !ok {
		return input, "请求参数不合法", false
	}

	usernameValue, ok := body["username"].(string)
	if !ok || strings.TrimSpace(usernameValue) == "" {
		return input, "用户名不能为空", false
	}
	input.username = strings.TrimSpace(usernameValue)

	input.displayName = input.username
	if value, exists := body["displayName"]; exists {
		displayName, ok := value.(string)
		if !ok {
			return input, "显示名格式不正确", false
		}
		displayName = strings.TrimSpace(displayName)
		if length := utf16Length(displayName); length < 1 || length > 40 {
			return input, "显示名长度需为 1–40 个字符", false
		}
		input.displayName = displayName
	}

	passwordValue, ok := body["password"].(string)
	if !ok {
		return input, "密码格式不正确", false
	}
	if passwordError := security.ValidatePassword(passwordValue); passwordError != "" {
		return input, passwordError, false
	}
	input.password = passwordValue

	return input, "", true
}

func parsePatchBody(raw any) (adminPatchInput, string, bool) {
	var patch adminPatchInput
	body, ok := raw.(map[string]any)
	if !ok {
		return patch, "请求参数不合法", false
	}

	if value, exists := body["displayName"]; exists {
		displayName, ok := value.(string)
		if !ok {
			return patch, "显示名格式不正确", false
		}
		displayName = strings.TrimSpace(displayName)
		if length := utf16Length(displayName); length < 1 || length > 40 {
			return patch, "显示名长度需为 1–40 个字符", false
		}
		patch.displayName = &displayName
	}

	if value, exists := body["active"]; exists {
		active, ok := value.(bool)
		if !ok {
			return patch, "启用状态格式不正确", false
		}
		patch.active = &active
	}

	if value, exists := body["password"]; exists {
		password, ok := value.(string)
		if !ok {
			return patch, "密码格式不正确", false
		}
		if passwordError := security.ValidatePassword(password); passwordError != "" {
			return patch, passwordError, false
		}
		patch.password = &password
	}

	if patch.displayName == nil && patch.active == nil && patch.password == nil {
		return patch, "请求参数不合法", false
	}
	return patch, "", true
}

func parseBindingBody(raw any) (bindingInput, string, bool) {
	var input bindingInput
	body, ok := raw.(map[string]any)
	if !ok {
		return input, "请求参数不合法", false
	}

	usernameValue, ok := body["username"].(string)
	if !ok || strings.TrimSpace(usernameValue) == "" {
		return input, "Navidrome 用户名不能为空", false
	}

	apiKeyValue, ok := body["apiKey"].(string)
	if !ok {
		return input, "API key 格式不正确", false
	}
	apiKey := strings.TrimSpace(apiKeyValue)
	if !strings.HasPrefix(apiKey, "nds_") || utf16Length(apiKey) <= utf16Length("nds_") {
		return input, "API key 必须以 nds_ 开头", false
	}

	input.username = strings.TrimSpace(usernameValue)
	input.apiKey = apiKey
	return input, "", true
}

func isUniqueUsernameError(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "unique constraint failed: users.username")
}

// RegisterAdmin registers the admin user management routes and a protected fallback.
func RegisterAdmin(mux *http.ServeMux, deps AdminDeps) {
	routes := &adminRoutes{deps: deps}
	requireAuth := auth.RequireAuth(deps.Users, deps.Sessions)
	wrap := func(h http.Handler) http.Handler {
		return requireAuth(auth.RequireAdmin(h))
	}
	mux.Handle("GET /api/admin/users", wrap(httpx.Adapter(routes.list)))
	mux.Handle("POST /api/admin/users", wrap(httpx.Adapter(routes.create)))
	mux.Handle("PATCH /api/admin/users/{id}", wrap(httpx.Adapter(routes.patch)))
	mux.Handle("PUT /api/admin/users/{id}/navidrome", wrap(httpx.Adapter(routes.putBinding)))
	mux.Handle("DELETE /api/admin/users/{id}/navidrome", wrap(httpx.Adapter(routes.deleteBinding)))
	mux.Handle("/api/admin/", wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "接口不存在")
	})))
}

func (a *adminRoutes) list(w http.ResponseWriter, r *http.Request) error {
	records, err := a.deps.Users.List()
	if err != nil {
		return err
	}
	public := make([]users.PublicUser, 0, len(records))
	for _, record := range records {
		public = append(public, users.ToPublicUser(record))
	}
	httpx.WriteJSON(w, http.StatusOK, adminListResponse{Users: public})
	return nil
}

func (a *adminRoutes) create(w http.ResponseWriter, r *http.Request) error {
	raw, ok := decodeJSONBody(r)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	input, message, ok := parseCreateBody(raw)
	if !ok {
		writeInvalidRequestMessage(w, message)
		return nil
	}

	existing, err := a.deps.Users.FindByUsername(input.username)
	if err != nil {
		return err
	}
	if existing != nil {
		httpx.WriteError(w, http.StatusConflict, "username_taken", "用户名已被占用")
		return nil
	}

	passwordHash, err := security.HashPassword(input.password)
	if err != nil {
		return err
	}
	user, err := a.deps.Users.Create(users.CreateInput{
		Username:     input.username,
		DisplayName:  input.displayName,
		PasswordHash: passwordHash,
		Role:         users.RoleMember,
	})
	if err != nil {
		if isUniqueUsernameError(err) {
			httpx.WriteError(w, http.StatusConflict, "username_taken", "用户名已被占用")
			return nil
		}
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, userResponse{User: users.ToPublicUser(*user)})
	return nil
}

func (a *adminRoutes) patch(w http.ResponseWriter, r *http.Request) error {
	id, ok := parseUserID(r.PathValue("id"))
	if !ok {
		writeUserNotFound(w)
		return nil
	}

	raw, ok := decodeJSONBody(r)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	patch, message, ok := parsePatchBody(raw)
	if !ok {
		writeInvalidRequestMessage(w, message)
		return nil
	}

	target, err := a.deps.Users.FindByID(id)
	if err != nil {
		return err
	}
	if target == nil {
		writeUserNotFound(w)
		return nil
	}

	current, ok := auth.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "请先登录")
		return nil
	}
	if patch.active != nil && !*patch.active && id == current.ID {
		httpx.WriteError(w, http.StatusBadRequest, "cannot_disable_self", "不能停用自己的账号")
		return nil
	}

	var passwordHash *string
	if patch.password != nil {
		hash, err := security.HashPassword(*patch.password)
		if err != nil {
			return err
		}
		passwordHash = &hash
	}
	updated, err := a.deps.Users.UpdateAdmin(id, users.AdminPatch{
		DisplayName:  patch.displayName,
		PasswordHash: passwordHash,
		Active:       patch.active,
	})
	if err != nil {
		return err
	}
	if updated == nil {
		writeUserNotFound(w)
		return nil
	}

	if (patch.active != nil && !*patch.active) || passwordHash != nil {
		if err := a.deps.Sessions.DeleteForUser(id); err != nil {
			return err
		}
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(*updated)})
	return nil
}

func (a *adminRoutes) putBinding(w http.ResponseWriter, r *http.Request) error {
	id, ok := parseUserID(r.PathValue("id"))
	if !ok {
		writeUserNotFound(w)
		return nil
	}

	target, err := a.deps.Users.FindByID(id)
	if err != nil {
		return err
	}
	if target == nil {
		writeUserNotFound(w)
		return nil
	}

	raw, ok := decodeJSONBody(r)
	if !ok {
		writeInvalidRequest(w)
		return nil
	}
	input, message, ok := parseBindingBody(raw)
	if !ok {
		writeInvalidRequestMessage(w, message)
		return nil
	}

	if err := navidrome.Ping(r.Context(), a.deps.HTTPClient, a.deps.Config.NavidromeURL, input.apiKey); err != nil {
		var bindingErr *navidrome.BindingError
		if errors.As(err, &bindingErr) {
			if bindingErr.Kind == "invalid" {
				httpx.WriteError(w, http.StatusUnprocessableEntity, "navidrome_invalid", "Navidrome 凭据校验失败")
				return nil
			}
			httpx.WriteError(w, http.StatusBadGateway, "navidrome_unreachable", "无法连接 Navidrome 服务")
			return nil
		}
		return err
	}

	apiKeyEnc, err := security.EncryptSecret(input.apiKey, a.deps.Config.SessionSecret)
	if err != nil {
		return err
	}
	updated, err := a.deps.Users.SetNavidromeBinding(id, input.username, apiKeyEnc)
	if err != nil {
		return err
	}
	if updated == nil {
		writeUserNotFound(w)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(*updated)})
	return nil
}

func (a *adminRoutes) deleteBinding(w http.ResponseWriter, r *http.Request) error {
	id, ok := parseUserID(r.PathValue("id"))
	if !ok {
		writeUserNotFound(w)
		return nil
	}

	target, err := a.deps.Users.FindByID(id)
	if err != nil {
		return err
	}
	if target == nil {
		writeUserNotFound(w)
		return nil
	}

	updated, err := a.deps.Users.ClearNavidromeBinding(id)
	if err != nil {
		return err
	}
	if updated == nil {
		writeUserNotFound(w)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, userResponse{User: users.ToPublicUser(*updated)})
	return nil
}
