package navidrome

import (
	"context"
	"errors"
	"reflect"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type catalogCall struct {
	method string
	params map[string]any
	creds  Credentials
}

type fakeCatalogClient struct {
	mu    sync.Mutex
	calls []catalogCall
	fn    func(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error)
}

func (f *fakeCatalogClient) Request(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error) {
	f.mu.Lock()
	f.calls = append(f.calls, catalogCall{method: method, params: params, creds: creds})
	f.mu.Unlock()
	return f.fn(ctx, method, params, creds)
}

func (f *fakeCatalogClient) callsOf(method string) []catalogCall {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []catalogCall
	for _, c := range f.calls {
		if c.method == method {
			out = append(out, c)
		}
	}
	return out
}

func intParam(params map[string]any, key string) int {
	switch v := params[key].(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		return 0
	}
}

func okSearch(songs, albums, artists []any) map[string]any {
	if songs == nil {
		songs = []any{}
	}
	if albums == nil {
		albums = []any{}
	}
	if artists == nil {
		artists = []any{}
	}
	return map[string]any{
		"status": "ok",
		"searchResult3": map[string]any{
			"song":   songs,
			"album":  albums,
			"artist": artists,
		},
	}
}

func okPlaylists(playlists ...any) map[string]any {
	if playlists == nil {
		playlists = []any{}
	}
	return map[string]any{"status": "ok", "playlists": map[string]any{"playlist": playlists}}
}

func TestCatalogSearchPaginatesThenPlaylists(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, params map[string]any, _ Credentials) (map[string]any, error) {
		switch method {
		case "search3":
			songOffset := intParam(params, "songOffset")
			albumOffset := intParam(params, "albumOffset")
			songs := []any{}
			switch songOffset {
			case 0:
				songs = []any{map[string]any{"id": "t1"}, map[string]any{"id": "t2"}}
			case 2:
				songs = []any{map[string]any{"id": "t3"}}
			}
			albums := []any{}
			if albumOffset == 0 {
				albums = []any{map[string]any{"id": "al1"}}
			}
			return okSearch(songs, albums, []any{map[string]any{"id": "ar1"}}), nil
		case "getPlaylists":
			return okPlaylists(map[string]any{"id": "p1"}), nil
		default:
			return nil, errors.New("unexpected " + method)
		}
	}}
	svc := NewCatalogService(client, CatalogOptions{PageSize: 2})
	snap, err := svc.GetLibrary(context.Background(), 1, c)
	if err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := []string{snap.Songs[0].ID, snap.Songs[1].ID, snap.Songs[2].ID}; !reflect.DeepEqual(got, []string{"t1", "t2", "t3"}) {
		t.Fatalf("songs = %v", got)
	}
	if len(snap.Albums) != 1 || snap.Albums[0].ID != "al1" {
		t.Fatalf("albums = %+v", snap.Albums)
	}
	if len(snap.Artists) != 1 || snap.Artists[0].ID != "ar1" {
		t.Fatalf("artists = %+v", snap.Artists)
	}
	if len(snap.Playlists) != 1 || snap.Playlists[0].ID != "p1" {
		t.Fatalf("playlists = %+v", snap.Playlists)
	}
	searches := client.callsOf("search3")
	if len(searches) != 2 {
		t.Fatalf("search3 calls = %d, want 2", len(searches))
	}
	if searches[0].creds != c {
		t.Fatalf("creds = %+v, want %+v", searches[0].creds, c)
	}
	if got := client.callsOf("getPlaylists"); len(got) != 1 {
		t.Fatalf("getPlaylists calls = %d, want 1", len(got))
	}
}

func TestCatalogCacheTTLUsersInvalidateConcurrent(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	var now int64
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			select {
			case started <- struct{}{}:
			default:
			}
			<-release
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{Now: func() int64 { return now }})

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(1)
	go func() {
		defer wg.Done()
		if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
			errs <- err
		}
	}()
	<-started
	wg.Add(1)
	go func() {
		defer wg.Done()
		if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
			errs <- err
		}
	}()
	// Give the second goroutine time to join the in-flight wait.
	time.Sleep(20 * time.Millisecond)
	close(release)
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 1 {
		t.Fatalf("search3 calls = %d, want 1", got)
	}

	now = 61_000
	if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 2 {
		t.Fatalf("search3 calls after TTL = %d, want 2", got)
	}
	if _, err := svc.GetLibrary(context.Background(), 2, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 3 {
		t.Fatalf("search3 calls after user 2 = %d, want 3", got)
	}
	svc.Invalidate(1)
	if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 4 {
		t.Fatalf("search3 calls after invalidate = %d, want 4", got)
	}
}

