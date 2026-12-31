package auth

import "github.com/hbprotoss/music-player/server/internal/security"

// HashPassword hashes password with Argon2id and returns a PHC-formatted string.
func HashPassword(password string) (string, error) {
	return security.HashPassword(password)
}

// VerifyPassword reports whether password matches the PHC-encoded Argon2id hash.
func VerifyPassword(hash, password string) bool {
	return security.VerifyPassword(hash, password)
}

// ValidatePassword returns an empty string when password is valid, otherwise a user-facing message.
func ValidatePassword(password string) string {
	return security.ValidatePassword(password)
}
