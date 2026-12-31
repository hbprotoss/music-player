package routes_test

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/config"
	"github.com/hbprotoss/music-player/server/internal/testutil"
)

const musicTestAPIKey = "nds_test_key"

type musicUpstream struct {
	srv *httptest.Server

	mu      sync.Mutex
	paths   []string
	queries []url.Values
}

func newMusicUpstream(t *testing.T, handler func(w http.ResponseWriter, r *http.Request)) *musicUpstream {
	t.Helper()
	u := &musicUpstream{}
	u.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u.mu.Lock()
		u.paths = append(u.paths, r.URL.Path)
		u.queries = append(u.queries, r.URL.Query())
		u.mu.Unlock()
		handler(w, r)
	}))
	t.Cleanup(u.srv.Close)
	return u
}

func (u *musicUpstream) app(t *testing.T) *testutil.TestApp {
	t.Helper()
	return testutil.MakeTestApp(t, func(cfg *config.Config) {
		cfg.NavidromeURL = u.srv.URL
	}, u.srv.Client())
}

func (u *musicUpstream) query(index int) url.Values {
	u.mu.Lock()
	defer u.mu.Unlock()
	if index >= len(u.queries) {
		return nil
	}
	return u.queries[index]
}

func (u *musicUpstream) requestCount() int {
	u.mu.Lock()
	defer u.mu.Unlock()
	return len(u.queries)
}

func writeSubsonicOK(w http.ResponseWriter, payload string) {
	w.Header().Set("Content-Type", "application/json")
	if payload == "" {
		_, _ = io.WriteString(w, `{"subsonic-response":{"status":"ok"}}`)
		return
	}
	_, _ = io.WriteString(w, `{"subsonic-response":{"status":"ok",`+payload+`}}`)
}

func writeSubsonicFailed(w http.ResponseWriter, code int, message string) {
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, `{"subsonic-response":{"status":"failed","error":{"code":`+
		itoa(int64(code))+`,"message":`+quoteJSON(message)+`}}}`)
}

func bindMusicNavidrome(t *testing.T, app *testutil.TestApp) {
	t.Helper()
	testutil.BindTestNavidrome(t, app.DB, app.Config, 1, "admin", musicTestAPIKey)
}

func catalogUpstreamHandler(w http.ResponseWriter, r *http.Request) {
	switch {
	case strings.HasSuffix(r.URL.Path, "/rest/search3"):
		writeSubsonicOK(w, `"searchResult3":{
			"song":[
				{"id":"t1","title":"B","artist":"甲","artistId":"ar1","album":"A1","duration":10,"created":"2026-01-02","starred":true},
				{"id":"t2","title":"A","artist":"乙","artistId":"ar2","album":"A2","duration":30,"created":"2026-01-01"}
			],
			"album":[{"id":"a1","name":"A1","artist":"甲","songCount":1,"duration":10}],
			"artist":[
				{"id":"ar1","name":"甲","albumCount":1},
				{"id":"ar2","name":"乙","albumCount":1}
			]
		}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
		writeSubsonicOK(w, `"playlists":{"playlist":[{"id":"p1","name":"列表","songCount":1,"duration":10}]}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getSong"):
		writeSubsonicOK(w, `"song":{"id":"t1","title":"B","artist":"甲","album":"A1","duration":10}`)
	default:
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	}
}

func TestMusicUnboundReturns409(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")

	res := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409; body = %s", res.Code, res.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_not_bound" {
		t.Fatalf("error code = %q", code)
	}
}

func TestMusicUnauthenticatedReturns401(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	for _, path := range []string{
		"/api/library/stats",
		"/api/songs",
		"/api/albums",
		"/api/artists",
		"/api/playlists",
		"/api/tracks/t1",
	} {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", nil)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("%s status = %d, want 401", path, res.Code)
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "unauthenticated" {
			t.Fatalf("%s error code = %q", path, code)
		}
	}
}

func TestMusicUnknownAPIPathStays404(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	res := doRequest(t, app.Handler, http.MethodGet, "/api/does-not-exist", "", nil)
	if res.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404; body = %s", res.Code, res.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, res)); code != "not_found" {
		t.Fatalf("error code = %q", code)
	}
}

