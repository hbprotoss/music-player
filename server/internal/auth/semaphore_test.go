package auth_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/hbprotoss/music-player/server/internal/auth"
)

func TestSemaphoreLimitsConcurrencyAndQueues(t *testing.T) {
	sem, err := auth.NewSemaphore(2)
	if err != nil {
		t.Fatalf("NewSemaphore: %v", err)
	}
	gates := make([]chan struct{}, 5)
	started := make([]chan struct{}, 5)
	for i := range gates {
		gates[i] = make(chan struct{})
		started[i] = make(chan struct{})
	}
	var active, peak int
	var mu sync.Mutex
	var wg sync.WaitGroup
	launch := func(index int) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = sem.Run(func() error {
				close(started[index])
				mu.Lock()
				active++
				if active > peak {
					peak = active
				}
				mu.Unlock()
				<-gates[index]
				mu.Lock()
				active--
				mu.Unlock()
				return nil
			})
		}()
	}

	launch(0)
	<-started[0]
	launch(1)
	<-started[1]
	launch(2)
	waitFor(t, func() bool { return sem.PendingCount() == 1 })
	launch(3)
	waitFor(t, func() bool { return sem.PendingCount() == 2 })
	launch(4)
	waitFor(t, func() bool { return sem.PendingCount() == 3 })
	if sem.ActiveCount() != 2 {
		t.Fatalf("active = %d, want 2", sem.ActiveCount())
	}
	select {
	case <-started[2]:
		t.Fatal("task 2 started while semaphore full")
	case <-started[3]:
		t.Fatal("task 3 started while semaphore full")
	case <-started[4]:
		t.Fatal("task 4 started while semaphore full")
	default:
	}

	close(gates[0])
	<-started[2]
	waitFor(t, func() bool { return sem.ActiveCount() == 2 && sem.PendingCount() == 2 })

	close(gates[1])
	close(gates[2])
	<-started[3]
	<-started[4]

	close(gates[3])
	close(gates[4])
	wg.Wait()
	if sem.ActiveCount() != 0 || sem.PendingCount() != 0 {
		t.Fatalf("active=%d pending=%d, want 0 and 0", sem.ActiveCount(), sem.PendingCount())
	}
	mu.Lock()
	defer mu.Unlock()
	if peak > 2 {
		t.Fatalf("peak = %d, want <= 2", peak)
	}
}

func TestSemaphoreReleasesOnTaskError(t *testing.T) {
	sem, err := auth.NewSemaphore(1)
	if err != nil {
		t.Fatalf("NewSemaphore: %v", err)
	}
	boom := errors.New("boom")
	err = sem.Run(func() error { return boom })
	if !errors.Is(err, boom) {
		t.Fatalf("Run error = %v, want boom", err)
	}
	if sem.ActiveCount() != 0 {
		t.Fatalf("ActiveCount = %d, want 0", sem.ActiveCount())
	}
	if err := sem.Run(func() error { return nil }); err != nil {
		t.Fatalf("Run after error: %v", err)
	}
	if sem.ActiveCount() != 0 {
		t.Fatalf("ActiveCount after second run = %d, want 0", sem.ActiveCount())
	}
}

func TestSemaphoreRejectsInvalidMax(t *testing.T) {
	if _, err := auth.NewSemaphore(0); err == nil {
		t.Fatal("NewSemaphore(0) succeeded, want error")
	}
	if _, err := auth.NewSemaphore(-1); err == nil {
		t.Fatal("NewSemaphore(-1) succeeded, want error")
	}
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("condition not met before timeout")
}
