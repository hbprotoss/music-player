package navidrome

import (
	"context"
	"sync"
	"time"
)

const (
	defaultCatalogTTLMs        = 60_000
	defaultCatalogPageSize     = 500
	defaultCatalogFetchTimeout = 10 * time.Second
	maxCatalogPages            = 1000
)

// CatalogSnapshot holds the full library view fetched from Navidrome.
type CatalogSnapshot struct {
	Songs     []TrackDTO    `json:"songs"`
	Albums    []AlbumDTO    `json:"albums"`
	Artists   []ArtistDTO   `json:"artists"`
	Playlists []PlaylistDTO `json:"playlists"`
}

// CatalogClient is the Subsonic request surface needed by CatalogService.
type CatalogClient interface {
	Request(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error)
}

// CatalogOptions configures a CatalogService. Zero values use defaults.
type CatalogOptions struct {
	TTLMs        int64
	PageSize     int
	Now          func() int64
	FetchTimeout time.Duration
}

type catalogCacheEntry struct {
	expiresAt int64
	snapshot  *CatalogSnapshot
}

type catalogInflightEntry struct {
	done     chan struct{}
	snapshot *CatalogSnapshot
	err      error
}

// CatalogService caches each user's library snapshot with a TTL and
// deduplicates concurrent fetches for the same user.
type CatalogService struct {
	client       CatalogClient
	ttlMs        int64
	pageSize     int
	now          func() int64
	fetchTimeout time.Duration

	mu          sync.Mutex
	cache       map[int64]*catalogCacheEntry
	inflight    map[int64]*catalogInflightEntry
	generations map[int64]int64
}

// NewCatalogService creates a CatalogService with defaults applied.
func NewCatalogService(client CatalogClient, opts CatalogOptions) *CatalogService {
	ttl := opts.TTLMs
	if ttl == 0 {
		ttl = defaultCatalogTTLMs
	}
	pageSize := opts.PageSize
	if pageSize < 1 {
		pageSize = defaultCatalogPageSize
	}
	now := opts.Now
	if now == nil {
		now = func() int64 { return time.Now().UnixMilli() }
	}
	fetchTimeout := opts.FetchTimeout
	if fetchTimeout <= 0 {
		fetchTimeout = defaultCatalogFetchTimeout
	}
	return &CatalogService{
		client:       client,
		ttlMs:        ttl,
		pageSize:     pageSize,
		now:          now,
		fetchTimeout: fetchTimeout,
		cache:        make(map[int64]*catalogCacheEntry),
		inflight:     make(map[int64]*catalogInflightEntry),
		generations:  make(map[int64]int64),
	}
}

// GetLibrary returns the cached library snapshot for userID, fetching it from
// Navidrome if missing or expired. Concurrent calls for the same user share a
// single fetch.
func (c *CatalogService) GetLibrary(ctx context.Context, userID int64, creds Credentials) (*CatalogSnapshot, error) {
	c.mu.Lock()
	if cached := c.cache[userID]; cached != nil && c.now() < cached.expiresAt {
		snapshot := cached.snapshot
		c.mu.Unlock()
		return snapshot, nil
	}
	if pending := c.inflight[userID]; pending != nil {
		c.mu.Unlock()
		select {
		case <-pending.done:
			return pending.snapshot, pending.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	generation := c.generations[userID]
	entry := &catalogInflightEntry{done: make(chan struct{})}
	c.inflight[userID] = entry
	c.mu.Unlock()

	// Run the shared fetch detached from the initiator's request context so a
	// single caller's cancellation cannot fail other concurrent waiters. The
	// fetch is bounded by fetchTimeout and always closes entry.done.
	go c.runFetch(userID, generation, entry, creds)

	select {
	case <-entry.done:
		return entry.snapshot, entry.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (c *CatalogService) runFetch(userID int64, generation int64, entry *catalogInflightEntry, creds Credentials) {
	fetchCtx, cancel := context.WithTimeout(context.Background(), c.fetchTimeout)
	defer cancel()

	snapshot, err := c.fetchLibrary(fetchCtx, creds)

	c.mu.Lock()
	if c.generations[userID] == generation && err == nil {
		c.cache[userID] = &catalogCacheEntry{
			expiresAt: c.now() + c.ttlMs,
			snapshot:  snapshot,
		}
	}
	if c.inflight[userID] == entry {
		delete(c.inflight, userID)
	}
	entry.snapshot = snapshot
	entry.err = err
	close(entry.done)
	c.mu.Unlock()
}

// Invalidate drops any cached or in-flight library for userID so the next call
// fetches fresh data. A fetch already in progress will not populate the cache.
func (c *CatalogService) Invalidate(userID int64) {
	c.mu.Lock()
	delete(c.cache, userID)
	delete(c.inflight, userID)
	c.generations[userID]++
	c.mu.Unlock()
}

func (c *CatalogService) fetchLibrary(ctx context.Context, creds Credentials) (*CatalogSnapshot, error) {
	songs := make([]TrackDTO, 0)
	albums := make([]AlbumDTO, 0)
	artists := make([]ArtistDTO, 0)
	var songOffset, albumOffset, artistOffset int
	var songsDone, albumsDone, artistsDone bool

	for page := 0; page < maxCatalogPages; page++ {
		if songsDone && albumsDone && artistsDone {
			break
		}
		response, err := c.client.Request(ctx, "search3", map[string]any{
			"query":        "",
			"songCount":    c.pageSize,
			"songOffset":   songOffset,
			"albumCount":   c.pageSize,
			"albumOffset":  albumOffset,
			"artistCount":  c.pageSize,
			"artistOffset": artistOffset,
		}, creds)
		if err != nil {
			return nil, err
		}
		result := record(response["searchResult3"])

		if !songsDone {
			raw, _ := asSlice(result["song"])
			songs = append(songs, MapTracks(raw)...)
			songOffset += len(raw)
			if len(raw) < c.pageSize {
				songsDone = true
			}
		}
		if !albumsDone {
			raw, _ := asSlice(result["album"])
			albums = append(albums, MapAlbums(raw)...)
			albumOffset += len(raw)
			if len(raw) < c.pageSize {
				albumsDone = true
			}
		}
		if !artistsDone {
			raw, _ := asSlice(result["artist"])
			artists = append(artists, MapArtists(raw)...)
			artistOffset += len(raw)
			if len(raw) < c.pageSize {
				artistsDone = true
			}
		}
	}

	playlistsResponse, err := c.client.Request(ctx, "getPlaylists", map[string]any{}, creds)
	if err != nil {
		return nil, err
	}
	playlists := MapPlaylists(record(playlistsResponse["playlists"])["playlist"])

	return &CatalogSnapshot{
		Songs:     songs,
		Albums:    albums,
		Artists:   artists,
		Playlists: playlists,
	}, nil
}
