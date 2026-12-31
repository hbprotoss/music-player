package users

import (
	"database/sql"
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/db"
)

func newTestRepo(t *testing.T) (*Repo, *sql.DB) {
	t.Helper()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { database.Close() })
	if err := db.Migrate(database); err != nil {
		t.Fatalf("Migrate: %v", err)
	}
	return NewRepo(database), database
}

func setUpdatedAt(t *testing.T, database *sql.DB, id int64, value int64) {
	t.Helper()
	if _, err := database.Exec("UPDATE users SET updated_at = ? WHERE id = ?", value, id); err != nil {
		t.Fatalf("set updated_at: %v", err)
	}
}

func TestCreateFindByUsernameCaseInsensitiveAndTrimmed(t *testing.T) {
	repo, _ := newTestRepo(t)
	created, err := repo.Create(CreateInput{
		Username:     "  Alice  ",
		DisplayName:  "Alice",
		PasswordHash: "hash-1",
		Role:         RoleMember,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if created.Username != "Alice" {
		t.Fatalf("username = %q, want Alice", created.Username)
	}
	if created.Avatar != "night" {
		t.Fatalf("avatar = %q, want night", created.Avatar)
	}
	if !created.Active {
		t.Fatal("active = false, want true")
	}
	if created.CreatedAt <= 0 {
		t.Fatalf("createdAt = %d, want > 0", created.CreatedAt)
	}

	for _, name := range []string{"alice", "ALICE", " alice "} {
		found, err := repo.FindByUsername(name)
		if err != nil {
			t.Fatalf("FindByUsername(%q): %v", name, err)
		}
		if found == nil || found.ID != created.ID {
			t.Fatalf("FindByUsername(%q) = %+v, want id %d", name, found, created.ID)
		}
	}
	found, err := repo.FindByID(created.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	if found == nil || found.Username != "Alice" {
		t.Fatalf("FindByID = %+v, want Alice", found)
	}
	if missing, err := repo.FindByID(9999); err != nil || missing != nil {
		t.Fatalf("FindByID(9999) = %+v, %v; want nil, nil", missing, err)
	}
	if missing, err := repo.FindByUsername("nobody"); err != nil || missing != nil {
		t.Fatalf("FindByUsername(nobody) = %+v, %v; want nil, nil", missing, err)
	}
}

func TestCreateRejectsDuplicateAndEmptyFields(t *testing.T) {
	repo, _ := newTestRepo(t)
	if _, err := repo.Create(CreateInput{Username: "Bob", DisplayName: "Bob", PasswordHash: "h", Role: RoleMember}); err != nil {
		t.Fatalf("Create Bob: %v", err)
	}
	_, err := repo.Create(CreateInput{Username: "bob", DisplayName: "Bob 2", PasswordHash: "h", Role: RoleMember})
	if err == nil {
		t.Fatal("Create duplicate username succeeded, want error")
	}
	if !strings.Contains(err.Error(), "UNIQUE constraint failed: users.username") {
		t.Fatalf("duplicate error = %q, want UNIQUE constraint failed: users.username", err.Error())
	}

	if _, err := repo.Create(CreateInput{Username: "   ", DisplayName: "X", PasswordHash: "h", Role: RoleMember}); err == nil {
		t.Fatal("Create with empty username succeeded, want error")
	}
	if _, err := repo.Create(CreateInput{Username: "ok", DisplayName: "  ", PasswordHash: "h", Role: RoleMember}); err == nil {
		t.Fatal("Create with empty display name succeeded, want error")
	}
}

func TestListOrderedByIDAndCount(t *testing.T) {
	repo, _ := newTestRepo(t)
	a, err := repo.Create(CreateInput{Username: "a", DisplayName: "A", PasswordHash: "h", Role: RoleMember})
	if err != nil {
		t.Fatalf("Create a: %v", err)
	}
	b, err := repo.Create(CreateInput{Username: "b", DisplayName: "B", PasswordHash: "h", Role: RoleAdmin})
	if err != nil {
		t.Fatalf("Create b: %v", err)
	}
	c, err := repo.Create(CreateInput{Username: "c", DisplayName: "C", PasswordHash: "h", Role: RoleMember})
	if err != nil {
		t.Fatalf("Create c: %v", err)
	}
	list, err := repo.List()
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	got := make([]int64, 0, len(list))
	for _, u := range list {
		got = append(got, u.ID)
	}
	want := []int64{a.ID, b.ID, c.ID}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("List ids = %v, want %v", got, want)
	}
	count, err := repo.Count()
	if err != nil {
		t.Fatalf("Count: %v", err)
	}
	if count != 3 {
		t.Fatalf("Count = %d, want 3", count)
	}
}

func TestUpdateProfileOnlyChangesDisplayNameAndAvatar(t *testing.T) {
	repo, helper := newTestRepo(t)
	user, err := repo.Create(CreateInput{
		Username:     "carol",
		DisplayName:  "Carol",
		PasswordHash: "hash-original",
		Role:         RoleMember,
		Avatar:       "rose",
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	setUpdatedAt(t, helper, user.ID, 1)

	displayName := "Carol Chen"
	avatar := "neon"
	updated, err := repo.UpdateProfile(user.ID, ProfilePatch{DisplayName: &displayName, Avatar: &avatar})
	if err != nil {
		t.Fatalf("UpdateProfile: %v", err)
	}
	if updated.DisplayName != "Carol Chen" || updated.Avatar != "neon" {
		t.Fatalf("updated = %+v", updated)
	}
	if updated.PasswordHash != "hash-original" || updated.Role != RoleMember || updated.Username != "carol" {
		t.Fatalf("unexpected fields changed: %+v", updated)
	}
	if updated.UpdatedAt <= 1 {
		t.Fatalf("updatedAt = %d, want > 1", updated.UpdatedAt)
	}

	if missing, err := repo.UpdateProfile(9999, ProfilePatch{DisplayName: &displayName}); err != nil || missing != nil {
		t.Fatalf("UpdateProfile(9999) = %+v, %v; want nil, nil", missing, err)
	}

	emptyName := "  "
	if _, err := repo.UpdateProfile(user.ID, ProfilePatch{DisplayName: &emptyName}); err == nil {
		t.Fatal("UpdateProfile with empty display name succeeded, want error")
	}

	before, err := repo.FindByID(user.ID)
	if err != nil {
		t.Fatalf("FindByID: %v", err)
	}
	unchanged, err := repo.UpdateProfile(user.ID, ProfilePatch{})
	if err != nil {
		t.Fatalf("UpdateProfile empty patch: %v", err)
	}
	if unchanged.UpdatedAt != before.UpdatedAt {
		t.Fatalf("empty patch changed updatedAt from %d to %d", before.UpdatedAt, unchanged.UpdatedAt)
	}
}

func TestUpdateAdminChangesPasswordAndActive(t *testing.T) {
	repo, _ := newTestRepo(t)
	user, err := repo.Create(CreateInput{
		Username:     "dave",
		DisplayName:  "Dave",
		PasswordHash: "old-hash",
		Role:         RoleMember,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	newHash := "new-hash"
	active := false
	updated, err := repo.UpdateAdmin(user.ID, AdminPatch{PasswordHash: &newHash, Active: &active})
	if err != nil {
		t.Fatalf("UpdateAdmin: %v", err)
	}
	if updated.PasswordHash != "new-hash" || updated.Active || updated.DisplayName != "Dave" {
		t.Fatalf("updated = %+v", updated)
	}
	if missing, err := repo.UpdateAdmin(9999, AdminPatch{Active: &active}); err != nil || missing != nil {
		t.Fatalf("UpdateAdmin(9999) = %+v, %v; want nil, nil", missing, err)
	}
}

func TestNavidromeBindingSetAndClear(t *testing.T) {
	repo, _ := newTestRepo(t)
	user, err := repo.Create(CreateInput{Username: "erin", DisplayName: "Erin", PasswordHash: "h", Role: RoleMember})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if user.NavidromeUsername != nil || user.NavidromeAPIKeyEnc != nil {
		t.Fatalf("new user has binding: %+v", user)
	}
	bound, err := repo.SetNavidromeBinding(user.ID, "erin_nd", "enc-secret")
	if err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}
	if bound.NavidromeUsername == nil || *bound.NavidromeUsername != "erin_nd" {
		t.Fatalf("navidromeUsername = %v, want erin_nd", bound.NavidromeUsername)
	}
	if bound.NavidromeAPIKeyEnc == nil || *bound.NavidromeAPIKeyEnc != "enc-secret" {
		t.Fatalf("navidromeApiKeyEnc = %v, want enc-secret", bound.NavidromeAPIKeyEnc)
	}
	if missing, err := repo.SetNavidromeBinding(9999, "x", "y"); err != nil || missing != nil {
		t.Fatalf("SetNavidromeBinding(9999) = %+v, %v; want nil, nil", missing, err)
	}

	cleared, err := repo.ClearNavidromeBinding(user.ID)
	if err != nil {
		t.Fatalf("ClearNavidromeBinding: %v", err)
	}
	if cleared.NavidromeUsername != nil || cleared.NavidromeAPIKeyEnc != nil {
		t.Fatalf("cleared = %+v, want nil binding", cleared)
	}
	if missing, err := repo.ClearNavidromeBinding(9999); err != nil || missing != nil {
		t.Fatalf("ClearNavidromeBinding(9999) = %+v, %v; want nil, nil", missing, err)
	}
}

func TestToPublicUserOmitsSecretsAndUsesNullBinding(t *testing.T) {
	if !containsString(AvatarIDs, "night") {
		t.Fatalf("AvatarIDs = %v, want to contain night", AvatarIDs)
	}
	repo, _ := newTestRepo(t)
	user, err := repo.Create(CreateInput{Username: "frank", DisplayName: "Frank", PasswordHash: "secret-hash", Role: RoleAdmin})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	without := ToPublicUser(*user)
	want := PublicUser{
		ID:                  user.ID,
		Username:            "frank",
		DisplayName:         "Frank",
		Role:                RoleAdmin,
		Active:              true,
		Avatar:              "night",
		HasNavidromeBinding: false,
		NavidromeUsername:   nil,
		CreatedAt:           user.CreatedAt,
	}
	if !reflect.DeepEqual(without, want) {
		t.Fatalf("ToPublicUser = %+v, want %+v", without, want)
	}

	raw, err := json.Marshal(without)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	for _, key := range []string{"passwordHash", "navidromeApiKeyEnc", "updatedAt"} {
		if _, ok := decoded[key]; ok {
			t.Fatalf("public user JSON unexpectedly contains %q: %s", key, raw)
		}
	}
	value, ok := decoded["navidromeUsername"]
	if !ok {
		t.Fatalf("public user JSON missing navidromeUsername: %s", raw)
	}
	if value != nil {
		t.Fatalf("navidromeUsername = %v, want null", value)
	}
	for _, key := range []string{"id", "username", "displayName", "role", "active", "avatar", "hasNavidromeBinding", "navidromeUsername", "createdAt"} {
		if _, ok := decoded[key]; !ok {
			t.Fatalf("public user JSON missing %q: %s", key, raw)
		}
	}
	if len(decoded) != 9 {
		t.Fatalf("public user JSON has %d fields, want 9: %s", len(decoded), raw)
	}

	boundRecord, err := repo.SetNavidromeBinding(user.ID, "frank_nd", "enc")
	if err != nil {
		t.Fatalf("SetNavidromeBinding: %v", err)
	}
	bound := ToPublicUser(*boundRecord)
	if !bound.HasNavidromeBinding {
		t.Fatal("hasNavidromeBinding = false, want true")
	}
	if bound.NavidromeUsername == nil || *bound.NavidromeUsername != "frank_nd" {
		t.Fatalf("navidromeUsername = %v, want frank_nd", bound.NavidromeUsername)
	}
}

func containsString(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}