func TestMusicLibraryAndSongs(t *testing.T) {
	upstream := newMusicUpstream(t, catalogUpstreamHandler)
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	get := func(path string) (*httptest.ResponseRecorder, map[string]any) {
		t.Helper()
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200; body = %s", path, res.Code, res.Body.String())
		}
		return res, decodeJSON(t, res)
	}

	_, stats := get("/api/library/stats")
	wantStats := map[string]any{"songs": float64(2), "albums": float64(1), "artists": float64(2), "playlists": float64(1)}
	for key, want := range wantStats {
		if stats[key] != want {
			t.Fatalf("stats[%q] = %v, want %v", key, stats[key], want)
		}
	}

	_, songs := get("/api/songs?sort=title&order=asc&limit=1&offset=0")
	if songs["total"] != float64(2) || songs["offset"] != float64(0) || songs["limit"] != float64(1) {
		t.Fatalf("songs paging = %v", songs)
	}
	if ids := trackIDs(t, songs["songs"]); len(ids) != 1 || ids[0] != "t2" {
		t.Fatalf("songs title asc ids = %v, want [t2]", ids)
	}

	_, recent := get("/api/songs")
	if recent["total"] != float64(2) || recent["offset"] != float64(0) || recent["limit"] != float64(50) {
		t.Fatalf("recent paging = %v", recent)
	}
	if ids := trackIDs(t, recent["songs"]); !equalStrings(ids, []string{"t1", "t2"}) {
		t.Fatalf("recent ids = %v, want [t1 t2]", ids)
	}

	_, byDuration := get("/api/songs?sort=duration&order=desc")
	if ids := trackIDs(t, byDuration["songs"]); !equalStrings(ids, []string{"t2", "t1"}) {
		t.Fatalf("duration desc ids = %v, want [t2 t1]", ids)
	}

	_, filtered := get("/api/songs?artistId=ar1")
	if filtered["total"] != float64(1) {
		t.Fatalf("filtered total = %v, want 1", filtered["total"])
	}
	if ids := trackIDs(t, filtered["songs"]); !equalStrings(ids, []string{"t1"}) {
		t.Fatalf("filtered ids = %v, want [t1]", ids)
	}

	// Empty artistId means no filter.
	_, emptyArtist := get("/api/songs?artistId=")
	if emptyArtist["total"] != float64(2) {
		t.Fatalf("empty artistId total = %v, want 2", emptyArtist["total"])
	}

	_, artists := get("/api/artists")
	if ids := mapIDs(t, artists["artists"]); !equalStrings(ids, []string{"ar1", "ar2"}) {
		t.Fatalf("artist ids = %v", ids)
	}

	_, playlists := get("/api/playlists")
	if ids := mapIDs(t, playlists["playlists"]); !equalStrings(ids, []string{"p1"}) {
		t.Fatalf("playlist ids = %v", ids)
	}

	_, track := get("/api/tracks/t1")
	trackObj, _ := track["track"].(map[string]any)
	if trackObj["id"] != "t1" {
		t.Fatalf("track = %v", track)
	}

	for _, body := range []string{
		mustJSON(stats), mustJSON(songs), mustJSON(recent), mustJSON(byDuration),
		mustJSON(filtered), mustJSON(artists), mustJSON(playlists), mustJSON(track),
	} {
		if strings.Contains(body, musicTestAPIKey) {
			t.Fatalf("response leaks API key: %s", body)
		}
	}
}

