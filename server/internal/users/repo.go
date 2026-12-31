package users

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Role is a user's authorization role.
type Role string

const (
	RoleAdmin  Role = "admin"
	RoleMember Role = "member"
)

// AvatarIDs lists the avatars available to users.
var AvatarIDs = []string{"night", "dusk", "tide", "lime", "rose", "mist", "amber", "neon"}

// UserRecord is the full user row, including secrets.
type UserRecord struct {
	ID                 int64
	Username           string
	DisplayName        string
	PasswordHash       string
	Role               Role
	Active             bool
	Avatar             string
	NavidromeUsername  *string
	NavidromeAPIKeyEnc *string
	CreatedAt          int64
	UpdatedAt          int64
}

// PublicUser is the user shape safe to return to clients.
type PublicUser struct {
	ID                  int64   `json:"id"`
	Username            string  `json:"username"`
	DisplayName         string  `json:"displayName"`
	Role                Role    `json:"role"`
	Active              bool    `json:"active"`
	Avatar              string  `json:"avatar"`
	HasNavidromeBinding bool    `json:"hasNavidromeBinding"`
	NavidromeUsername   *string `json:"navidromeUsername"`
	CreatedAt           int64   `json:"createdAt"`
}

// ToPublicUser strips secrets from a user record.
func ToPublicUser(u UserRecord) PublicUser {
	return PublicUser{
		ID:                  u.ID,
		Username:            u.Username,
		DisplayName:         u.DisplayName,
		Role:                u.Role,
		Active:              u.Active,
		Avatar:              u.Avatar,
		HasNavidromeBinding: u.NavidromeAPIKeyEnc != nil,
		NavidromeUsername:   u.NavidromeUsername,
		CreatedAt:           u.CreatedAt,
	}
}

// CreateInput holds the fields required to create a user.
type CreateInput struct {
	Username     string
	DisplayName  string
	PasswordHash string
	Role         Role
	Avatar       string
}

// ProfilePatch contains the fields a user may update on their own profile.
type ProfilePatch struct {
	DisplayName *string
	Avatar      *string
}

// AdminPatch contains the fields an admin may update on a user.
type AdminPatch struct {
	DisplayName  *string
	PasswordHash *string
	Active       *bool
}

// Repo provides access to the users table.
type Repo struct {
	db  *sql.DB
	now func() int64
}

// NewRepo creates a user repository backed by db.
func NewRepo(db *sql.DB) *Repo {
	return NewRepoWithNow(db, func() int64 { return time.Now().UnixMilli() })
}

// NewRepoWithNow creates a user repository with an injectable clock.
func NewRepoWithNow(db *sql.DB, now func() int64) *Repo {
	return &Repo{db: db, now: now}
}

const userColumns = `id, username, display_name, password_hash, role, active, avatar, navidrome_username, navidrome_api_key_enc, created_at, updated_at`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanUser(row rowScanner) (*UserRecord, error) {
	var (
		u                  UserRecord
		active             int64
		navidromeUsername  sql.NullString
		navidromeAPIKeyEnc sql.NullString
	)
	if err := row.Scan(
		&u.ID,
		&u.Username,
		&u.DisplayName,
		&u.PasswordHash,
		&u.Role,
		&active,
		&u.Avatar,
		&navidromeUsername,
		&navidromeAPIKeyEnc,
		&u.CreatedAt,
		&u.UpdatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	u.Active = active != 0
	if navidromeUsername.Valid {
		value := navidromeUsername.String
		u.NavidromeUsername = &value
	}
	if navidromeAPIKeyEnc.Valid {
		value := navidromeAPIKeyEnc.String
		u.NavidromeAPIKeyEnc = &value
	}
	return &u, nil
}

func (r *Repo) findOne(query string, args ...any) (*UserRecord, error) {
	return scanUser(r.db.QueryRow(query, args...))
}

// FindByID returns the user with id, or (nil, nil) when not found.
func (r *Repo) FindByID(id int64) (*UserRecord, error) {
	return r.findOne(`SELECT `+userColumns+` FROM users WHERE id = ?`, id)
}

// FindByUsername returns the user matching username (trimmed, case-insensitive),
// or (nil, nil) when not found.
func (r *Repo) FindByUsername(username string) (*UserRecord, error) {
	return r.findOne(`SELECT `+userColumns+` FROM users WHERE username = ? COLLATE NOCASE`, strings.TrimSpace(username))
}

// List returns all users ordered by id.
func (r *Repo) List() ([]UserRecord, error) {
	rows, err := r.db.Query(`SELECT ` + userColumns + ` FROM users ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]UserRecord, 0)
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, *u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return users, nil
}

// Count returns the number of users.
func (r *Repo) Count() (int, error) {
	var count int
	if err := r.db.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count); err != nil {
		return 0, err
	}
	return count, nil
}

// Create inserts a user with active=1 and returns the stored record.
func (r *Repo) Create(input CreateInput) (*UserRecord, error) {
	username := strings.TrimSpace(input.Username)
	displayName := strings.TrimSpace(input.DisplayName)
	if username == "" {
		return nil, errors.New("用户名不能为空")
	}
	if displayName == "" {
		return nil, errors.New("显示名不能为空")
	}
	avatar := input.Avatar
	if avatar == "" {
		avatar = "night"
	}

	now := r.now()
	result, err := r.db.Exec(
		`INSERT INTO users (username, display_name, password_hash, role, active, avatar, created_at, updated_at)
		 VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
		username, displayName, input.PasswordHash, input.Role, avatar, now, now,
	)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	user, err := r.FindByID(id)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, fmt.Errorf("created user %d not found", id)
	}
	return user, nil
}