func TestCatalogCacheReusedWithinTTL(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	var now int64
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{Now: func() int64 { return now }})
	if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	now = 59_999
	if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 1 {
		t.Fatalf("search3 calls = %d, want 1", got)
	}
	now = 60_000
	if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if got := len(client.callsOf("search3")); got != 2 {
		t.Fatalf("search3 calls after expiry = %d, want 2", got)
	}
}

func TestCatalogRetryAfterFailure(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	shouldFail := true
	boom := errors.New("boom")
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			if shouldFail {
				shouldFail = false
				return nil, boom
			}
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{})
	if _, err := svc.GetLibrary(context.Background(), 1, c); !errors.Is(err, boom) {
		t.Fatalf("err = %v, want boom", err)
	}
	snap, err := svc.GetLibrary(context.Background(), 1, c)
	if err != nil {
		t.Fatalf("GetLibrary retry error: %v", err)
	}
	if snap.Songs == nil || snap.Albums == nil || snap.Artists == nil || snap.Playlists == nil {
		t.Fatalf("snapshot slices must be non-nil: %+v", snap)
	}
	if len(snap.Songs) != 0 {
		t.Fatalf("songs = %v, want empty", snap.Songs)
	}
	if got := len(client.callsOf("search3")); got != 2 {
		t.Fatalf("search3 calls = %d, want 2", got)
	}
}

func TestCatalogDefaultPageSizeAndOffsets(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	fullPage := make([]any, 500)
	for i := range fullPage {
		fullPage[i] = map[string]any{"id": "s" + itoa(i)}
	}
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, params map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			songOffset := intParam(params, "songOffset")
			albumOffset := intParam(params, "albumOffset")
			artistOffset := intParam(params, "artistOffset")
			songs := []any{}
			if songOffset == 0 {
				songs = fullPage
			}
			albums := []any{}
			if albumOffset == 0 {
				albums = []any{map[string]any{"id": "al1"}}
			}
			artists := []any{}
			if artistOffset == 0 {
				artists = []any{map[string]any{"id": "ar1"}}
			}
			return okSearch(songs, albums, artists), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{})
	snap, err := svc.GetLibrary(context.Background(), 1, c)
	if err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	if len(snap.Songs) != 500 {
		t.Fatalf("songs = %d, want 500", len(snap.Songs))
	}
	searches := client.callsOf("search3")
	if len(searches) != 2 {
		t.Fatalf("search3 calls = %d, want 2", len(searches))
	}
	wantFirst := map[string]any{
		"query": "", "songCount": 500, "songOffset": 0,
		"albumCount": 500, "albumOffset": 0, "artistCount": 500, "artistOffset": 0,
	}
	for key, want := range wantFirst {
		if got := searches[0].params[key]; got != want {
			t.Fatalf("first search param %s = %v, want %v", key, got, want)
		}
	}
	if searches[1].params["query"] != "" || intParam(searches[1].params, "songCount") != 500 || intParam(searches[1].params, "songOffset") != 500 {
		t.Fatalf("second search params = %+v", searches[1].params)
	}
}

func TestCatalogPageSizeFloor(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	for _, size := range []int{0, -5} {
		svc := NewCatalogService(client, CatalogOptions{PageSize: size})
		if _, err := svc.GetLibrary(context.Background(), 1, c); err != nil {
			t.Fatalf("GetLibrary error: %v", err)
		}
	}
	searches := client.callsOf("search3")
	if len(searches) != 2 {
		t.Fatalf("search3 calls = %d, want 2", len(searches))
	}
	for _, call := range searches {
		if intParam(call.params, "songCount") != 500 {
			t.Fatalf("songCount = %v, want 500", call.params["songCount"])
		}
	}
}

