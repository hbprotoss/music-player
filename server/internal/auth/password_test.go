package auth

import (
	"strings"
	"testing"
)

func TestHashAndVerifyPassword(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !strings.HasPrefix(hash, "$argon2id$") {
		t.Fatalf("hash %q does not start with $argon2id$", hash)
	}
	if strings.Contains(hash, "correct horse battery") {
		t.Fatal("hash must not contain plaintext")
	}
	parts := strings.Split(hash, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != "v=19" || parts[3] != "m=19456,t=2,p=1" {
		t.Fatalf("unexpected PHC format: %q", hash)
	}
	if strings.Contains(parts[4]+parts[5], "=") {
		t.Fatalf("salt/hash must be unpadded base64: %q", hash)
	}
	if !VerifyPassword(hash, "correct horse battery") {
		t.Fatal("VerifyPassword rejected correct password")
	}
	if VerifyPassword(hash, "wrong") {
		t.Fatal("VerifyPassword accepted wrong password")
	}
}

func TestVerifyPasswordRejectsMalformed(t *testing.T) {
	cases := []string{
		"",
		"plain-text",
		"$argon2id$v=19$m=19456,t=2,p=1$onlyfive",
		"$argon2id$v=19$m=19456,t=2,p=1$notbase64!$notbase64!",
		"$argon2id$v=19$m=abc,t=2,p=1$c2FsdA$aGFzaA",
		"$argon2i$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=0,t=2,p=1$c2FsdA$aGFzaA",
	}
	for _, h := range cases {
		if VerifyPassword(h, "password") {
			t.Fatalf("VerifyPassword(%q) = true, want false", h)
		}
	}
}

func TestVerifyNodeCompatibleHash(t *testing.T) {
	// Produced by @node-rs/argon2 with Argon2id, m=19456, t=2, p=1.
	const hash = "$argon2id$v=19$m=19456,t=2,p=1$8GopVAf1ktKwd5wEbIe2Lg$IjR1JyTUsJl6YAvJd+aTx9NmUFONOIigWnmMxpKfbj8"
	if !VerifyPassword(hash, "correct horse battery") {
		t.Fatal("failed to verify Node-produced hash")
	}
	if VerifyPassword(hash, "wrong") {
		t.Fatal("accepted wrong password for Node-produced hash")
	}
}

func TestValidatePassword(t *testing.T) {
	if msg := ValidatePassword("1234567"); msg != "密码长度至少为 8 个字符" {
		t.Fatalf("ValidatePassword(7 chars) = %q", msg)
	}
	if msg := ValidatePassword("12345678"); msg != "" {
		t.Fatalf("ValidatePassword(8 chars) = %q, want empty", msg)
	}
	if msg := ValidatePassword(strings.Repeat("x", 128)); msg != "" {
		t.Fatalf("ValidatePassword(128 chars) = %q, want empty", msg)
	}
	if msg := ValidatePassword(strings.Repeat("x", 129)); msg != "密码长度不能超过 128 个字符" {
		t.Fatalf("ValidatePassword(129 chars) = %q", msg)
	}
	// JavaScript String.length counts UTF-16 code units: 4 emoji are 8 units.
	if msg := ValidatePassword("😀😀😀😀"); msg != "" {
		t.Fatalf("ValidatePassword(4 emoji) = %q, want empty", msg)
	}
}
