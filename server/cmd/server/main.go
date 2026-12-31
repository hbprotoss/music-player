package main

import (
	"bufio"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/hbprotoss/music-player/server/internal/app"
	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/db"
)

func loadDotEnv(path string) map[string]string {
	values := map[string]string{}
	file, err := os.Open(path)
	if err != nil {
		return values
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if strings.HasPrefix(line, "export ") {
			line = strings.TrimSpace(strings.TrimPrefix(line, "export "))
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		value = strings.TrimSpace(value)
		if len(value) >= 2 {
			if (value[0] == '"' && value[len(value)-1] == '"') || (value[0] == '\'' && value[len(value)-1] == '\'') {
				value = value[1 : len(value)-1]
			}
		}
		values[key] = value
	}
	return values
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// resolveBaseDir picks the directory that holds .env and anchors relative DB paths.
// When launched from the Go module root (e.g. via `go -C server run ./cmd/server`)
// without its own .env, the parent repository root is used so behavior matches
// launching from the repository root.
func resolveBaseDir(cwd string) string {
	if fileExists(filepath.Join(cwd, "go.mod")) && !fileExists(filepath.Join(cwd, ".env")) {
		return filepath.Dir(cwd)
	}
	return cwd
}

func resolveDBPath(baseDir, dbPath string) string {
	if dbPath == ":memory:" || filepath.IsAbs(dbPath) {
		return dbPath
	}
	return filepath.Join(baseDir, dbPath)
}

func loadEnv(baseDir string) map[string]string {
	env := loadDotEnv(filepath.Join(baseDir, ".env"))
	for _, entry := range os.Environ() {
		key, value, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		env[key] = value
	}
	return env
}

func main() {
	cwd, err := os.Getwd()
	if err != nil {
		log.Fatal(err)
	}
	baseDir := resolveBaseDir(cwd)
	cfg, err := config.Load(loadEnv(baseDir))
	if err != nil {
		log.Fatal(err)
	}
	cfg.DBPath = resolveDBPath(baseDir, cfg.DBPath)
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatal(err)
	}
	defer database.Close()
	application, err := app.New(app.Deps{Config: cfg, DB: database})
	if err != nil {
		log.Fatal(err)
	}

	addr := net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	server := &http.Server{Addr: addr, Handler: application.Handler}
	log.Printf("SHIYIN API listening on http://%s:%d", cfg.Host, cfg.Port)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
