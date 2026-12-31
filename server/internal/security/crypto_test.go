package security

import (
	"encoding/base64"
	"regexp"
	"strings"
	"testing"
)

func TestEncryptDecryptRoundTrip(t *testing.T) {
	secret := strings.Repeat("s", 32)
	a, err := EncryptSecret("nds_secret_key", secret)
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	b, err := EncryptSecret("nds_secret_key", secret)
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	if a == b {
		t.Fatal("two encryptions of the same plaintext must differ")
	}
	if strings.Contains(a, "nds_secret_key") {
		t.Fatal("ciphertext must not contain plaintext")
	}
	got, err := DecryptSecret(a, secret)
	if err != nil {
		t.Fatalf("DecryptSecret: %v", err)
	}
	if got != "nds_secret_key" {
		t.Fatalf("got %q, want %q", got, "nds_secret_key")
	}
	if _, err := DecryptSecret(a, strings.Repeat("t", 32)); err == nil {
		t.Fatal("decrypt with wrong secret must fail")
	}
}

func TestEncryptFormatAndUnicode(t *testing.T) {
	secret := strings.Repeat("k", 32)
	payload, err := EncryptSecret("中文密钥🔑", secret)
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	parts := strings.Split(payload, ".")
	if len(parts) != 4 {
		t.Fatalf("payload has %d parts, want 4: %q", len(parts), payload)
	}
	if parts[0] != "v1" {
		t.Fatalf("version = %q, want v1", parts[0])
	}
	for i, p := range parts[1:] {
		if strings.ContainsAny(p, "+/=") {
			t.Fatalf("part %d is not unpadded base64url: %q", i+1, p)
		}
	}
	if strings.Contains(payload, "中文密钥") {
		t.Fatal("ciphertext must not contain plaintext")
	}
	got, err := DecryptSecret(payload, secret)
	if err != nil {
		t.Fatalf("DecryptSecret: %v", err)
	}
	if got != "中文密钥🔑" {
		t.Fatalf("got %q, want %q", got, "中文密钥🔑")
	}
	empty, err := EncryptSecret("", secret)
	if err != nil {
		t.Fatalf("EncryptSecret empty: %v", err)
	}
	got, err = DecryptSecret(empty, secret)
	if err != nil {
		t.Fatalf("DecryptSecret empty: %v", err)
	}
	if got != "" {
		t.Fatalf("got %q, want empty", got)
	}
}

func TestDecryptRejectsTamperingAndMalformed(t *testing.T) {
	secret := strings.Repeat("k", 32)
	payload, err := EncryptSecret("value", secret)
	if err != nil {
		t.Fatalf("EncryptSecret: %v", err)
	}
	parts := strings.Split(payload, ".")
	enc := base64.RawURLEncoding
	tamperPart := func(encoded string) string {
		raw, err := enc.DecodeString(encoded)
		if err != nil {
			t.Fatalf("decode %q: %v", encoded, err)
		}
		raw[0] ^= 0x01
		return enc.EncodeToString(raw)
	}
	cases := map[string]string{
		"tampered ciphertext": parts[0] + "." + parts[1] + "." + parts[2] + "." + parts[3] + "x",
		"tampered iv":         parts[0] + "." + tamperPart(parts[1]) + "." + parts[2] + "." + parts[3],
		"tampered tag":        parts[0] + "." + parts[1] + "." + tamperPart(parts[2]) + "." + parts[3],
		"wrong version":       "v2." + parts[1] + "." + parts[2] + "." + parts[3],
		"too few parts":       "v1." + parts[1] + "." + parts[2],
		"too many parts":      payload + ".extra",
		"not a payload":       "not-a-payload",
		"short iv":            "v1.AQID." + parts[2] + "." + parts[3],
		"short tag":           "v1." + parts[1] + ".AQID." + parts[3],
		"bad base64url":       "v1.!!!." + parts[2] + "." + parts[3],
	}
	for name, input := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := DecryptSecret(input, secret); err == nil {
				t.Fatalf("DecryptSecret(%q) succeeded, want error", input)
			}
		})
	}
}

func TestDecryptNodeCompatiblePayload(t *testing.T) {
	secret := strings.Repeat("s", 32)
	// Produced by the TypeScript implementation (Node crypto) with fixed IV.
	const payload = "v1.AQIDBAUGBwgJCgsM.4O2dPIoSdog8LfyNpl5cNw.24dCltMDsd1dLRri9Vjilg"
	got, err := DecryptSecret(payload, secret)
	if err != nil {
		t.Fatalf("DecryptSecret: %v", err)
	}
	if got != "nds_fixed_密钥" {
		t.Fatalf("got %q, want %q", got, "nds_fixed_密钥")
	}
}

func TestRandomToken(t *testing.T) {
	pattern := regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	seen := make(map[string]struct{}, 100)
	for i := 0; i < 100; i++ {
		tok := RandomToken()
		if !pattern.MatchString(tok) {
			t.Fatalf("token %q does not match 43-char base64url", tok)
		}
		if _, ok := seen[tok]; ok {
			t.Fatalf("duplicate token %q", tok)
		}
		seen[tok] = struct{}{}
	}
}

func TestHmacToken(t *testing.T) {
	a := HmacToken(strings.Repeat("s", 32), "token")
	b := HmacToken(strings.Repeat("s", 32), "token")
	c := HmacToken(strings.Repeat("t", 32), "token")
	if a != b {
		t.Fatal("same secret/token must produce the same HMAC")
	}
	if a == c {
		t.Fatal("different secrets must produce different HMACs")
	}
	if a == "token" {
		t.Fatal("HMAC must not equal the token")
	}
	// Matches Node: createHmac('sha256','secret').update('tok').digest('base64url')
	const want = "8MCZ9eHC6vfsONLs_1Iuqf5YSTfm9oGxJzSvKx_iXiw"
	if got := HmacToken("secret", "tok"); got != want {
		t.Fatalf("HmacToken(\"secret\", \"tok\") = %q, want %q", got, want)
	}
}
