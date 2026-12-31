package auth

import (
	"net/http"
	"regexp"
	"strings"
)

// SessionCookieName is the cookie carrying the web session token.
const SessionCookieName = "shiyin_session"

var bearerPattern = regexp.MustCompile(`(?i)^Bearer\s+(.+)$`)

// ReadSessionToken extracts the session token from the request.
// Order: Authorization Bearer header, ?st= query, shiyin_session cookie.
func ReadSessionToken(r *http.Request) string {
	authorization := r.Header.Get("Authorization")
	if authorization != "" {
		if match := bearerPattern.FindStringSubmatch(strings.TrimSpace(authorization)); match != nil {
			if token := strings.TrimSpace(match[1]); token != "" {
				return token
			}
		}
	}
	if token := r.URL.Query().Get("st"); token != "" {
		return token
	}
	if cookie, err := r.Cookie(SessionCookieName); err == nil && cookie.Value != "" {
		return cookie.Value
	}
	return ""
}

// SetSessionCookie writes the session cookie. Max-Age is set only when maxAgeSeconds is non-nil.
func SetSessionCookie(w http.ResponseWriter, token string, secure bool, maxAgeSeconds *int) {
	cookie := &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
	}
	if maxAgeSeconds != nil {
		if *maxAgeSeconds <= 0 {
			// Go emits Max-Age=0 for negative MaxAge values.
			cookie.MaxAge = -1
		} else {
			cookie.MaxAge = *maxAgeSeconds
		}
	}
	http.SetCookie(w, cookie)
}

// ClearSessionCookie expires the session cookie.
func ClearSessionCookie(w http.ResponseWriter, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
		MaxAge:   -1,
	})
}
