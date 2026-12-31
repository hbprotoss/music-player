package auth

import (
	"database/sql"
	"errors"
	"time"

	"github.com/hbprotoss/music-player/server/internal/security"
)

// SessionInfo describes a valid session.
type SessionInfo struct {
	UserID    int64 `json:"userId"`
	ExpiresAt int64 `json:"expiresAt"`
}

// SessionRepo stores sessions keyed by the HMAC of the session token.
type SessionRepo struct {
	db     *sql.DB
	secret string
	now    func() int64
}

// NewSessionRepo creates a session repository. When now is nil the wall clock is used.
func NewSessionRepo(db *sql.DB, secret string, now func() int64) *SessionRepo {
	if now == nil {
		now = func() int64 { return time.Now().UnixMilli() }
	}
	return &SessionRepo{db: db, secret: secret, now: now}
}

// Create issues a new session token for userID valid for ttlSeconds.
func (r *SessionRepo) Create(userID int64, ttlSeconds int) (token string, expiresAt int64, err error) {
	token = security.RandomToken()
	now := r.now()
	expiresAt = now + int64(ttlSeconds)*1000
	_, err = r.db.Exec(
		`INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
		security.HmacToken(r.secret, token), userID, now, expiresAt,
	)
	if err != nil {
		return "", 0, err
	}
	return token, expiresAt, nil
}

// Find returns the session for token, or nil when it is missing or expired.
// An expired session row is deleted.
func (r *SessionRepo) Find(token string) (*SessionInfo, error) {
	tokenHash := security.HmacToken(r.secret, token)
	var (
		userID    int64
		expiresAt int64
	)
	err := r.db.QueryRow(
		`SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`,
		tokenHash,
	).Scan(&userID, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if expiresAt <= r.now() {
		if _, err := r.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, tokenHash); err != nil {
			return nil, err
		}
		return nil, nil
	}
	return &SessionInfo{UserID: userID, ExpiresAt: expiresAt}, nil
}

// Delete removes the session identified by token.
func (r *SessionRepo) Delete(token string) error {
	_, err := r.db.Exec(`DELETE FROM sessions WHERE token_hash = ?`, security.HmacToken(r.secret, token))
	return err
}

// DeleteForUser removes all sessions belonging to userID.
func (r *SessionRepo) DeleteForUser(userID int64) error {
	_, err := r.db.Exec(`DELETE FROM sessions WHERE user_id = ?`, userID)
	return err
}
