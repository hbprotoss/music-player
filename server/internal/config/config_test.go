package config

import (
	"reflect"
	"strings"
	"testing"
)

func baseEnv() map[string]string {
	return map[string]string{
		"SESSION_SECRET": strings.Repeat("x", 32),
		"NAVIDROME_URL":  "https://music.example.com",
	}
}

func TestLoadDefaults(t *testing.T) {
	c, err := Load(baseEnv())
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.Port != 8787 {
		t.Errorf("Port = %d, want 8787", c.Port)
	}
	if c.Host != "127.0.0.1" {
		t.Errorf("Host = %q, want 127.0.0.1", c.Host)
	}
	if c.DBPath != "./data/shiyin.sqlite" {
		t.Errorf("DBPath = %q, want ./data/shiyin.sqlite", c.DBPath)
	}
	if c.SessionSecret != strings.Repeat("x", 32) {
		t.Errorf("SessionSecret = %q", c.SessionSecret)
	}
	if c.NavidromeURL != "https://music.example.com" {
		t.Errorf("NavidromeURL = %q", c.NavidromeURL)
	}
	if c.AdminUsername != "" || c.AdminPasswordHash != "" || c.AdminPassword != "" {
		t.Errorf("admin fields should default empty, got %q %q %q", c.AdminUsername, c.AdminPasswordHash, c.AdminPassword)
	}
	wantOrigins := []string{
		"http://localhost:5173",
		"http://localhost:4173",
		"http://localhost:8787",
	}
	if !reflect.DeepEqual(c.AllowedOrigins, wantOrigins) {
		t.Errorf("AllowedOrigins = %v, want %v", c.AllowedOrigins, wantOrigins)
	}
	if c.TrustProxy {
		t.Error("TrustProxy = true, want false")
	}
	if c.CookieSecure {
		t.Error("CookieSecure = true, want false")
	}
	if c.LoginFailureDelayMs != 300 {
		t.Errorf("LoginFailureDelayMs = %d, want 300", c.LoginFailureDelayMs)
	}
	if c.SessionTTLSeconds != 43200 {
		t.Errorf("SessionTTLSeconds = %d, want 43200", c.SessionTTLSeconds)
	}
	if c.RememberSessionTTLSeconds != 2592000 {
		t.Errorf("RememberSessionTTLSeconds = %d, want 2592000", c.RememberSessionTTLSeconds)
	}
}

func TestLoadSessionSecretValidation(t *testing.T) {
	env := baseEnv()
	delete(env, "SESSION_SECRET")
	if _, err := Load(env); err == nil {
		t.Fatal("missing SESSION_SECRET should fail")
	} else if err.Error() != "SESSION_SECRET 必填且长度至少 32 字符" {
		t.Errorf("error = %q", err.Error())
	}

	env = baseEnv()
	env["SESSION_SECRET"] = "short"
	if _, err := Load(env); err == nil {
		t.Fatal("short SESSION_SECRET should fail")
	}

	env = baseEnv()
	env["SESSION_SECRET"] = strings.Repeat("x", 31)
	if _, err := Load(env); err == nil {
		t.Fatal("31-char SESSION_SECRET should fail")
	}
}

func TestLoadNavidromeURLValidation(t *testing.T) {
	cases := []struct {
		name    string
		value   string
		missing bool
		wantErr string
	}{
		{name: "missing", missing: true, wantErr: "NAVIDROME_URL 必填"},
		{name: "blank", value: "   ", wantErr: "NAVIDROME_URL 必填"},
		{name: "not a url", value: "not a url", wantErr: "NAVIDROME_URL 不是合法的 URL"},
		{name: "no scheme", value: "music.example.com", wantErr: "NAVIDROME_URL 不是合法的 URL"},
		{name: "ftp", value: "ftp://x", wantErr: "NAVIDROME_URL 必须使用 http 或 https"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			env := baseEnv()
			if tc.missing {
				delete(env, "NAVIDROME_URL")
			} else {
				env["NAVIDROME_URL"] = tc.value
			}
			_, err := Load(env)
			if err == nil {
				t.Fatalf("Load() should fail")
			}
			if err.Error() != tc.wantErr {
				t.Errorf("error = %q, want %q", err.Error(), tc.wantErr)
			}
		})
	}

	env := baseEnv()
	env["NAVIDROME_URL"] = "  http://music.example.com  "
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.NavidromeURL != "http://music.example.com" {
		t.Errorf("NavidromeURL = %q, want trimmed value", c.NavidromeURL)
	}
}

func TestLoadHostOverride(t *testing.T) {
	env := baseEnv()
	env["HOST"] = "0.0.0.0"
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.Host != "0.0.0.0" {
		t.Errorf("Host = %q, want 0.0.0.0", c.Host)
	}

	env["HOST"] = "   "
	c, err = Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.Host != "127.0.0.1" {
		t.Errorf("blank Host = %q, want default", c.Host)
	}
}