func TestMusicSongsChineseTitleSort(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/search3"):
			writeSubsonicOK(w, `"searchResult3":{
				"song":[
					{"id":"t1","title":"乙","artist":"甲","album":"A","duration":10},
					{"id":"t2","title":"甲","artist":"甲","album":"A","duration":20}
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

	res := doRequest(t, app.Handler, http.MethodGet, "/api/songs?sort=title&order=asc", "",
		map[string]string{"Cookie": cookie})
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	body := decodeJSON(t, res)
	if ids := trackIDs(t, body["songs"]); !equalStrings(ids, []string{"t2", "t1"}) {
		t.Fatalf("chinese title sort ids = %v, want [t2 t1]", ids)
	}
}

func TestMusicAlbumsMapping(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/rest/getAlbumList2") {
			writeSubsonicOK(w, `"albumList2":{"album":[{"id":"a1","name":"A1","artist":"甲","songCount":1,"duration":10}]}`)
			return
		}
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	res := doRequest(t, app.Handler, http.MethodGet, "/api/albums?sort=frequent&limit=5&offset=10", "", headers)
	if res.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body = %s", res.Code, res.Body.String())
	}
	if strings.Contains(res.Body.String(), musicTestAPIKey) {
		t.Fatalf("response leaks API key: %s", res.Body.String())
	}
	body := decodeJSON(t, res)
	if body["offset"] != float64(10) || body["limit"] != float64(5) {
		t.Fatalf("body paging = %v", body)
	}
	if ids := mapIDs(t, body["albums"]); !equalStrings(ids, []string{"a1"}) {
		t.Fatalf("album ids = %v", ids)
	}

	first := upstream.query(0)
	if got := first.Get("type"); got != "frequent" {
		t.Fatalf("type = %q, want frequent", got)
	}
	if got := first.Get("size"); got != "5" {
		t.Fatalf("size = %q, want 5", got)
	}
	if got := first.Get("offset"); got != "10" {
		t.Fatalf("offset = %q, want 10", got)
	}
	if first.Has("u") {
		t.Fatalf("request must not include u param: %v", first)
	}
	if got := first.Get("apiKey"); got != musicTestAPIKey {
		t.Fatalf("apiKey = %q", got)
	}

	alpha := doRequest(t, app.Handler, http.MethodGet, "/api/albums?sort=alphabetical", "", headers)
	if alpha.Code != http.StatusOK {
		t.Fatalf("alpha status = %d, want 200", alpha.Code)
	}
	second := upstream.query(1)
	if got := second.Get("type"); got != "alphabeticalByName" {
		t.Fatalf("type = %q, want alphabeticalByName", got)
	}
	if got := second.Get("size"); got != "50" {
		t.Fatalf("size = %q, want 50", got)
	}
	if got := second.Get("offset"); got != "0" {
		t.Fatalf("offset = %q, want 0", got)
	}
}

func TestMusicInvalidParams(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	for _, path := range []string{
		"/api/songs?sort=bad",
		"/api/songs?sort=",
		"/api/songs?order=sideways",
		"/api/songs?order=",
		"/api/songs?limit=0",
		"/api/songs?limit=501",
		"/api/songs?limit=abc",
		"/api/songs?offset=-1",
		"/api/songs?offset=abc",
		"/api/songs?offset=1000000001",
		"/api/albums?sort=bad",
		"/api/albums?limit=999",
		"/api/albums?offset=-5",
	} {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusBadRequest {
			t.Fatalf("%s status = %d, want 400; body = %s", path, res.Code, res.Body.String())
		}
		body := decodeJSON(t, res)
		if code := errorCode(t, body); code != "invalid_request" {
			t.Fatalf("%s error code = %q", path, code)
		}
		if msg := errorMessage(t, body); msg != "请求参数不合法" {
			t.Fatalf("%s error message = %q", path, msg)
		}
	}
	if upstream.requestCount() != 0 {
		t.Fatalf("upstream called %d times, want 0", upstream.requestCount())
	}
}

func TestMusicTrackNotFoundAndUpstreamErrors(t *testing.T) {
	mode := "missing"
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/rest/getSong") {
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
			return
		}
		switch mode {
		case "missing":
			writeSubsonicOK(w, "")
		case "auth":
			writeSubsonicFailed(w, 40, "Wrong username or password")
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	cookie, _, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	headers := map[string]string{"Cookie": cookie}

	missing := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/none", "", headers)
	if missing.Code != http.StatusNotFound {
		t.Fatalf("missing status = %d, want 404", missing.Code)
	}
	if code := errorCode(t, decodeJSON(t, missing)); code != "not_found" {
		t.Fatalf("missing error code = %q", code)
	}

	mode = "auth"
	authFailed := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1", "", headers)
	if authFailed.Code != http.StatusBadGateway {
		t.Fatalf("auth status = %d, want 502", authFailed.Code)
	}
	if code := errorCode(t, decodeJSON(t, authFailed)); code != "navidrome_auth_failed" {
		t.Fatalf("auth error code = %q", code)
	}

	failingClient := &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return nil, errors.New("network down")
	})}
	unreachableApp := testutil.MakeTestApp(t, nil, failingClient)
	bindMusicNavidrome(t, unreachableApp)
	unreachableCookie, _, _ := testutil.Login(t, unreachableApp.Handler, "admin", "admin-pass-1")
	unreachable := doRequest(t, unreachableApp.Handler, http.MethodGet, "/api/tracks/t1", "",
		map[string]string{"Cookie": unreachableCookie})
	if unreachable.Code != http.StatusBadGateway {
		t.Fatalf("unreachable status = %d, want 502", unreachable.Code)
	}
	if code := errorCode(t, decodeJSON(t, unreachable)); code != "navidrome_unreachable" {
		t.Fatalf("unreachable error code = %q", code)
	}
}

func TestMusicRoutesDoNotBreakAuthAndMe(t *testing.T) {
	app := testutil.MakeTestApp(t, nil, nil)
	cookie, res, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if res.Code != http.StatusOK {
		t.Fatalf("login status = %d, want 200", res.Code)
	}
	if !strings.Contains(cookie, "shiyin_session=") {
		t.Fatalf("cookie = %q", cookie)
	}
	me := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", map[string]string{"Cookie": cookie})
	if me.Code != http.StatusOK {
		t.Fatalf("me status = %d, want 200", me.Code)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func trackIDs(t *testing.T, value any) []string {
	t.Helper()
	return mapIDs(t, value)
}

func mapIDs(t *testing.T, value any) []string {
	t.Helper()
	list, ok := value.([]any)
	if !ok {
		t.Fatalf("expected array, got %T: %v", value, value)
	}
	ids := make([]string, 0, len(list))
	for _, entry := range list {
		obj, ok := entry.(map[string]any)
		if !ok {
			t.Fatalf("expected object, got %T", entry)
		}
		id, _ := obj["id"].(string)
		ids = append(ids, id)
	}
	return ids
}

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func mustJSON(v any) string {
	data, err := json.Marshal(v)
	if err != nil {
		return ""
	}
	return string(data)
}
