package routes_test

import (
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func searchCatalogUpstreamHandler(w http.ResponseWriter, r *http.Request) {
	switch {
	case strings.HasSuffix(r.URL.Path, "/rest/search3"):
		writeSubsonicOK(w, `"searchResult3":{
			"song":[
				{"id":"s1","title":"Night Sea","artist":"陈屿","artistId":"ar1","album":"夜海","albumId":"a1","genre":"Ambient","duration":200},
				{"id":"s2","title":"Dawn","artist":"Other","artistId":"ar2","album":"Morning","albumId":"a2","genre":"Pop","duration":180}
			],
			"album":[
				{"id":"a1","name":"Night Sea EP","artist":"陈屿","genre":"Ambient","songCount":1},
				{"id":"a2","name":"Morning","artist":"Other","genre":"Pop","songCount":1}
			],
			"artist":[
				{"id":"ar1","name":"陈屿","albumCount":1},
				{"id":"ar2","name":"Other","albumCount":1}
			]
		}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
		writeSubsonicOK(w, `"playlists":{"playlist":[
			{"id":"p1","name":"夜海歌单","comment":"night sea mix","owner":"陈屿","songCount":1},
			{"id":"p2","name":"Other","comment":"upbeat","owner":"Other","songCount":1}
		]}`)
	default:
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	}
}

func TestMusicSearchCatalog(t *testing.T) {
	upstream := newMusicUpstream(t, searchCatalogUpstreamHandler)
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	search := func(query string) map[string]any {
		t.Helper()
		res := doRequest(t, app.Handler, http.MethodGet, "/api/search?"+query, "", headers)
		if res.Code != http.StatusOK {
			t.Fatalf("/api/search?%s status = %d, want 200; body = %s", query, res.Code, res.Body.String())
		}
		if strings.Contains(res.Body.String(), musicTestAPIKey) {
			t.Fatalf("response leaks API key: %s", res.Body.String())
		}
		return decodeJSON(t, res)
	}

	sea := search("q=sea")
	if sea["query"] != "sea" {
		t.Fatalf("query = %v, want sea", sea["query"])
	}
	if ids := trackIDs(t, sea["tracks"]); !equalStrings(ids, []string{"s1"}) {
		t.Fatalf("sea tracks = %v, want [s1]", ids)
	}
	if ids := mapIDs(t, sea["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("sea albums = %v, want [a1]", ids)
	}
	if ids := mapIDs(t, sea["artists"]); len(ids) != 0 {
		t.Fatalf("sea artists = %v, want []", ids)
	}
	if ids := mapIDs(t, sea["playlists"]); !equalStrings(ids, []string{"p1"}) {
		t.Fatalf("sea playlists = %v, want [p1]", ids)
	}
	if sea["total"] != float64(3) {
		t.Fatalf("sea total = %v, want 3", sea["total"])
	}

	upper := search("q=SEA")
	if ids := trackIDs(t, upper["tracks"]); !equalStrings(ids, []string{"s1"}) {
		t.Fatalf("SEA tracks = %v, want [s1]", ids)
	}
	if ids := mapIDs(t, upper["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("SEA albums = %v, want [a1]", ids)
	}
	if ids := mapIDs(t, upper["playlists"]); !equalStrings(ids, []string{"p1"}) {
		t.Fatalf("SEA playlists = %v, want [p1]", ids)
	}
	if upper["total"] != float64(3) {
		t.Fatalf("SEA total = %v, want 3", upper["total"])
	}

	zh := search("q=" + url.QueryEscape("陈"))
	if ids := trackIDs(t, zh["tracks"]); !equalStrings(ids, []string{"s1"}) {
		t.Fatalf("zh tracks = %v, want [s1]", ids)
	}
	if ids := mapIDs(t, zh["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("zh albums = %v, want [a1]", ids)
	}
	if ids := mapIDs(t, zh["artists"]); !equalStrings(ids, []string{"ar1"}) {
		t.Fatalf("zh artists = %v, want [ar1]", ids)
	}
	if ids := mapIDs(t, zh["playlists"]); !equalStrings(ids, []string{"p1"}) {
		t.Fatalf("zh playlists = %v, want [p1]", ids)
	}
	if zh["total"] != float64(4) {
		t.Fatalf("zh total = %v, want 4", zh["total"])
	}

	albumsOnly := search("q=night&type=album")
	for _, key := range []string{"tracks", "artists", "playlists"} {
		if ids := mapIDs(t, albumsOnly[key]); len(ids) != 0 {
			t.Fatalf("albumsOnly %s = %v, want []", key, ids)
		}
	}
	if ids := mapIDs(t, albumsOnly["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("albumsOnly albums = %v, want [a1]", ids)
	}
	if albumsOnly["total"] != float64(1) {
		t.Fatalf("albumsOnly total = %v, want 1", albumsOnly["total"])
	}

	genre := search("q=ambient&type=song")
	if ids := trackIDs(t, genre["tracks"]); !equalStrings(ids, []string{"s1"}) {
		t.Fatalf("genre tracks = %v, want [s1]", ids)
	}

	empty := search("q=%20%20")
	wantEmpty := map[string]any{
		"query":     "",
		"tracks":    []any{},
		"albums":    []any{},
		"artists":   []any{},
		"playlists": []any{},
		"total":     float64(0),
	}
	if mustJSON(empty) != mustJSON(wantEmpty) {
		t.Fatalf("empty = %s, want %s", mustJSON(empty), mustJSON(wantEmpty))
	}
}

func TestMusicSearchEmptyQueryAndInvalidType(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	res := doRequest(t, app.Handler, http.MethodGet, "/api/search?q=", "", headers)
	if res.Code != http.StatusOK {
		t.Fatalf("empty status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	want := `{"query":"","tracks":[],"albums":[],"artists":[],"playlists":[],"total":0}`
	if res.Body.String() != want {
		t.Fatalf("empty body = %s, want %s", res.Body.String(), want)
	}

	bad := doRequest(t, app.Handler, http.MethodGet, "/api/search?q=x&type=bad", "", headers)
	if bad.Code != http.StatusBadRequest {
		t.Fatalf("bad status = %d, want 400; body = %s", bad.Code, bad.Body.String())
	}
	body := decodeJSON(t, bad)
	if code := errorCode(t, body); code != "invalid_request" {
		t.Fatalf("bad error code = %q", code)
	}
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func discoverUpstreamHandler(w http.ResponseWriter, r *http.Request) {
	switch {
	case strings.HasSuffix(r.URL.Path, "/rest/getAlbumList2"):
		albumType := r.URL.Query().Get("type")
		writeSubsonicOK(w, `"albumList2":{"album":[{"id":"a-`+albumType+`","name":"Album `+albumType+`","artist":"甲","songCount":1}]}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getGenres"):
		writeSubsonicOK(w, `"genres":{"genre":[{"value":"Rock","songCount":1},{"value":"Jazz","songCount":2},{"value":7}]}`)
	default:
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	}
}

func TestMusicDiscover(t *testing.T) {
	upstream := newMusicUpstream(t, discoverUpstreamHandler)
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	res := doRequest(t, app.Handler, http.MethodGet, "/api/discover", "", headers)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)

	genres, ok := body["genres"].([]any)
	if !ok || len(genres) != 2 || genres[0] != "Rock" || genres[1] != "Jazz" {
		t.Fatalf("genres = %v, want [Rock Jazz]", body["genres"])
	}
	for _, albumType := range []string{"newest", "frequent", "recent", "starred", "random"} {
		if ids := mapIDs(t, body[albumType]); !equalStrings(ids, []string{"a-" + albumType}) {
			t.Fatalf("%s ids = %v, want [a-%s]", albumType, ids, albumType)
		}
	}

	upstream.mu.Lock()
	paths := append([]string(nil), upstream.paths...)
	queries := append([]url.Values(nil), upstream.queries...)
	upstream.mu.Unlock()

	albumTypes := make([]string, 0, 5)
	genresCalled := false
	for i, path := range paths {
		switch {
		case strings.HasSuffix(path, "/rest/getAlbumList2"):
			albumTypes = append(albumTypes, queries[i].Get("type"))
			if got := queries[i].Get("size"); got != "20" {
				t.Fatalf("getAlbumList2 size = %q, want 20", got)
			}
		case strings.HasSuffix(path, "/rest/getGenres"):
			genresCalled = true
		default:
			t.Fatalf("unexpected upstream path %s", path)
		}
	}
	wantTypes := []string{"frequent", "newest", "random", "recent", "starred"}
	sortStrings(albumTypes)
	if !equalStrings(albumTypes, wantTypes) {
		t.Fatalf("album list types = %v, want %v", albumTypes, wantTypes)
	}
	if !genresCalled {
		t.Fatal("getGenres was not called")
	}
}

func TestMusicDiscoverConcurrent(t *testing.T) {
	arrived := make(chan struct{}, 6)
	release := make(chan struct{})
	var releaseOnce sync.Once
	releaseAll := func() { releaseOnce.Do(func() { close(release) }) }
	defer releaseAll()

	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		arrived <- struct{}{}
		select {
		case <-release:
		case <-time.After(2 * time.Second):
		}
		discoverUpstreamHandler(w, r)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	done := make(chan int, 1)
	go func() {
		res := doRequest(t, app.Handler, http.MethodGet, "/api/discover", "",
			map[string]string{"Cookie": cookie})
		done <- res.Code
	}()

	for i := 0; i < 6; i++ {
		select {
		case <-arrived:
		case <-time.After(2 * time.Second):
			t.Fatalf("discover requests were not concurrent: only %d arrived", i)
		}
	}
	releaseAll()
	select {
	case code := <-done:
		if code != http.StatusOK {
			t.Fatalf("status = %d, want 200", code)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("discover request did not finish")
	}
}

func TestMusicDiscoverError(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getGenres") {
			writeSubsonicFailed(w, 40, "Wrong username or password")
			return
		}
		discoverUpstreamHandler(w, r)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/discover", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusBadGateway {
		t.Fatalf("status = %d, want 502; body = %s", res.Code, res.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_auth_failed" {
		t.Fatalf("error code = %q", code)
	}
}

func TestMoodsListAndDetail(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/getGenres"):
			writeSubsonicOK(w, `"genres":{"genre":[{"value":"Rock"},{"value":"Jazz"},{"value":""},{"value":42}]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getAlbumList2"):
			albumType := r.URL.Query().Get("type")
			genre := r.URL.Query().Get("genre")
			id := "alb-x"
			if r.URL.Query().Get("size") == "12" {
				if genre == "" {
					genre = "none"
				}
				id = "alb-" + albumType + "-" + genre
			}
			writeSubsonicOK(w, `"albumList2":{"album":[{"id":"`+id+`","name":"Album","artist":"甲","songCount":1}]}`)
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	moodsRes := doRequest(t, app.Handler, http.MethodGet, "/api/moods", "", headers)
	if moodsRes.Code != http.StatusOK {
		t.Fatalf("moods status = %d, want 200; body = %s", moodsRes.Code, moodsRes.Body.String())
	}
	wantMoods := `{"moods":[{"id":"foryou","label":"为你推荐"},{"id":"genre:Rock","label":"Rock"},{"id":"genre:Jazz","label":"Jazz"}]}`
	if moodsRes.Body.String() != wantMoods {
		t.Fatalf("moods body = %s, want %s", moodsRes.Body.String(), wantMoods)
	}

	resetUpstream := func() {
		upstream.mu.Lock()
		upstream.paths = nil
		upstream.queries = nil
		upstream.mu.Unlock()
	}

	resetUpstream()
	foryouRes := doRequest(t, app.Handler, http.MethodGet, "/api/moods/foryou", "", headers)
	if foryouRes.Code != http.StatusOK {
		t.Fatalf("foryou status = %d, want 200; body = %s", foryouRes.Code, foryouRes.Body.String())
	}
	foryou := decodeJSON(t, foryouRes)
	if ids := mapIDs(t, foryou["albums"]); !equalStrings(ids, []string{"alb-random-none"}) {
		t.Fatalf("foryou albums = %v, want [alb-random-none]", ids)
	}
	firstQuery := upstream.query(0)
	if got := firstQuery.Get("type"); got != "random" {
		t.Fatalf("foryou type = %q, want random", got)
	}
	if got := firstQuery.Get("size"); got != "12" {
		t.Fatalf("foryou size = %q, want 12", got)
	}

	resetUpstream()
	genreRes := doRequest(t, app.Handler, http.MethodGet, "/api/moods/genre:Rock", "", headers)
	if genreRes.Code != http.StatusOK {
		t.Fatalf("genre status = %d, want 200; body = %s", genreRes.Code, genreRes.Body.String())
	}
	if strings.Contains(genreRes.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", genreRes.Body.String())
	}
	genreBody := decodeJSON(t, genreRes)
	if ids := mapIDs(t, genreBody["albums"]); !equalStrings(ids, []string{"alb-byGenre-Rock"}) {
		t.Fatalf("genre albums = %v, want [alb-byGenre-Rock]", ids)
	}
	genreQuery := upstream.query(0)
	if got := genreQuery.Get("type"); got != "byGenre" {
		t.Fatalf("genre type = %q, want byGenre", got)
	}
	if got := genreQuery.Get("genre"); got != "Rock" {
		t.Fatalf("genre genre = %q, want Rock", got)
	}
	if got := genreQuery.Get("size"); got != "12" {
		t.Fatalf("genre size = %q, want 12", got)
	}

	resetUpstream()
	for _, path := range []string{"/api/moods/unknown", "/api/moods/genre:"} {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusNotFound {
			t.Fatalf("%s status = %d, want 404; body = %s", path, res.Code, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "not_found" {
			t.Fatalf("%s error code = %q", path, code)
		}
	}
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func TestMusicSearchAndMoodsAuth(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	paths := []string{
		"/api/search?q=x",
		"/api/discover",
		"/api/moods",
		"/api/moods/foryou",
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
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func sortStrings(values []string) {
	for i := 1; i < len(values); i++ {
		for j := i; j > 0 && values[j] < values[j-1]; j-- {
			values[j], values[j-1] = values[j-1], values[j]
		}
	}
}
