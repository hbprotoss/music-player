package main

import (
	"os"
	"path/filepath"
	"testing"
)

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func TestResolveBaseDir(t *testing.T) {
	t.Run("repo root stays cwd", func(t *testing.T) {
		root := t.TempDir()
		writeFile(t, filepath.Join(root, ".env"), "SESSION_SECRET=x\n")
		if got := resolveBaseDir(root); got != root {
			t.Fatalf("resolveBaseDir(%q) = %q, want %q", root, got, root)
		}
	})

	t.Run("server module dir uses parent when it has no .env", func(t *testing.T) {
		root := t.TempDir()
		serverDir := filepath.Join(root, "server")
		if err := os.MkdirAll(serverDir, 0o755); err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(serverDir, "go.mod"), "module example.com/server\n")
		if got := resolveBaseDir(serverDir); got != root {
			t.Fatalf("resolveBaseDir(%q) = %q, want %q", serverDir, got, root)
		}
	})

	t.Run("cwd with its own .env stays cwd", func(t *testing.T) {
		root := t.TempDir()
		serverDir := filepath.Join(root, "server")
		if err := os.MkdirAll(serverDir, 0o755); err != nil {
			t.Fatal(err)
		}
		writeFile(t, filepath.Join(serverDir, "go.mod"), "module example.com/server\n")
		writeFile(t, filepath.Join(serverDir, ".env"), "SESSION_SECRET=y\n")
		if got := resolveBaseDir(serverDir); got != serverDir {
			t.Fatalf("resolveBaseDir(%q) = %q, want %q", serverDir, got, serverDir)
		}
	})
}

func TestResolveDBPath(t *testing.T) {
	base := t.TempDir()

	if got, want := resolveDBPath(base, "./data/shiyin.sqlite"), filepath.Join(base, "data", "shiyin.sqlite"); got != want {
		t.Fatalf("relative DB_PATH resolved to %q, want %q", got, want)
	}
	abs := filepath.Join(base, "abs.sqlite")
	if got := resolveDBPath(base, abs); got != abs {
		t.Fatalf("absolute DB_PATH changed to %q, want %q", got, abs)
	}
	if got := resolveDBPath(base, ":memory:"); got != ":memory:" {
		t.Fatalf(":memory: changed to %q", got)
	}
}