// UpdateProfile updates display name and/or avatar, returning the updated record.
func (r *Repo) UpdateProfile(id int64, patch ProfilePatch) (*UserRecord, error) {
	sets := make([]string, 0, 3)
	values := make([]any, 0, 4)
	if patch.DisplayName != nil {
		displayName := strings.TrimSpace(*patch.DisplayName)
		if displayName == "" {
			return nil, errors.New("显示名不能为空")
		}
		sets = append(sets, "display_name = ?")
		values = append(values, displayName)
	}
	if patch.Avatar != nil {
		sets = append(sets, "avatar = ?")
		values = append(values, *patch.Avatar)
	}
	if len(sets) == 0 {
		return r.FindByID(id)
	}
	sets = append(sets, "updated_at = ?")
	values = append(values, r.now(), id)
	if _, err := r.db.Exec(`UPDATE users SET `+strings.Join(sets, ", ")+` WHERE id = ?`, values...); err != nil {
		return nil, err
	}
	return r.FindByID(id)
}

// UpdateAdmin updates display name, password hash, and/or active flag.
func (r *Repo) UpdateAdmin(id int64, patch AdminPatch) (*UserRecord, error) {
	sets := make([]string, 0, 4)
	values := make([]any, 0, 5)
	if patch.DisplayName != nil {
		displayName := strings.TrimSpace(*patch.DisplayName)
		if displayName == "" {
			return nil, errors.New("显示名不能为空")
		}
		sets = append(sets, "display_name = ?")
		values = append(values, displayName)
	}
	if patch.PasswordHash != nil {
		sets = append(sets, "password_hash = ?")
		values = append(values, *patch.PasswordHash)
	}
	if patch.Active != nil {
		active := 0
		if *patch.Active {
			active = 1
		}
		sets = append(sets, "active = ?")
		values = append(values, active)
	}
	if len(sets) == 0 {
		return r.FindByID(id)
	}
	sets = append(sets, "updated_at = ?")
	values = append(values, r.now(), id)
	if _, err := r.db.Exec(`UPDATE users SET `+strings.Join(sets, ", ")+` WHERE id = ?`, values...); err != nil {
		return nil, err
	}
	return r.FindByID(id)
}

// SetNavidromeBinding stores a user's Navidrome credentials.
func (r *Repo) SetNavidromeBinding(id int64, username, apiKeyEnc string) (*UserRecord, error) {
	if _, err := r.db.Exec(
		`UPDATE users SET navidrome_username = ?, navidrome_api_key_enc = ?, updated_at = ? WHERE id = ?`,
		username, apiKeyEnc, r.now(), id,
	); err != nil {
		return nil, err
	}
	return r.FindByID(id)
}

// ClearNavidromeBinding removes a user's Navidrome credentials.
func (r *Repo) ClearNavidromeBinding(id int64) (*UserRecord, error) {
	if _, err := r.db.Exec(
		`UPDATE users SET navidrome_username = NULL, navidrome_api_key_enc = NULL, updated_at = ? WHERE id = ?`,
		r.now(), id,
	); err != nil {
		return nil, err
	}
	return r.FindByID(id)
}
