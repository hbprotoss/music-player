package routes

import (
	"net/http"
	"regexp"
	"strconv"
	"time"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// MusicDeps holds the dependencies of the music routes.
type MusicDeps struct {
	Config       config.Config
	Users        *users.Repo
	Sessions     *auth.SessionRepo
	HTTPClient   *http.Client
	Now          func() int64
	Catalog      *navidrome.CatalogService
	CoverTimeout time.Duration
}

const (
	maxOffset      = 1_000_000_000
	defaultLimit   = 50
	maxLimit       = 500
	defaultTimeout = 10 * time.Second
	defaultCoverTO = 5 * time.Second
)

var (
	songSorts      = []string{"recent", "title", "duration"}
	orders         = []string{"asc", "desc"}
	albumSortTypes = map[string]string{
		"newest":       "newest",
		"recent":       "recent",
		"frequent":     "frequent",
		"starred":      "starred",
		"alphabetical": "alphabeticalByName",
		"random":       "random",
	}
	albumSorts    = []string{"newest", "recent", "frequent", "starred", "alphabetical", "random"}
	digitsPattern = regexp.MustCompile(`^\d+$`)
)

type musicHandler struct {
	deps    MusicDeps
	client  *navidrome.Client
	catalog *navidrome.CatalogService
	now     func() int64
}

func newMusicHandler(deps MusicDeps) *musicHandler {
	client := navidrome.NewClient(navidrome.ClientOptions{
		BaseURL:    deps.Config.NavidromeURL,
		HTTPClient: deps.HTTPClient,
		Timeout:    defaultTimeout,
	})
	catalog := deps.Catalog
	if catalog == nil {
		catalog = navidrome.NewCatalogService(client, navidrome.CatalogOptions{Now: deps.Now})
	}
	if deps.CoverTimeout <= 0 {
		deps.CoverTimeout = defaultCoverTO
	}
	now := deps.Now
	if now == nil {
		now = func() int64 { return time.Now().UnixMilli() }
	}
	return &musicHandler{deps: deps, client: client, catalog: catalog, now: now}
}

// RegisterMusic registers the library, detail, discovery and state routes.
func RegisterMusic(mux *http.ServeMux, deps MusicDeps) {
	h := newMusicHandler(deps)
	requireAuth := auth.RequireAuth(deps.Users, deps.Sessions)
	requireBinding := auth.RequireNavidromeBinding(deps.Config)
	guard := func(fn httpx.HandlerFunc) http.Handler {
		return requireAuth(requireBinding(httpx.Adapter(fn)))
	}

	mux.Handle("GET /api/library/stats", guard(h.stats))
	mux.Handle("GET /api/songs", guard(h.songs))
	mux.Handle("GET /api/albums", guard(h.albums))
	mux.Handle("GET /api/artists", guard(h.artists))
	mux.Handle("GET /api/playlists", guard(h.playlists))
	mux.Handle("GET /api/tracks/{id}", guard(h.track))
	mux.Handle("GET /api/albums/{id}", guard(h.album))
	mux.Handle("GET /api/artists/{id}", guard(h.artist))
	mux.Handle("GET /api/playlists/{id}", guard(h.playlist))
	mux.Handle("GET /api/tracks/{id}/lyrics", guard(h.lyrics))
	mux.Handle("GET /api/cover/{coverArtId}", guard(h.cover))
	mux.Handle("GET /api/tracks/{id}/audio", guard(h.audio))
	mux.Handle("GET /api/search", guard(h.search))
	mux.Handle("GET /api/discover", guard(h.discover))
	mux.Handle("GET /api/moods", guard(h.moods))
	mux.Handle("GET /api/moods/{id}", guard(h.mood))
	mux.Handle("GET /api/starred", guard(h.starred))
	mux.Handle("PUT /api/star", guard(h.star))
	mux.Handle("POST /api/scrobble", guard(h.scrobble))
}

func (h *musicHandler) creds(r *http.Request) navidrome.Credentials {
	creds, _ := auth.NavidromeFromContext(r.Context())
	return navidrome.Credentials{Username: creds.Username, APIKey: creds.APIKey}
}

func (h *musicHandler) userID(r *http.Request) int64 {
	user, _ := auth.UserFromContext(r.Context())
	return user.ID
}

// queryValue returns the first value for key and whether the key was present.
// An absent key and an empty value are distinguished.
func queryValue(r *http.Request, key string) (string, bool) {
	values, ok := r.URL.Query()[key]
	if !ok || len(values) == 0 {
		return "", false
	}
	return values[0], true
}

func parseEnum(raw string, present bool, allowed []string, fallback string) (string, bool) {
	if !present {
		return fallback, true
	}
	for _, candidate := range allowed {
		if raw == candidate {
			return raw, true
		}
	}
	return "", false
}

func parseInteger(raw string, present bool, fallback, min, max int) (int, bool) {
	if !present {
		return fallback, true
	}
	if !digitsPattern.MatchString(raw) {
		return 0, false
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value < int64(min) || value > int64(max) {
		return 0, false
	}
	return int(value), true
}

func invalidRequest(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusBadRequest, "invalid_request", "请求参数不合法")
}

func notFound(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusNotFound, "not_found", "内容不存在")
}