func TestLoadAllowedOrigins(t *testing.T) {
	env := baseEnv()
	env["APP_ORIGINS"] = " https://a.example/ , ,https://b.example// "
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	want := []string{"https://a.example", "https://b.example"}
	if !reflect.DeepEqual(c.AllowedOrigins, want) {
		t.Errorf("AllowedOrigins = %v, want %v", c.AllowedOrigins, want)
	}

	env = baseEnv()
	env["APP_ORIGINS"] = " , , "
	if _, err := Load(env); err == nil {
		t.Fatal("empty APP_ORIGINS should fail")
	} else if err.Error() != "APP_ORIGINS 不能为空" {
		t.Errorf("error = %q", err.Error())
	}

	// 空白 APP_ORIGINS 按未设置处理，使用默认值（与 TS optional 一致）。
	env = baseEnv()
	env["APP_ORIGINS"] = "   "
	c, err = Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if len(c.AllowedOrigins) != 3 {
		t.Errorf("AllowedOrigins = %v, want defaults", c.AllowedOrigins)
	}
}

func TestLoadBooleans(t *testing.T) {
	truthy := []string{"1", "true", "yes", "TRUE", "Yes"}
	for _, v := range truthy {
		env := baseEnv()
		env["TRUST_PROXY"] = v
		c, err := Load(env)
		if err != nil {
			t.Fatalf("TRUST_PROXY=%q error = %v", v, err)
		}
		if !c.TrustProxy {
			t.Errorf("TRUST_PROXY=%q => false, want true", v)
		}
	}
	falsy := []string{"0", "false", "no", "FALSE", "No"}
	for _, v := range falsy {
		env := baseEnv()
		env["TRUST_PROXY"] = v
		c, err := Load(env)
		if err != nil {
			t.Fatalf("TRUST_PROXY=%q error = %v", v, err)
		}
		if c.TrustProxy {
			t.Errorf("TRUST_PROXY=%q => true, want false", v)
		}
	}

	env := baseEnv()
	env["TRUST_PROXY"] = "maybe"
	if _, err := Load(env); err == nil {
		t.Fatal("invalid boolean should fail")
	} else if err.Error() != "TRUST_PROXY 必须是布尔值" {
		t.Errorf("error = %q", err.Error())
	}

	env = baseEnv()
	env["NODE_ENV"] = "production"
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if !c.CookieSecure {
		t.Error("NODE_ENV=production should default CookieSecure=true")
	}

	env["COOKIE_SECURE"] = "0"
	c, err = Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.CookieSecure {
		t.Error("COOKIE_SECURE=0 should override production default")
	}

	env = baseEnv()
	env["COOKIE_SECURE"] = "yes"
	c, err = Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if !c.CookieSecure {
		t.Error("COOKIE_SECURE=yes should enable CookieSecure")
	}
}

func TestLoadIntegers(t *testing.T) {
	cases := []struct {
		key     string
		value   string
		wantErr string
	}{
		{"PORT", "0", "PORT 超出允许范围"},
		{"PORT", "65536", "PORT 超出允许范围"},
		{"PORT", "abc", "PORT 必须是整数"},
		{"PORT", "12.5", "PORT 必须是整数"},
		{"PORT", "-1", "PORT 超出允许范围"},
		{"LOGIN_FAILURE_DELAY_MS", "-1", "LOGIN_FAILURE_DELAY_MS 超出允许范围"},
		{"LOGIN_FAILURE_DELAY_MS", "1.5", "LOGIN_FAILURE_DELAY_MS 必须是整数"},
		{"LOGIN_FAILURE_DELAY_MS", "9007199254740992", "LOGIN_FAILURE_DELAY_MS 超出允许范围"},
		{"SESSION_TTL_SECONDS", "0", "SESSION_TTL_SECONDS 超出允许范围"},
		{"REMEMBER_SESSION_TTL_SECONDS", "0", "REMEMBER_SESSION_TTL_SECONDS 超出允许范围"},
	}
	for _, tc := range cases {
		t.Run(tc.key+"="+tc.value, func(t *testing.T) {
			env := baseEnv()
			env[tc.key] = tc.value
			_, err := Load(env)
			if err == nil {
				t.Fatalf("Load() should fail")
			}
			if err.Error() != tc.wantErr {
				t.Errorf("error = %q, want %q", err.Error(), tc.wantErr)
			}
		})
	}

	env := baseEnv()
	env["PORT"] = " 8080 "
	env["LOGIN_FAILURE_DELAY_MS"] = "0"
	env["SESSION_TTL_SECONDS"] = "60"
	env["REMEMBER_SESSION_TTL_SECONDS"] = "120"
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.Port != 8080 || c.LoginFailureDelayMs != 0 || c.SessionTTLSeconds != 60 || c.RememberSessionTTLSeconds != 120 {
		t.Errorf("unexpected values: %+v", c)
	}
}

func TestLoadOptionalTrim(t *testing.T) {
	env := baseEnv()
	env["DB_PATH"] = "  /tmp/shiyin.sqlite  "
	env["ADMIN_USERNAME"] = " admin "
	env["ADMIN_PASSWORD_HASH"] = " hash "
	env["ADMIN_PASSWORD"] = " pass "
	c, err := Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.DBPath != "/tmp/shiyin.sqlite" {
		t.Errorf("DBPath = %q", c.DBPath)
	}
	if c.AdminUsername != "admin" || c.AdminPasswordHash != "hash" || c.AdminPassword != "pass" {
		t.Errorf("admin fields not trimmed: %q %q %q", c.AdminUsername, c.AdminPasswordHash, c.AdminPassword)
	}

	env["DB_PATH"] = "   "
	c, err = Load(env)
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	if c.DBPath != "./data/shiyin.sqlite" {
		t.Errorf("blank DB_PATH = %q, want default", c.DBPath)
	}
}
