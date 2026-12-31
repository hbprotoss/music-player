package routes_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func TestMusicAlbumDetailSortsDiscAndTrack(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getAlbum") {
			if got := r.URL.Query().Get("id"); got != "a1" {
				t.Errorf("id = %q, want a1", got)
			}
			writeSubsonicOK(w, `"album":{
				"id":"a1","name":"夜海","artist":"陈屿","artistId":"ar1","songCount":2,"duration":300,
				"song":[
					{"id":"s2","title":"第二首","artist":"陈屿","album":"夜海","discNumber":1,"track":2,"duration":120},
					{"id":"s1","title":"第一首","artist":"陈屿","album":"夜海","discNumber":1,"track":1,"duration":180}
				]
			}`)
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/albums/a1", "", map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	album, _ := body["album"].(map[string]any)
	if album["id"] != "a1" || album["title"] != "夜海" || album["artist"] != "陈屿" || album["songCount"] != float64(2) {
		t.Fatalf("album = %v", album)
	}
	if ids := trackIDs(t, body["songs"]); !equalStrings(ids, []string{"s1", "s2"}) {
		t.Fatalf("song ids = %v, want [s1 s2]", ids)
	}
}

func TestMusicArtistDetailAggregatesSongsFromCatalog(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/getArtist"):
			if got := r.URL.Query().Get("id"); got != "ar1" {
				t.Errorf("id = %q, want ar1", got)
			}
			writeSubsonicOK(w, `"artist":{
				"id":"ar1","name":"陈屿","albumCount":1,
				"album":[{"id":"a1","name":"夜海","artist":"陈屿","artistId":"ar1","songCount":2}]
			}`)
		case strings.HasSuffix(r.URL.Path, "/rest/search3"):
			writeSubsonicOK(w, `"searchResult3":{
				"song":[
					{"id":"s1","title":"一","artist":"陈屿","artistId":"ar1","album":"夜海"},
					{"id":"s2","title":"二","artist":"其他","artistId":"ar2","album":"别的"},
					{"id":"s3","title":"三","artist":"陈屿","artistId":"ar1","album":"夜海"}
				],
				"album":[],
				"artist":[]
			}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
			writeSubsonicOK(w, `"playlists":{"playlist":[]}`)
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/artists/ar1", "", map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	artist, _ := body["artist"].(map[string]any)
	if artist["id"] != "ar1" || artist["name"] != "陈屿" {
		t.Fatalf("artist = %v", artist)
	}
	if ids := mapIDs(t, body["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("album ids = %v, want [a1]", ids)
	}
	if ids := trackIDs(t, body["songs"]); !equalStrings(ids, []string{"s1", "s3"}) {
		t.Fatalf("song ids = %v, want [s1 s3]", ids)
	}
}

func TestMusicPlaylistDetailMapsEntries(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getPlaylist") {
			if got := r.URL.Query().Get("id"); got != "p1" {
				t.Errorf("id = %q, want p1", got)
			}
			writeSubsonicOK(w, `"playlist":{
				"id":"p1","name":"夜海歌单","owner":"陈屿","public":true,"songCount":2,"duration":30,
				"entry":[
					{"id":"s1","title":"一","artist":"陈屿","album":"夜海","duration":10},
					{"id":"s2","title":"二","artist":"陈屿","album":"夜海","duration":20}
				]
			}`)
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/playlists/p1", "", map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	playlist, _ := body["playlist"].(map[string]any)
	if playlist["id"] != "p1" || playlist["title"] != "夜海歌单" || playlist["public"] != true {
		t.Fatalf("playlist = %v", playlist)
	}
	if ids := trackIDs(t, body["tracks"]); !equalStrings(ids, []string{"s1", "s2"}) {
		t.Fatalf("track ids = %v, want [s1 s2]", ids)
	}
}

func TestMusicLyricsPrefersStructuredLyrics(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getLyricsBySongId") {
			if got := r.URL.Query().Get("id"); got != "t1" {
				t.Errorf("id = %q, want t1", got)
			}
			writeSubsonicOK(w, `"lyricsList":{"structuredLyrics":[{
				"synced":true,
				"line":[
					{"start":500,"value":"第一句","translation":"one"},
					{"start":2000,"value":"第二句"}
				]
			}]}`)
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/lyrics", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	if body["synced"] != true {
		t.Fatalf("synced = %v, want true", body["synced"])
	}
	lines, _ := body["lines"].([]any)
	if len(lines) != 2 {
		t.Fatalf("lines = %v", lines)
	}
	first, _ := lines[0].(map[string]any)
	if first["start"] != float64(0.5) || first["text"] != "第一句" || first["translation"] != "one" {
		t.Fatalf("first line = %v", first)
	}
	second, _ := lines[1].(map[string]any)
	if second["start"] != float64(2) || second["text"] != "第二句" {
		t.Fatalf("second line = %v", second)
	}
	if _, exists := second["translation"]; exists {
		t.Fatalf("second line should omit translation: %v", second)
	}
}

func TestMusicLyricsFallbackToPlainLyrics(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/getLyricsBySongId"):
			writeSubsonicOK(w, `"lyricsList":{"structuredLyrics":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getSong"):
			if got := r.URL.Query().Get("id"); got != "t1" {
				t.Errorf("id = %q, want t1", got)
			}
			writeSubsonicOK(w, `"song":{"id":"t1","title":"夜海","artist":"陈屿"}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getLyrics"):
			if got := r.URL.Query().Get("artist"); got != "陈屿" {
				t.Errorf("artist = %q, want 陈屿", got)
			}
			if got := r.URL.Query().Get("title"); got != "夜海" {
				t.Errorf("title = %q, want 夜海", got)
			}
			writeSubsonicOK(w, `"lyrics":{"value":"a\n\nb"}`)
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1/lyrics", "", headers)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	if body["synced"] != false {
		t.Fatalf("synced = %v, want false", body["synced"])
	}
	lines, _ := body["lines"].([]any)
	if len(lines) != 2 {
		t.Fatalf("lines = %v", lines)
	}
	if first, _ := lines[0].(map[string]any); first["text"] != "a" {
		t.Fatalf("first line = %v", first)
	}
	if second, _ := lines[1].(map[string]any); second["text"] != "b" {
		t.Fatalf("second line = %v", second)
	}

	emptyUpstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/getLyricsBySongId"):
			writeSubsonicOK(w, `"lyricsList":{"structuredLyrics":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getSong"):
			writeSubsonicOK(w, `"song":{"id":"t1","title":"夜海","artist":"陈屿"}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getLyrics"):
			writeSubsonicOK(w, `"lyrics":{"value":"   \n\n"}`)
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	secondApp := emptyUpstream.app(t)
	bindMusicNavidrome(t, secondApp)
	secondCookie, _, _ := testutil.Login(t, secondApp.Handler, "admin", "admin-pass-1")
	emptyRes := doRequest(t, secondApp.Handler, http.MethodGet, "/api/tracks/t1/lyrics", "",
		map[string]string{"Cookie": secondCookie})
	if emptyRes.Code != http.StatusOK {
		t.Fatalf("empty status = %d, want 200; body = %s", emptyRes.Code, emptyRes.Body.String())
	}
	if got := strings.TrimSpace(emptyRes.Body.String()); got != `{"synced":false,"lines":[]}` {
		t.Fatalf("empty lyrics body = %s", got)
	}
}

func TestMusicLyricsCode70ReturnsEmptyAndOtherErrorsMap(t *testing.T) {
	lyricsUpstream := func(code int) *musicUpstream {
		return newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
			switch {
			case strings.HasSuffix(r.URL.Path, "/rest/getLyricsBySongId"):
				writeSubsonicOK(w, `"lyricsList":{"structuredLyrics":[]}`)
			case strings.HasSuffix(r.URL.Path, "/rest/getSong"):
				writeSubsonicOK(w, `"song":{"id":"t1","title":"夜海","artist":"陈屿"}`)
			case strings.HasSuffix(r.URL.Path, "/rest/getLyrics"):
				writeSubsonicFailed(w, code, "failed")
			default:
				http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
			}
		})
	}

	noLyrics := lyricsUpstream(70).app(t)
	bindMusicNavidrome(t, noLyrics)
	cookie70, _, _ := testutil.Login(t, noLyrics.Handler, "admin", "admin-pass-1")
	res70 := doRequest(t, noLyrics.Handler, http.MethodGet, "/api/tracks/t1/lyrics", "",
		map[string]string{"Cookie": cookie70})
	if res70.Code != http.StatusOK {
		t.Fatalf("code 70 status = %d, want 200; body = %s", res70.Code, res70.Body.String())
	}
	if got := strings.TrimSpace(res70.Body.String()); got != `{"synced":false,"lines":[]}` {
		t.Fatalf("code 70 body = %s", got)
	}

	otherError := lyricsUpstream(0).app(t)
	bindMusicNavidrome(t, otherError)
	cookie0, _, _ := testutil.Login(t, otherError.Handler, "admin", "admin-pass-1")
	res0 := doRequest(t, otherError.Handler, http.MethodGet, "/api/tracks/t1/lyrics", "",
		map[string]string{"Cookie": cookie0})
	if res0.Code < 400 {
		t.Fatalf("code 0 status = %d, want >= 400", res0.Code)
	}
	body := decodeJSON(t, res0)
	if errorCode(t, body) == "" || errorMessage(t, body) == "" {
		t.Fatalf("code 0 error body = %v", body)
	}
}

func TestMusicDetailAndLyricsRequireAuthAndBinding(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	paths := []string{
		"/api/albums/a1",
		"/api/artists/ar1",
		"/api/playlists/p1",
		"/api/tracks/t1/lyrics",
	}
	for _, path := range paths {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", nil)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("%s status = %d, want 401", path, res.Code)
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "unauthenticated" {
			t.Fatalf("%s error code = %q", path, code)
		}
	}

	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	for _, path := range paths {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", map[string]string{"Cookie": cookie})
		if res.Code != http.StatusConflict {
			t.Fatalf("%s status = %d, want 409", path, res.Code)
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_not_bound" {
			t.Fatalf("%s error code = %q", path, code)
		}
	}
}

func TestMusicDetailMissingResourcesReturn404(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/getAlbum"),
			strings.HasSuffix(r.URL.Path, "/rest/getArtist"),
			strings.HasSuffix(r.URL.Path, "/rest/getPlaylist"):
			writeSubsonicOK(w, "")
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	for _, path := range []string{"/api/albums/missing", "/api/artists/missing", "/api/playlists/missing"} {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusNotFound {
			t.Fatalf("%s status = %d, want 404; body = %s", path, res.Code, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "not_found" {
			t.Fatalf("%s error code = %q", path, code)
		}
	}
}
