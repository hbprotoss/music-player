package security

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf16"

	"golang.org/x/crypto/argon2"
)

const (
	argon2Memory      = 19456
	argon2Time        = 2
	argon2Parallelism = 1
	argon2SaltLength  = 16
	argon2KeyLength   = 32
)

// HashPassword hashes password with Argon2id and returns a PHC-formatted string.
func HashPassword(password string) (string, error) {
	salt := make([]byte, argon2SaltLength)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, argon2Time, argon2Memory, argon2Parallelism, argon2KeyLength)
	enc := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argon2Memory, argon2Time, argon2Parallelism,
		enc.EncodeToString(salt), enc.EncodeToString(hash)), nil
}

// VerifyPassword reports whether password matches the PHC-encoded Argon2id hash.
func VerifyPassword(hash, password string) bool {
	params, salt, want, err := parsePHC(hash)
	if err != nil {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, params.time, params.memory, params.parallelism, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

type argon2Params struct {
	memory      uint32
	time        uint32
	parallelism uint8
}

func parsePHC(hash string) (argon2Params, []byte, []byte, error) {
	var params argon2Params
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return params, nil, nil, errors.New("invalid hash format")
	}
	version, err := strconv.Atoi(strings.TrimPrefix(parts[2], "v="))
	if err != nil || !strings.HasPrefix(parts[2], "v=") || version != argon2.Version {
		return params, nil, nil, errors.New("invalid version")
	}
	for _, field := range strings.Split(parts[3], ",") {
		kv := strings.SplitN(field, "=", 2)
		if len(kv) != 2 {
			return params, nil, nil, errors.New("invalid params")
		}
		value, err := strconv.ParseUint(kv[1], 10, 32)
		if err != nil || value == 0 {
			return params, nil, nil, errors.New("invalid params")
		}
		switch kv[0] {
		case "m":
			params.memory = uint32(value)
		case "t":
			params.time = uint32(value)
		case "p":
			if value > 255 {
				return params, nil, nil, errors.New("invalid params")
			}
			params.parallelism = uint8(value)
		default:
			return params, nil, nil, errors.New("invalid params")
		}
	}
	if params.memory == 0 || params.time == 0 || params.parallelism == 0 {
		return params, nil, nil, errors.New("missing params")
	}
	enc := base64.RawStdEncoding
	salt, err := enc.DecodeString(parts[4])
	if err != nil || len(salt) == 0 {
		return params, nil, nil, errors.New("invalid salt")
	}
	want, err := enc.DecodeString(parts[5])
	if err != nil || len(want) == 0 {
		return params, nil, nil, errors.New("invalid hash")
	}
	return params, salt, want, nil
}

// ValidatePassword returns an empty string when password is valid, otherwise a user-facing message.
func ValidatePassword(password string) string {
	// Match JavaScript String.length, which counts UTF-16 code units.
	length := len(utf16.Encode([]rune(password)))
	if length < 8 {
		return "密码长度至少为 8 个字符"
	}
	if length > 128 {
		return "密码长度不能超过 128 个字符"
	}
	return ""
}
