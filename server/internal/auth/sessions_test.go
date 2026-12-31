package auth_test

import (
	"database/sql"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/security"
	"github.com/hbprotoss/music-player/server/internal/users"
)

func newSessionTestDB(t *testing.T) *sql.DB {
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

func createTestUser(t *testing.T, database *sql.DB, username string) *users.UserRecord {
	t.Helper()
	u, err := users.NewRepo(database).Create(users.CreateInput{
		Username:     username,
		DisplayName:  strings.ToUpper(username),
		PasswordHash: "h",
		Role:         users.RoleMember,
	})
	if err != nil {
		t.Fatalf("users.Create: %v", err)
	}
	return u
}

func TestSessionStoresOnlyTokenHashAndExpires(t *testing.T) {
	database := newSessionTestDB(t)
	u := createTestUser(t, database, "a")
	now := int64(1000)
	sessions := auth.NewSessionRepo(database, strings.Repeat("s", 32), func() int64 { return now })
	token, expiresAt, err := sessions.Create(u.ID, 60)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if expiresAt != 61000 {
		t.Fatalf("expiresAt = %d, want 61000", expiresAt)
	}
	var tokenHash string
	if err := database.QueryRow("SELECT token_hash FROM sessions").Scan(&tokenHash); err != nil {
		t.Fatalf("select token_hash: %v", err)
	}
	if tokenHash == token {
		t.Fatal("raw token must not be stored in sessions")
	}
	if tokenHash != security.HmacToken(strings.Repeat("s", 32), token) {
		t.Fatal("stored token_hash is not HMAC of token")
	}

	info, err := sessions.Find(token)
	if err != nil {
		t.Fatalf("Find: %v", err)
	}
	if info == nil || info.UserID != u.ID || info.ExpiresAt != 61000 {
		t.Fatalf("Find = %+v, want userId %d expiresAt 61000", info, u.ID)
	}

	now = 61000
	info, err = sessions.Find(token)
	if err != nil {
		t.Fatalf("Find expired: %v", err)
	}
	if info != nil {
		t.Fatalf("Find expired = %+v, want nil", info)
	}
	var count int
	if err := database.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&count); err != nil {
		t.Fatalf("count sessions: %v", err)
	}
	if count != 0 {
		t.Fatalf("sessions count = %d, want 0 after expired find", count)
	}
}

func TestSessionDeleteRemovesOnlyGivenSession(t *testing.T) {
	database := newSessionTestDB(t)
	u := createTestUser(t, database, "a")
	sessions := auth.NewSessionRepo(database, strings.Repeat("s", 32), func() int64 { return 1000 })
	token, _, err := sessions.Create(u.ID, 60)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	other, _, err := sessions.Create(u.ID, 60)
	if err != nil {
		t.Fatalf("Create second: %v", err)
	}
	if info, err := sessions.Find(token); err != nil || info == nil {
		t.Fatalf("Find before delete = %+v, %v", info, err)
	}
	if err := sessions.Delete(token); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if info, err := sessions.Find(token); err != nil || info != nil {
		t.Fatalf("Find after delete = %+v, %v; want nil", info, err)
	}
	if info, err := sessions.Find(other); err != nil || info == nil {
		t.Fatalf("Find other after delete = %+v, %v; want present", info, err)
	}
}

func TestSessionDeleteForUserRemovesOnlyThatUser(t *testing.T) {
	database := newSessionTestDB(t)
	a := createTestUser(t, database, "a")
	b := createTestUser(t, database, "b")
	sessions := auth.NewSessionRepo(database, strings.Repeat("s", 32), func() int64 { return 1000 })
	a1, _, err := sessions.Create(a.ID, 60)
	if err != nil {
		t.Fatalf("Create a1: %v", err)
	}
	a2, _, err := sessions.Create(a.ID, 60)
	if err != nil {
		t.Fatalf("Create a2: %v", err)
	}
	b1, _, err := sessions.Create(b.ID, 60)
	if err != nil {
		t.Fatalf("Create b1: %v", err)
	}
	if err := sessions.DeleteForUser(a.ID); err != nil {
		t.Fatalf("DeleteForUser: %v", err)
	}
	for _, token := range []string{a1, a2} {
		if info, err := sessions.Find(token); err != nil || info != nil {
			t.Fatalf("Find %s after DeleteForUser = %+v, %v; want nil", token, info, err)
		}
	}
	info, err := sessions.Find(b1)
	if err != nil || info == nil || info.UserID != b.ID || info.ExpiresAt != 61000 {
		t.Fatalf("Find b1 = %+v, %v; want userId %d expiresAt 61000", info, err, b.ID)
	}
}

func TestSessionDifferentSecretCannotFindToken(t *testing.T) {
	database := newSessionTestDB(t)
	u := createTestUser(t, database, "a")
	s1 := auth.NewSessionRepo(database, strings.Repeat("s", 32), func() int64 { return 1000 })
	s2 := auth.NewSessionRepo(database, strings.Repeat("t", 32), func() int64 { return 1000 })
	token, _, err := s1.Create(u.ID, 60)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	info, err := s2.Find(token)
	if err != nil {
		t.Fatalf("Find: %v", err)
	}
	if info != nil {
		t.Fatalf("Find with different secret = %+v, want nil", info)
	}
}
