package routes_test

import (
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

func lastUpstreamCall(t *testing.T, u *musicUpstream) (string, url.Values) {
	t.Helper()
	u.mu.Lock()
	defer u.mu.Unlock()
	if len(u.paths) == 0 {
		t.Fatal("no upstream call recorded")
	}
	return u.paths[len(u.paths)-1], u.queries[len(u.queries)-1]
}

func TestMusicStateStarMappingAndCacheInvalidation(t *testing.T) {
	var searchCount atomic.Int32
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/search3"):
			searchCount.Add(1)
			writeSubsonicOK(w, `"searchResult3":{"song":[],"album":[],"artist":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
			writeSubsonicOK(w, `"playlists":{"playlist":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/star"), strings.HasSuffix(r.URL.Path, "/rest/unstar"):
			writeSubsonicOK(w, "")
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	statsBefore := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "", headers)
	if statsBefore.Code != http.StatusOK {
		t.Fatalf("stats before status = %d, want 200; body = %s", statsBefore.Code, statsBefore.Body.String())
	}
	if got := searchCount.Load(); got != 1 {
		t.Fatalf("search count before = %d, want 1", got)
	}

	album := doRequest(t, app.Handler, http.MethodPut, "/api/star",
		`{"id":"a1","type":"album","starred":true}`, headers)
	if album.Code != http.StatusOK {
		t.Fatalf("star album status = %d, want 200; body = %s", album.Code, album.Body.String())
	}
	if album.Body.String() != `{"ok":true,"starred":true}` {
		t.Fatalf("star album body = %s", album.Body.String())
	}
	albumPath, albumQuery := lastUpstreamCall(t, upstream)
	if !strings.HasSuffix(albumPath, "/rest/star") {
		t.Fatalf("album call path = %q, want /rest/star", albumPath)
	}
	if got := albumQuery.Get("albumId"); got != "a1" {
		t.Fatalf("albumId = %q, want a1", got)
	}
	if albumQuery.Has("id") {
		t.Fatalf("album star must not include id param: %v", albumQuery)
	}

	statsAfter := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "", headers)
	if statsAfter.Code != http.StatusOK {
		t.Fatalf("stats after status = %d, want 200; body = %s", statsAfter.Code, statsAfter.Body.String())
	}
	if got := searchCount.Load(); got != 2 {
		t.Fatalf("search count after = %d, want 2", got)
	}

	cases := []struct {
		starType string
		starred  bool
		method   string
		param    string
	}{
		{starType: "song", starred: false, method: "unstar", param: "id"},
		{starType: "artist", starred: true, method: "star", param: "artistId"},
		{starType: "playlist", starred: false, method: "unstar", param: "playlistId"},
	}
	for _, item := range cases {
		body := `{"id":"x1","type":"` + item.starType + `","starred":` +
			map[bool]string{true: "true", false: "false"}[item.starred] + `}`
		res := doRequest(t, app.Handler, http.MethodPut, "/api/star", body, headers)
		if res.Code != http.StatusOK {
			t.Fatalf("%s star status = %d, want 200; body = %s", item.starType, res.Code, res.Body.String())
		}
		want := `{"ok":true,"starred":` + map[bool]string{true: "true", false: "false"}[item.starred] + `}`
		if res.Body.String() != want {
			t.Fatalf("%s star body = %s, want %s", item.starType, res.Body.String(), want)
		}
		if strings.Contains(res.Body.String(), musicTestAPIKey) {
			t.Fatalf("response leaks API key: %s", res.Body.String())
		}
		path, query := lastUpstreamCall(t, upstream)
		if !strings.HasSuffix(path, "/rest/"+item.method) {
			t.Fatalf("%s call path = %q, want /rest/%s", item.starType, path, item.method)
		}
		if got := query.Get(item.param); got != "x1" {
			t.Fatalf("%s param %s = %q, want x1", item.starType, item.param, got)
		}
		if item.param != "id" && query.Has("id") {
			t.Fatalf("%s star must not include id param: %v", item.starType, query)
		}
	}
}

func TestMusicStateStarInvalidBody(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	bodies := []string{
		`{"id":"x","type":"bad","starred":true}`,
		`{"id":"","type":"song","starred":true}`,
		`{"id":"x","type":"song","starred":"yes"}`,
		`{"type":"song","starred":true}`,
		`{"id":"x","type":"song"}`,
		`["x"]`,
		`not-json`,
	}
	for _, body := range bodies {
		res := doRequest(t, app.Handler, http.MethodPut, "/api/star", body, headers)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("body %s status = %d, want 400; body = %s", body, res.Code, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "invalid_request" {
			t.Fatalf("body %s error code = %q", body, code)
		}
	}
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func TestMusicStateStarredMapping(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getStarred2") {
			writeSubsonicOK(w, `"starred2":{
				"song":[
					{"id":"s1","title":"一","artist":"甲","artistId":"ar1","album":"专","albumId":"a1","duration":10,"starred":"2026-01-01"}
				],
				"album":[{"id":"a1","name":"专","artist":"甲","songCount":1,"duration":10}],
				"artist":[{"id":"ar1","name":"甲","albumCount":1}],
				"playlist":[{"id":"p1","name":"列表","songCount":1,"duration":10}]
			}`)
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/starred", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	tracks, ok := body["tracks"].([]any)
	if !ok || len(tracks) != 1 {
		t.Fatalf("tracks = %v", body["tracks"])
	}
	track, _ := tracks[0].(map[string]any)
	if track["id"] != "s1" || track["starred"] != true || track["title"] != "一" || track["artist"] != "甲" {
		t.Fatalf("track = %v", track)
	}
	if ids := mapIDs(t, body["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("albums = %v", ids)
	}
	if ids := mapIDs(t, body["artists"]); !equalStrings(ids, []string{"ar1"}) {
		t.Fatalf("artists = %v", ids)
	}
	if ids := mapIDs(t, body["playlists"]); !equalStrings(ids, []string{"p1"}) {
		t.Fatalf("playlists = %v", ids)
	}
}

func TestMusicStateStarredEmpty(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getStarred2") {
			writeSubsonicOK(w, "")
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/starred", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	want := `{"tracks":[],"albums":[],"artists":[],"playlists":[]}`
	if res.Body.String() != want {
		t.Fatalf("body = %s, want %s", res.Body.String(), want)
	}
}

func TestMusicStateScrobble(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/scrobble") {
			writeSubsonicOK(w, "")
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	before := time.Now().UnixMilli()
	res := doRequest(t, app.Handler, http.MethodPost, "/api/scrobble",
		`{"submissions":[{"id":"t1"},{"id":"t2","time":123,"submission":false},{"id":"t0","time":0}]}`,
		headers)
	after := time.Now().UnixMilli()
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if res.Body.String() != `{"ok":true,"count":3}` {
		t.Fatalf("body = %s", res.Body.String())
	}
	if upstream.requestCount() != 3 {
		t.Fatalf("upstream calls = %d, want 3", upstream.requestCount())
	}

	upstream.mu.Lock()
	paths := append([]string(nil), upstream.paths...)
	queries := append([]url.Values(nil), upstream.queries...)
	upstream.mu.Unlock()

	for i, path := range paths {
		if !strings.HasSuffix(path, "/rest/scrobble") {
			t.Fatalf("call %d path = %q, want /rest/scrobble", i, path)
		}
	}
	if got := queries[0].Get("id"); got != "t1" {
		t.Fatalf("first id = %q, want t1", got)
	}
	defaultTime := queries[0].Get("time")
	if defaultTime == "" {
		t.Fatal("first time param missing")
	}
	parsedTime := parseInt64(t, defaultTime)
	if parsedTime < before || parsedTime > after {
		t.Fatalf("default time = %d, want within [%d, %d]", parsedTime, before, after)
	}
	if got := queries[0].Get("submission"); got != "true" {
		t.Fatalf("first submission = %q, want true", got)
	}
	if got := queries[1].Get("id"); got != "t2" {
		t.Fatalf("second id = %q, want t2", got)
	}
	if got := queries[1].Get("time"); got != "123" {
		t.Fatalf("second time = %q, want 123", got)
	}
	if got := queries[1].Get("submission"); got != "false" {
		t.Fatalf("second submission = %q, want false", got)
	}
	if got := queries[2].Get("id"); got != "t0" {
		t.Fatalf("third id = %q, want t0", got)
	}
	if got := queries[2].Get("time"); got != "0" {
		t.Fatalf("third time = %q, want 0", got)
	}
	if got := queries[2].Get("submission"); got != "true" {
		t.Fatalf("third submission = %q, want true", got)
	}

	many := make([]string, 101)
	for i := range many {
		many[i] = `{"id":"t` + itoa(int64(i)) + `"}`
	}
	tooMany := doRequest(t, app.Handler, http.MethodPost, "/api/scrobble",
		`{"submissions":[`+strings.Join(many, ",")+`]}`, headers)
	if tooMany.Code != http.StatusBadRequest {
		t.Fatalf("too many status = %d, want 400; body = %s", tooMany.Code, tooMany.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, tooMany)); code != "invalid_request" {
		t.Fatalf("too many error code = %q", code)
	}
	if upstream.requestCount() != 3 {
		t.Fatalf("upstream calls after too many = %d, want 3", upstream.requestCount())
	}

	invalidBodies := []string{
		`{}`,
		`{"submissions":[]}`,
		`{"submissions":"x"}`,
		`{"submissions":[{"id":""}]}`,
		`{"submissions":[{"id":"x","time":"123"}]}`,
		`{"submissions":[{"id":"x","time":null}]}`,
		`{"submissions":[{"id":"x","submission":"true"}]}`,
		`{"submissions":["x"]}`,
		`not-json`,
	}
	for _, body := range invalidBodies {
		bad := doRequest(t, app.Handler, http.MethodPost, "/api/scrobble", body, headers)
		if bad.Code != http.StatusBadRequest {
			t.Fatalf("body %s status = %d, want 400; body = %s", body, bad.Code, bad.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, bad)); code != "invalid_request" {
			t.Fatalf("body %s error code = %q", body, code)
		}
	}
	if upstream.requestCount() != 3 {
		t.Fatalf("upstream calls after invalid bodies = %d, want 3", upstream.requestCount())
	}
}

func TestMusicStateAuth(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	jsonHeaders := map[string]string{"Content-Type": "application/json"}

	requests := []struct {
		path   string
		method string
		body   string
	}{
		{path: "/api/star", method: http.MethodPut, body: `{"id":"x","type":"song","starred":true}`},
		{path: "/api/starred", method: http.MethodGet, body: ""},
		{path: "/api/scrobble", method: http.MethodPost, body: `{"submissions":[{"id":"x"}]}`},
	}
	for _, req := range requests {
		res := doRequest(t, app.Handler, req.method, req.path, req.body, jsonHeaders)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("%s status = %d, want 401", req.path, res.Code)
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "unauthenticated" {
			t.Fatalf("%s error code = %q", req.path, code)
		}
	}

	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	for _, req := range requests {
		headers := map[string]string{"Content-Type": "application/json", "Cookie": cookie}
		res := doRequest(t, app.Handler, req.method, req.path, req.body, headers)
		if res.Code != http.StatusConflict {
			t.Fatalf("%s status = %d, want 409", req.path, res.Code)
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_not_bound" {
			t.Fatalf("%s error code = %q", req.path, code)
		}
	}
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func parseInt64(t *testing.T, raw string) int64 {
	t.Helper()
	var value int64
	for _, ch := range raw {
		if ch < '0' || ch > '9' {
			t.Fatalf("not an integer: %q", raw)
		}
		value = value*10 + int64(ch-'0')
	}
	return value
}
