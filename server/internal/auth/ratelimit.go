package auth

import (
	"sync"
	"time"
)

// RateLimitResult reports whether a key is currently blocked.
type RateLimitResult struct {
	Blocked           bool
	RetryAfterSeconds int
}

type rateLimitEntry struct {
	count   int
	resetAt int64
}

// LoginRateLimiter tracks failed login attempts per key in a sliding fixed window.
type LoginRateLimiter struct {
	mu          sync.Mutex
	maxFailures int
	windowMs    int64
	now         func() int64
	entries     map[string]rateLimitEntry
}

// NewLoginRateLimiter creates a limiter. When now is nil the wall clock is used.
func NewLoginRateLimiter(maxFailures int, windowMs int64, now func() int64) *LoginRateLimiter {
	if now == nil {
		now = func() int64 { return time.Now().UnixMilli() }
	}
	return &LoginRateLimiter{
		maxFailures: maxFailures,
		windowMs:    windowMs,
		now:         now,
		entries:     make(map[string]rateLimitEntry),
	}
}

// Check reports whether key is blocked without changing its counters.
func (l *LoginRateLimiter) Check(key string) RateLimitResult {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.entries[key]
	if !ok {
		return RateLimitResult{}
	}
	now := l.now()
	if now >= entry.resetAt {
		delete(l.entries, key)
		return RateLimitResult{}
	}
	if entry.count >= l.maxFailures {
		return RateLimitResult{Blocked: true, RetryAfterSeconds: retryAfterSeconds(entry.resetAt, now)}
	}
	return RateLimitResult{}
}

// RecordFailure increments the failure count for key.
func (l *LoginRateLimiter) RecordFailure(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.pruneExpired(now)
	entry, ok := l.entries[key]
	if !ok || now >= entry.resetAt {
		l.entries[key] = rateLimitEntry{count: 1, resetAt: now + l.windowMs}
		return
	}
	entry.count++
	l.entries[key] = entry
}

// Attempt consumes one attempt for key unless the key is already blocked.
func (l *LoginRateLimiter) Attempt(key string) RateLimitResult {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.pruneExpired(now)
	entry, ok := l.entries[key]
	if !ok || now >= entry.resetAt {
		l.entries[key] = rateLimitEntry{count: 1, resetAt: now + l.windowMs}
		return RateLimitResult{}
	}
	if entry.count >= l.maxFailures {
		return RateLimitResult{Blocked: true, RetryAfterSeconds: retryAfterSeconds(entry.resetAt, now)}
	}
	entry.count++
	l.entries[key] = entry
	return RateLimitResult{}
}

// Reset clears the counters for key.
func (l *LoginRateLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, key)
}

func (l *LoginRateLimiter) pruneExpired(now int64) {
	for key, entry := range l.entries {
		if now >= entry.resetAt {
			delete(l.entries, key)
		}
	}
}

func retryAfterSeconds(resetAt, now int64) int {
	remainingMs := resetAt - now
	seconds := int((remainingMs + 999) / 1000)
	if seconds < 1 {
		seconds = 1
	}
	return seconds
}
