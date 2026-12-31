package users

import (
	"database/sql"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/security"
)

func newBootstrapDB(t *testing.T) *sql.DB {
	t.Helper()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	if err := db.Migrate(database); err != nil {
		t.Fatalf("Migrate: %v", err)
	}
	return database
}

func TestEnsureInitialAdminCreatesOnce(t *testing.T) {
	database := newBootstrapDB(t)
	cfg := config.Config{AdminUsername: "admin", AdminPassword: "admin-pass-1"}
	if err := EnsureInitialAdmin(database, cfg); err != nil {
		t.Fatalf("EnsureInitialAdmin: %v", err)
	}
	if err := EnsureInitialAdmin(database, cfg); err != nil {
		t.Fatalf("EnsureInitialAdmin second call: %v", err)
	}
	users, err := NewRepo(database).List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(users) != 1 {
		t.Fatalf("users = %d, want 1", len(users))
	}
	user := users[0]
	if user.Username != "admin" || user.DisplayName != "admin" || user.Role != RoleAdmin || !user.Active || user.Avatar != "night" {
		t.Fatalf("user = %+v", user)
	}
	if user.PasswordHash == "admin-pass-1" {
		t.Fatal("password hash equals plaintext")
	}
	if !security.VerifyPassword(user.PasswordHash, "admin-pass-1") {
		t.Fatal("stored hash does not verify the configured password")
	}
}

func TestEnsureInitialAdminMissingConfigErrors(t *testing.T) {
	database := newBootstrapDB(t)
	err := EnsureInitialAdmin(database, config.Config{})
	if err == nil {
		t.Fatal("EnsureInitialAdmin with no config succeeded, want error")
	}
	if !strings.Contains(err.Error(), "首次启动必须配置 ADMIN_USERNAME") {
		t.Fatalf("error = %q", err.Error())
	}

	err = EnsureInitialAdmin(database, config.Config{AdminUsername: "admin"})
	if err == nil {
		t.Fatal("EnsureInitialAdmin with no password succeeded, want error")
	}
	if !strings.Contains(err.Error(), "首次启动必须配置 ADMIN_PASSWORD_HASH 或 ADMIN_PASSWORD") {
		t.Fatalf("error = %q", err.Error())
	}
}

func TestEnsureInitialAdminRejectsInvalidHash(t *testing.T) {
	database := newBootstrapDB(t)
	err := EnsureInitialAdmin(database, config.Config{
		AdminUsername:     "admin",
		AdminPasswordHash: "not-an-argon2-hash",
	})
	if err == nil {
		t.Fatal("EnsureInitialAdmin with invalid hash succeeded, want error")
	}
	if !strings.Contains(err.Error(), "ADMIN_PASSWORD_HASH 格式不正确") {
		t.Fatalf("error = %q", err.Error())
	}
	count, err := NewRepo(database).Count()
	if err != nil {
		t.Fatalf("Count: %v", err)
	}
	if count != 0 {
		t.Fatalf("count = %d, want 0", count)
	}
}

func TestEnsureInitialAdminRejectsInvalidPassword(t *testing.T) {
	database := newBootstrapDB(t)
	err := EnsureInitialAdmin(database, config.Config{
		AdminUsername: "admin",
		AdminPassword: "short",
	})
	if err == nil {
		t.Fatal("EnsureInitialAdmin with short password succeeded, want error")
	}
	if !strings.Contains(err.Error(), "ADMIN_PASSWORD 不符合要求") {
		t.Fatalf("error = %q", err.Error())
	}
	count, err := NewRepo(database).Count()
	if err != nil {
		t.Fatalf("Count: %v", err)
	}
	if count != 0 {
		t.Fatalf("count = %d, want 0", count)
	}
}

func TestEnsureInitialAdminPrefersPasswordHash(t *testing.T) {
	database := newBootstrapDB(t)
	const hash = "$argon2id$v=19$m=19456,t=2,p=1$abc$def"
	err := EnsureInitialAdmin(database, config.Config{
		AdminUsername:     "root",
		AdminPasswordHash: hash,
		AdminPassword:     "ignored-password",
	})
	if err != nil {
		t.Fatalf("EnsureInitialAdmin: %v", err)
	}
	users, err := NewRepo(database).List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(users) != 1 {
		t.Fatalf("users = %d, want 1", len(users))
	}
	user := users[0]
	if user.Username != "root" || user.DisplayName != "root" || user.Avatar != "night" || user.Role != RoleAdmin {
		t.Fatalf("user = %+v", user)
	}
	if user.PasswordHash != hash {
		t.Fatalf("passwordHash = %q, want %q", user.PasswordHash, hash)
	}
}
