package config

import (
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

type Config struct {
	Port                      int
	Host                      string
	DBPath                    string
	SessionSecret             string
	NavidromeURL              string
	AdminUsername             string
	AdminPasswordHash         string
	AdminPassword             string
	AllowedOrigins            []string
	TrustProxy                bool
	CookieSecure              bool
	LoginFailureDelayMs       int
	SessionTTLSeconds         int
	RememberSessionTTLSeconds int
}

var defaultAllowedOrigins = []string{
	"http://localhost:5173",
	"http://localhost:4173",
	"http://localhost:8787",
}

const maxSafeInteger = 1<<53 - 1

var integerPattern = regexp.MustCompile(`^-?\d+$`)

func optional(env map[string]string, key string) (string, bool) {
	value := strings.TrimSpace(env[key])
	if value == "" {
		return "", false
	}
	return value, true
}

func parseBoolean(env map[string]string, key string, fallback bool) (bool, error) {
	value, ok := optional(env, key)
	if !ok {
		return fallback, nil
	}
	switch strings.ToLower(value) {
	case "1", "true", "yes":
		return true, nil
	case "0", "false", "no":
		return false, nil
	default:
		return false, fmt.Errorf("%s 必须是布尔值", key)
	}
}

func parseInteger(env map[string]string, key string, fallback int, min int64, max int64) (int, error) {
	value, ok := optional(env, key)
	if !ok {
		return fallback, nil
	}
	if !integerPattern.MatchString(value) {
		return 0, fmt.Errorf("%s 必须是整数", key)
	}
	parsed, err := strconv.ParseInt(value, 10, 64)
	if err != nil || parsed < min || parsed > max {
		return 0, fmt.Errorf("%s 超出允许范围", key)
	}
	return int(parsed), nil
}

func parseAllowedOrigins(env map[string]string) []string {
	raw, ok := optional(env, "APP_ORIGINS")
	if !ok {
		return append([]string(nil), defaultAllowedOrigins...)
	}
	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	for _, part := range parts {
		origin := strings.TrimRight(strings.TrimSpace(part), "/")
		if origin != "" {
			origins = append(origins, origin)
		}
	}
	return origins
}

func Load(env map[string]string) (Config, error) {
	sessionSecret := env["SESSION_SECRET"]
	if len(sessionSecret) < 32 {
		return Config{}, fmt.Errorf("SESSION_SECRET 必填且长度至少 32 字符")
	}

	navidromeURL, ok := optional(env, "NAVIDROME_URL")
	if !ok {
		return Config{}, fmt.Errorf("NAVIDROME_URL 必填")
	}
	parsedURL, err := url.Parse(navidromeURL)
	if err != nil || parsedURL.Scheme == "" || parsedURL.Host == "" {
		return Config{}, fmt.Errorf("NAVIDROME_URL 不是合法的 URL")
	}
	scheme := strings.ToLower(parsedURL.Scheme)
	if scheme != "http" && scheme != "https" {
		return Config{}, fmt.Errorf("NAVIDROME_URL 必须使用 http 或 https")
	}

	allowedOrigins := parseAllowedOrigins(env)
	if len(allowedOrigins) == 0 {
		return Config{}, fmt.Errorf("APP_ORIGINS 不能为空")
	}

	port, err := parseInteger(env, "PORT", 8787, 1, 65535)
	if err != nil {
		return Config{}, err
	}
	host, ok := optional(env, "HOST")
	if !ok {
		host = "127.0.0.1"
	}
	dbPath, ok := optional(env, "DB_PATH")
	if !ok {
		dbPath = "./data/shiyin.sqlite"
	}
	adminUsername, _ := optional(env, "ADMIN_USERNAME")
	adminPasswordHash, _ := optional(env, "ADMIN_PASSWORD_HASH")
	adminPassword, _ := optional(env, "ADMIN_PASSWORD")

	trustProxy, err := parseBoolean(env, "TRUST_PROXY", false)
	if err != nil {
		return Config{}, err
	}
	cookieSecure, err := parseBoolean(env, "COOKIE_SECURE", env["NODE_ENV"] == "production")
	if err != nil {
		return Config{}, err
	}
	loginFailureDelayMs, err := parseInteger(env, "LOGIN_FAILURE_DELAY_MS", 300, 0, maxSafeInteger)
	if err != nil {
		return Config{}, err
	}
	sessionTTLSeconds, err := parseInteger(env, "SESSION_TTL_SECONDS", 43200, 1, maxSafeInteger)
	if err != nil {
		return Config{}, err
	}
	rememberSessionTTLSeconds, err := parseInteger(env, "REMEMBER_SESSION_TTL_SECONDS", 2592000, 1, maxSafeInteger)
	if err != nil {
		return Config{}, err
	}

	return Config{
		Port:                      port,
		Host:                      host,
		DBPath:                    dbPath,
		SessionSecret:             sessionSecret,
		NavidromeURL:              navidromeURL,
		AdminUsername:             adminUsername,
		AdminPasswordHash:         adminPasswordHash,
		AdminPassword:             adminPassword,
		AllowedOrigins:            allowedOrigins,
		TrustProxy:                trustProxy,
		CookieSecure:              cookieSecure,
		LoginFailureDelayMs:       loginFailureDelayMs,
		SessionTTLSeconds:         sessionTTLSeconds,
		RememberSessionTTLSeconds: rememberSessionTTLSeconds,
	}, nil
}
