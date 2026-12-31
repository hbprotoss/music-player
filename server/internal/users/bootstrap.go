package users

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/security"
)

// EnsureInitialAdmin creates the first admin user when the users table is empty.
func EnsureInitialAdmin(db *sql.DB, cfg config.Config) error {
	repo := NewRepo(db)
	count, err := repo.Count()
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	username := strings.TrimSpace(cfg.AdminUsername)
	if username == "" {
		return fmt.Errorf("首次启动必须配置 ADMIN_USERNAME")
	}

	passwordHash := strings.TrimSpace(cfg.AdminPasswordHash)
	password := cfg.AdminPassword
	if passwordHash == "" && password == "" {
		return fmt.Errorf("首次启动必须配置 ADMIN_PASSWORD_HASH 或 ADMIN_PASSWORD")
	}

	var resolvedHash string
	if passwordHash != "" {
		if !strings.HasPrefix(passwordHash, "$argon2id$") {
			return fmt.Errorf("ADMIN_PASSWORD_HASH 格式不正确，必须是 $argon2id$ 开头的密码哈希")
		}
		resolvedHash = passwordHash
	} else {
		if msg := security.ValidatePassword(password); msg != "" {
			return fmt.Errorf("ADMIN_PASSWORD 不符合要求：%s", msg)
		}
		resolvedHash, err = security.HashPassword(password)
		if err != nil {
			return err
		}
	}

	_, err = repo.Create(CreateInput{
		Username:     username,
		DisplayName:  username,
		PasswordHash: resolvedHash,
		Role:         RoleAdmin,
		Avatar:       "night",
	})
	return err
}
