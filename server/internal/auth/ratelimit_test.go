package auth_test

import (
	"sync"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/auth"
)

func TestRateLimiterBlocksAfterFiveFailuresAndRecovers(t *testing.T) {
	now := int64(0)
	rl := auth.NewLoginRateLimiter(5, 15*60_000, func() int64 { return now })
	for i := 0; i < 5; i++ {
		rl.RecordFailure("ip:admin")
	}
	if res := rl.Check("ip:admin"); !res.Blocked {
		t.Fatal("Check after 5 failures: want blocked")
	}
	now = 15 * 60_000
	if res := rl.Check("ip:admin"); res.Blocked {
		t.Fatal("Check after window: want not blocked")
	}
}

func TestRateLimiterBelowThresholdAndReset(t *testing.T) {
	now := int64(0)
	rl := auth.NewLoginRateLimiter(5, 15*60_000, func() int64 { return now })
	for i := 0; i < 4; i++ {
		rl.RecordFailure("ip:admin")
	}
	if res := rl.Check("ip:admin"); res.Blocked {
		t.Fatal("Check after 4 failures: want not blocked")
	}
	rl.RecordFailure("ip:admin")
	if res := rl.Check("ip:admin"); !res.Blocked {
		t.Fatal("Check after 5 failures: want blocked")
	}
	rl.Reset("ip:admin")
	if res := rl.Check("ip:admin"); res.Blocked {
		t.Fatal("Check after Reset: want not blocked")
	}
}

func TestRateLimiterRetryAfterSecondsPositiveInteger(t *testing.T) {
	now := int64(0)
	rl := auth.NewLoginRateLimiter(2, 10_000, func() int64 { return now })
	rl.RecordFailure("k")
	rl.RecordFailure("k")
	now = 4_500
	res := rl.Check("k")
	if !res.Blocked {
		t.Fatal("want blocked")
	}
	if res.RetryAfterSeconds != 6 {
		t.Fatalf("RetryAfterSeconds = %d, want 6", res.RetryAfterSeconds)
	}
}

func TestRateLimiterWindowExpiryResetsCount(t *testing.T) {
	now := int64(0)
	rl := auth.NewLoginRateLimiter(2, 1_000, func() int64 { return now })
	rl.RecordFailure("k")
	rl.RecordFailure("k")
	now = 1_000
	if res := rl.Check("k"); res.Blocked {
		t.Fatal("Check after window: want not blocked")
	}
	rl.RecordFailure("k")
	if res := rl.Check("k"); res.Blocked {
		t.Fatal("Check after one new failure: want not blocked")
	}
	rl.RecordFailure("k")
	if res := rl.Check("k"); !res.Blocked {
		t.Fatal("Check after two new failures: want blocked")
	}
}

func TestRateLimiterAttemptAllowsFiveThenBlocks(t *testing.T) {
	rl := auth.NewLoginRateLimiter(5, 15*60_000, func() int64 { return 0 })
	for i := 0; i < 5; i++ {
		if res := rl.Attempt("ip:admin"); res.Blocked {
			t.Fatalf("Attempt %d: want not blocked", i+1)
		}
	}
	res := rl.Attempt("ip:admin")
	if !res.Blocked {
		t.Fatal("Attempt 6: want blocked")
	}
	if res.RetryAfterSeconds <= 0 {
		t.Fatalf("RetryAfterSeconds = %d, want > 0", res.RetryAfterSeconds)
	}
}

func TestRateLimiterAttemptResetAndWindow(t *testing.T) {
	now := int64(0)
	rl := auth.NewLoginRateLimiter(2, 1_000, func() int64 { return now })
	if rl.Attempt("k").Blocked || rl.Attempt("k").Blocked {
		t.Fatal("first two attempts should pass")
	}
	if !rl.Attempt("k").Blocked {
		t.Fatal("third attempt should block")
	}
	rl.Reset("k")
	if rl.Attempt("k").Blocked || rl.Attempt("k").Blocked {
		t.Fatal("attempts after reset should pass")
	}
	if !rl.Attempt("k").Blocked {
		t.Fatal("third attempt after reset should block")
	}
	now = 1_000
	if rl.Attempt("k").Blocked {
		t.Fatal("attempt after window should pass")
	}
}

func TestRateLimiterCheckDoesNotCount(t *testing.T) {
	rl := auth.NewLoginRateLimiter(2, 1_000, func() int64 { return 0 })
	for i := 0; i < 5; i++ {
		if res := rl.Check("k"); res.Blocked {
			t.Fatalf("Check %d: want not blocked", i+1)
		}
	}
	if rl.Attempt("k").Blocked || rl.Attempt("k").Blocked {
		t.Fatal("first two attempts should pass after checks")
	}
	if !rl.Attempt("k").Blocked {
		t.Fatal("third attempt should block")
	}
}

func TestRateLimiterConcurrentAttemptsAllowMax(t *testing.T) {
	rl := auth.NewLoginRateLimiter(5, 60_000, func() int64 { return 0 })
	var wg sync.WaitGroup
	var mu sync.Mutex
	allowed := 0
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if !rl.Attempt("ip").Blocked {
				mu.Lock()
				allowed++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if allowed != 5 {
		t.Fatalf("allowed = %d, want 5", allowed)
	}
}