func TestCatalogInvalidateDuringFetchDoesNotCache(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	var searches int32
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			n := atomic.AddInt32(&searches, 1)
			if n == 1 {
				started <- struct{}{}
				<-release
				return okSearch([]any{map[string]any{"id": "old"}}, nil, nil), nil
			}
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{})

	type result struct {
		snap *CatalogSnapshot
		err  error
	}
	first := make(chan result, 1)
	go func() {
		snap, err := svc.GetLibrary(context.Background(), 1, c)
		first <- result{snap, err}
	}()
	<-started
	svc.Invalidate(1)
	close(release)
	res := <-first
	if res.err != nil {
		t.Fatalf("first GetLibrary error: %v", res.err)
	}
	if len(res.snap.Songs) != 1 || res.snap.Songs[0].ID != "old" {
		t.Fatalf("first snapshot songs = %+v", res.snap.Songs)
	}
	fresh, err := svc.GetLibrary(context.Background(), 1, c)
	if err != nil {
		t.Fatalf("fresh GetLibrary error: %v", err)
	}
	if len(fresh.Songs) != 0 {
		t.Fatalf("fresh songs = %+v, want empty", fresh.Songs)
	}
	if got := len(client.callsOf("search3")); got != 2 {
		t.Fatalf("search3 calls = %d, want 2", got)
	}
}

func TestCatalogMaxPages(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			return okSearch([]any{map[string]any{"id": "s"}}, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{PageSize: 1})
	snap, err := svc.GetLibrary(context.Background(), 1, c)
	if err != nil {
		t.Fatalf("GetLibrary error: %v", err)
	}
	searches := client.callsOf("search3")
	if len(searches) > 1000 {
		t.Fatalf("search3 calls = %d, want <= 1000", len(searches))
	}
	if len(searches) <= 1 {
		t.Fatalf("search3 calls = %d, want > 1", len(searches))
	}
	if len(snap.Songs) != len(searches) {
		t.Fatalf("songs = %d, want %d", len(snap.Songs), len(searches))
	}
}

func TestCatalogWaitingRespectsContextCancellation(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	client := &fakeCatalogClient{fn: func(_ context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			started <- struct{}{}
			<-release
			return okSearch(nil, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{})
	done := make(chan error, 1)
	go func() {
		_, err := svc.GetLibrary(context.Background(), 1, c)
		done <- err
	}()
	<-started
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := svc.GetLibrary(ctx, 1, c); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
	close(release)
	if err := <-done; err != nil {
		t.Fatalf("first GetLibrary error: %v", err)
	}
}

func TestCatalogFirstCallerCancelDoesNotFailWaiters(t *testing.T) {
	c := Credentials{Username: "u", APIKey: "k"}
	started := make(chan struct{}, 1)
	release := make(chan struct{})
	client := &fakeCatalogClient{fn: func(ctx context.Context, method string, _ map[string]any, _ Credentials) (map[string]any, error) {
		if method == "search3" {
			select {
			case started <- struct{}{}:
			default:
			}
			<-release
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			return okSearch([]any{map[string]any{"id": "t1"}}, nil, nil), nil
		}
		return okPlaylists(), nil
	}}
	svc := NewCatalogService(client, CatalogOptions{})

	firstCtx, cancelFirst := context.WithCancel(context.Background())
	firstDone := make(chan error, 1)
	go func() {
		_, err := svc.GetLibrary(firstCtx, 1, c)
		firstDone <- err
	}()
	<-started
	cancelFirst()
	if err := <-firstDone; !errors.Is(err, context.Canceled) {
		t.Fatalf("first GetLibrary err = %v, want context.Canceled", err)
	}

	type result struct {
		snap *CatalogSnapshot
		err  error
	}
	second := make(chan result, 1)
	go func() {
		snap, err := svc.GetLibrary(context.Background(), 1, c)
		second <- result{snap, err}
	}()
	// Give the second goroutine time to join the in-flight fetch.
	time.Sleep(20 * time.Millisecond)
	close(release)

	res := <-second
	if res.err != nil {
		t.Fatalf("second GetLibrary error: %v", res.err)
	}
	if len(res.snap.Songs) != 1 || res.snap.Songs[0].ID != "t1" {
		t.Fatalf("second snapshot songs = %+v", res.snap.Songs)
	}
	if got := len(client.callsOf("search3")); got != 1 {
		t.Fatalf("search3 calls = %d, want 1", got)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}
