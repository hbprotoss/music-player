package app

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/hbprotoss/music-player/server/internal/auth"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
	"github.com/hbprotoss/music-player/server/internal/routes"
	"github.com/hbprotoss/music-player/server/internal/users"
)

// Deps holds the dependencies required to construct an App.
type Deps struct {
	Config     config.Config
	DB         *sql.DB
	HTTPClient *http.Client
	Now        func() int64
	Sleep      func(time.Duration)
	Catalog    *navidrome.CatalogService
}

// App holds the assembled HTTP handler and supporting repositories.
type App struct {
	Handler    http.Handler
	Config     config.Config
	DB         *sql.DB
	Users      *users.Repo
	Sessions   *auth.SessionRepo
	Limiter    *auth.LoginRateLimiter
	Sleep      func(time.Duration)
	HTTPClient *http.Client
	Catalog    *navidrome.CatalogService
}

// New migrates the database, ensures the initial admin exists and builds the app handler.
func New(deps Deps) (*App, error) {
	cfg := deps.Config
	if err := db.Migrate(deps.DB); err != nil {
		return nil, err
	}
	if err := users.EnsureInitialAdmin(deps.DB, cfg); err != nil {
		return nil, err
	}

	now := deps.Now
	if now == nil {
		now = func() int64 { return time.Now().UnixMilli() }
	}
	sleep := deps.Sleep
	if sleep == nil {
		sleep = time.Sleep
	}
	httpClient := deps.HTTPClient
	if httpClient == nil {
		httpClient = http.DefaultClient
	}

	userRepo := users.NewRepo(deps.DB)
	sessionRepo := auth.NewSessionRepo(deps.DB, cfg.SessionSecret, now)
	limiter := auth.NewLoginRateLimiter(5, 15*60*1000, now)

	navidromeClient := navidrome.NewClient(navidrome.ClientOptions{
		BaseURL:    cfg.NavidromeURL,
		HTTPClient: httpClient,
		Timeout:    10 * time.Second,
	})
	catalog := deps.Catalog
	if catalog == nil {
		catalog = navidrome.NewCatalogService(navidromeClient, navidrome.CatalogOptions{Now: deps.Now})
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	routes.RegisterAuth(mux, routes.AuthDeps{
		Config:   cfg,
		Users:    userRepo,
		Sessions: sessionRepo,
		Limiter:  limiter,
		Sleep:    sleep,
	})
	routes.RegisterMe(mux, routes.MeDeps{
		Users:    userRepo,
		Sessions: sessionRepo,
	})
	routes.RegisterAdmin(mux, routes.AdminDeps{
		Config:     cfg,
		Users:      userRepo,
		Sessions:   sessionRepo,
		HTTPClient: httpClient,
	})
	routes.RegisterMusic(mux, routes.MusicDeps{
		Config:     cfg,
		Users:      userRepo,
		Sessions:   sessionRepo,
		HTTPClient: httpClient,
		Now:        deps.Now,
		Catalog:    catalog,
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "接口不存在")
	})

	handler := auth.CORS(cfg)(auth.OriginGuard(cfg)(mux))

	return &App{
		Handler:    handler,
		Config:     cfg,
		DB:         deps.DB,
		Users:      userRepo,
		Sessions:   sessionRepo,
		Limiter:    limiter,
		Sleep:      sleep,
		HTTPClient: httpClient,
		Catalog:    catalog,
	}, nil
}
