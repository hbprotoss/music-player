package auth

import (
	"errors"
	"sync"
)

// Semaphore limits concurrent task execution.
type Semaphore struct {
	mu      sync.Mutex
	max     int
	active  int
	waiters []chan struct{}
}

// NewSemaphore creates a semaphore allowing at most max concurrent tasks.
func NewSemaphore(max int) (*Semaphore, error) {
	if max < 1 {
		return nil, errors.New("Semaphore 并发上限必须是正整数")
	}
	return &Semaphore{max: max}, nil
}

// Run acquires a slot, runs task, and releases the slot afterwards.
func (s *Semaphore) Run(task func() error) error {
	s.acquire()
	defer s.release()
	return task()
}

// ActiveCount returns the number of tasks currently holding a slot.
func (s *Semaphore) ActiveCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active
}

// PendingCount returns the number of tasks waiting for a slot.
func (s *Semaphore) PendingCount() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.waiters)
}

func (s *Semaphore) acquire() {
	s.mu.Lock()
	if s.active < s.max {
		s.active++
		s.mu.Unlock()
		return
	}
	waiter := make(chan struct{})
	s.waiters = append(s.waiters, waiter)
	s.mu.Unlock()
	<-waiter
}

func (s *Semaphore) release() {
	s.mu.Lock()
	if len(s.waiters) > 0 {
		waiter := s.waiters[0]
		s.waiters = s.waiters[1:]
		s.mu.Unlock()
		close(waiter)
		return
	}
	s.active--
	s.mu.Unlock()
}
