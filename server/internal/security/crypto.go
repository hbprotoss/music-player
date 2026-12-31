package security

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"strings"

	"golang.org/x/crypto/hkdf"
)

const (
	aesKeyInfo    = "shiyin:navidrome-api-key:v1"
	ivLength      = 12
	authTagLength = 16
	keyLength     = 32
)

// RandomToken returns 32 random bytes encoded as unpadded base64url.
func RandomToken() string {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(buf)
}

// HmacToken returns HMAC-SHA256(secret, token) encoded as unpadded base64url.
func HmacToken(secret, token string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(token))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func deriveKey(secret string) ([]byte, error) {
	key := make([]byte, keyLength)
	if _, err := io.ReadFull(hkdf.New(sha256.New, []byte(secret), nil, []byte(aesKeyInfo)), key); err != nil {
		return nil, err
	}
	return key, nil
}

// EncryptSecret encrypts plain with AES-256-GCM using a key derived from secret.
// The returned payload has the form v1.<iv>.<tag>.<ciphertext> with unpadded base64url parts.
func EncryptSecret(plain, secret string) (string, error) {
	key, err := deriveKey(secret)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	iv := make([]byte, ivLength)
	if _, err := rand.Read(iv); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nil, iv, []byte(plain), nil)
	tag := sealed[len(sealed)-authTagLength:]
	ciphertext := sealed[:len(sealed)-authTagLength]
	enc := base64.RawURLEncoding
	return strings.Join([]string{"v1", enc.EncodeToString(iv), enc.EncodeToString(tag), enc.EncodeToString(ciphertext)}, "."), nil
}

// DecryptSecret decrypts a payload produced by EncryptSecret.
func DecryptSecret(payload, secret string) (string, error) {
	parts := strings.Split(payload, ".")
	if len(parts) != 4 || parts[0] != "v1" {
		return "", errors.New("无法解密的密钥格式")
	}
	enc := base64.RawURLEncoding
	iv, err := enc.DecodeString(parts[1])
	if err != nil {
		return "", errors.New("无效的加密载荷")
	}
	tag, err := enc.DecodeString(parts[2])
	if err != nil {
		return "", errors.New("无效的加密载荷")
	}
	ciphertext, err := enc.DecodeString(parts[3])
	if err != nil {
		return "", errors.New("无效的加密载荷")
	}
	if len(iv) != ivLength || len(tag) != authTagLength {
		return "", errors.New("无效的加密载荷")
	}
	key, err := deriveKey(secret)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	sealed := make([]byte, 0, len(ciphertext)+len(tag))
	sealed = append(sealed, ciphertext...)
	sealed = append(sealed, tag...)
	plain, err := gcm.Open(nil, iv, sealed, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}
