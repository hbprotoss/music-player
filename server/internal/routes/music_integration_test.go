package routes_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/hbprotoss/music-player/server/internal/testutil"
)

const (
	integrationAdminKey  = "nds_admin"
	integrationMemberKey = "nds_xiaoman"
)

type integrationUpstreamCall struct {
	path   string
	u      string
	hasU   bool
	apiKey string
}

func integrationCalls(u *musicUpstream) []integrationUpstreamCall {
	u.mu.Lock()
	defer u.mu.Unlock()
	calls := make([]integrationUpstreamCall, len(u.paths))
	for i := range u.paths {
		query := u.queries[i]
		calls[i] = integrationUpstreamCall{
			path:   u.paths[i],
			u:      query.Get("u"),
			hasU:   query.Has("u"),
			apiKey: query.Get("apiKey"),
		}
	}
	return calls
}

func integrationTrackJSON(id, title, artist, artistID string) string {
	return fmt.Sprintf(
		`{"id":%s,"title":%s,"artist":%s,"artistId":%s,"album":%s,"albumId":%s,"duration":120,"created":"2026-01-01"}`,
		quoteJSON(id), quoteJSON(title), quoteJSON(artist), quoteJSON(artistID),
		quoteJSON(title+" Album"), quoteJSON(id+"-album"),
	)
}

func integrationAlbumJSON(id, name, artist string) string {
	return fmt.Sprintf(
		`{"id":%s,"name":%s,"artist":%s,"songCount":1,"duration":120}`,
		quoteJSON(id), quoteJSON(name), quoteJSON(artist),
	)
}

func isolatedCatalogHandler(w http.ResponseWriter, r *http.Request) {
	member := r.URL.Query().Get("apiKey") == integrationMemberKey

	id := "admin-song"
	title := "管理员之歌"
	artist := "管理员"
	artistID := "ar-admin"
	if member {
		id = "member-song"
		title = "成员之歌"
		artist = "小满"
		artistID = "ar-member"
	}

	switch {
	case strings.HasSuffix(r.URL.Path, "/rest/search3"):
		writeSubsonicOK(w, `"searchResult3":{"song":[`+integrationTrackJSON(id, title, artist, artistID)+
			`],"album":[`+integrationAlbumJSON(id+"-album", title+" Album", artist)+
			`],"artist":[{"id":`+quoteJSON(artistID)+`,"name":`+quoteJSON(artist)+`,"albumCount":1}]}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
		playlistID := "admin-playlist"
		playlistName := "管理员歌单"
		if member {
			playlistID = "member-playlist"
			playlistName = "成员歌单"
		}
		writeSubsonicOK(w, `"playlists":{"playlist":[{"id":`+quoteJSON(playlistID)+
			`,"name":`+quoteJSON(playlistName)+`,"songCount":1,"duration":120}]}`)
	case strings.HasSuffix(r.URL.Path, "/rest/getAlbumList2"):
		writeSubsonicOK(w, `"albumList2":{"album":[`+
			integrationAlbumJSON(id+"-album", title+" Album", artist)+`]}`)
	default:
		http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
	}
}

func setupIntegrationTwoUsers(t *testing.T) (*testutil.TestApp, *musicUpstream, string, string) {
	t.Helper()
	upstream := newMusicUpstream(t, isolatedCatalogHandler)
	app := upstream.app(t)
	testutil.BindTestNavidrome(t, app.DB, app.Config, 1, "admin", integrationAdminKey)

	adminCookie, adminRes, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if adminRes.Code != http.StatusOK {
		t.Fatalf("admin login status = %d, want 200", adminRes.Code)
	}

	user := createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	memberID, ok := user["id"].(float64)
	if !ok {
		t.Fatalf("member id missing: %v", user)
	}
	testutil.BindTestNavidrome(t, app.DB, app.Config, int64(memberID), "xiaoman", integrationMemberKey)

	memberCookie, memberRes, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	if memberRes.Code != http.StatusOK {
		t.Fatalf("member login status = %d, want 200", memberRes.Code)
	}
	return app, upstream, adminCookie, memberCookie
}

func TestMusicIntegrationMultiUserCredentialAndCacheIsolation(t *testing.T) {
	app, upstream, adminCookie, memberCookie := setupIntegrationTwoUsers(t)
	adminHeaders := map[string]string{"Cookie": adminCookie}
	memberHeaders := map[string]string{"Cookie": memberCookie}

	adminStatsRes := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "", adminHeaders)
	if adminStatsRes.Code != http.StatusOK {
		t.Fatalf("admin stats status = %d, want 200; body = %s", adminStatsRes.Code, adminStatsRes.Body.String())
	}
	adminStats := decodeJSON(t, adminStatsRes)
	wantStats := map[string]any{"songs": float64(1), "albums": float64(1), "artists": float64(1), "playlists": float64(1)}
	if mustJSON(adminStats) != mustJSON(wantStats) {
		t.Fatalf("admin stats = %s, want %s", mustJSON(adminStats), mustJSON(wantStats))
	}

	adminSongsRes := doRequest(t, app.Handler, http.MethodGet, "/api/songs", "", adminHeaders)
	if adminSongsRes.Code != http.StatusOK {
		t.Fatalf("admin songs status = %d, want 200; body = %s", adminSongsRes.Code, adminSongsRes.Body.String())
	}
	adminSongs := decodeJSON(t, adminSongsRes)
	if adminSongs["total"] != float64(1) {
		t.Fatalf("admin songs total = %v, want 1", adminSongs["total"])
	}
	if ids := trackIDs(t, adminSongs["songs"]); !equalStrings(ids, []string{"admin-song"}) {
		t.Fatalf("admin song ids = %v, want [admin-song]", ids)
	}

	// Admin fetched and cached the catalog; member's first access must still
	// fetch the member's own catalog with the member's own credentials.
	calls := integrationCalls(upstream)
	if len(calls) != 2 {
		t.Fatalf("upstream calls after admin = %d, want 2: %+v", len(calls), calls)
	}
	for _, call := range calls {
		if call.hasU {
			t.Fatalf("admin upstream call must not include u: %+v", call)
		}
		if call.apiKey != integrationAdminKey {
			t.Fatalf("admin upstream apiKey = %q, want %q", call.apiKey, integrationAdminKey)
		}
	}

	memberStatsRes := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "", memberHeaders)
	if memberStatsRes.Code != http.StatusOK {
		t.Fatalf("member stats status = %d, want 200; body = %s", memberStatsRes.Code, memberStatsRes.Body.String())
	}
	memberStats := decodeJSON(t, memberStatsRes)
	if mustJSON(memberStats) != mustJSON(wantStats) {
		t.Fatalf("member stats = %s, want %s", mustJSON(memberStats), mustJSON(wantStats))
	}

	memberSongsRes := doRequest(t, app.Handler, http.MethodGet, "/api/songs", "", memberHeaders)
	if memberSongsRes.Code != http.StatusOK {
		t.Fatalf("member songs status = %d, want 200; body = %s", memberSongsRes.Code, memberSongsRes.Body.String())
	}
	memberSongs := decodeJSON(t, memberSongsRes)
	if memberSongs["total"] != float64(1) {
		t.Fatalf("member songs total = %v, want 1", memberSongs["total"])
	}
	if ids := trackIDs(t, memberSongs["songs"]); !equalStrings(ids, []string{"member-song"}) {
		t.Fatalf("member song ids = %v, want [member-song]", ids)
	}

	// Each user's stats + songs triggers one search3 and one getPlaylists;
	// subsequent requests hit each user's own cache.
	calls = integrationCalls(upstream)
	if len(calls) != 4 {
		t.Fatalf("upstream calls after both users = %d, want 4: %+v", len(calls), calls)
	}
	adminCalls, memberCalls := 0, 0
	for _, call := range calls {
		if call.hasU {
			t.Fatalf("upstream call must not include u: %+v", call)
		}
		switch call.apiKey {
		case integrationAdminKey:
			adminCalls++
		case integrationMemberKey:
			memberCalls++
		default:
			t.Fatalf("unexpected upstream apiKey %q", call.apiKey)
		}
	}
	if adminCalls != 2 || memberCalls != 2 {
		t.Fatalf("upstream calls admin=%d member=%d, want 2 each", adminCalls, memberCalls)
	}

	allAdminJSON := mustJSON(map[string]any{"adminStats": adminStats, "adminSongs": adminSongs})
	allMemberJSON := mustJSON(map[string]any{"memberStats": memberStats, "memberSongs": memberSongs})
	for _, forbidden := range []string{"member-song", "成员之歌", "nds_"} {
		if strings.Contains(allAdminJSON, forbidden) {
			t.Fatalf("admin response contains %q: %s", forbidden, allAdminJSON)
		}
	}
	for _, forbidden := range []string{"admin-song", "管理员之歌", "nds_"} {
		if strings.Contains(allMemberJSON, forbidden) {
			t.Fatalf("member response contains %q: %s", forbidden, allMemberJSON)
		}
	}

	adminAgainRes := doRequest(t, app.Handler, http.MethodGet, "/api/songs", "", adminHeaders)
	if adminAgainRes.Code != http.StatusOK {
		t.Fatalf("admin songs again status = %d, want 200", adminAgainRes.Code)
	}
	adminAgain := decodeJSON(t, adminAgainRes)
	memberAgainRes := doRequest(t, app.Handler, http.MethodGet, "/api/songs", "", memberHeaders)
	if memberAgainRes.Code != http.StatusOK {
		t.Fatalf("member songs again status = %d, want 200", memberAgainRes.Code)
	}
	memberAgain := decodeJSON(t, memberAgainRes)
	if ids := trackIDs(t, adminAgain["songs"]); !equalStrings(ids, []string{"admin-song"}) {
		t.Fatalf("admin cached song ids = %v, want [admin-song]", ids)
	}
	if ids := trackIDs(t, memberAgain["songs"]); !equalStrings(ids, []string{"member-song"}) {
		t.Fatalf("member cached song ids = %v, want [member-song]", ids)
	}
	if got := len(integrationCalls(upstream)); got != 4 {
		t.Fatalf("cached requests triggered upstream calls: total %d, want 4", got)
	}

	// Admin spoofs the member's username / credentials in the request query;
	// upstream must still only receive the admin's own bound credentials.
	spoofedRes := doRequest(t, app.Handler, http.MethodGet,
		"/api/albums?sort=newest&u=xiaoman&username=xiaoman&apiKey="+integrationMemberKey,
		"", adminHeaders)
	if spoofedRes.Code != http.StatusOK {
		t.Fatalf("spoofed albums status = %d, want 200; body = %s", spoofedRes.Code, spoofedRes.Body.String())
	}
	spoofed := decodeJSON(t, spoofedRes)
	if ids := mapIDs(t, spoofed["albums"]); !equalStrings(ids, []string{"admin-song-album"}) {
		t.Fatalf("spoofed album ids = %v, want [admin-song-album]", ids)
	}
	calls = integrationCalls(upstream)
	if len(calls) == 0 {
		t.Fatal("no upstream calls recorded for spoofed request")
	}
	lastCall := calls[len(calls)-1]
	if !strings.HasSuffix(lastCall.path, "/rest/getAlbumList2") {
		t.Fatalf("last upstream path = %q, want /rest/getAlbumList2", lastCall.path)
	}
	if lastCall.hasU || lastCall.u != "" {
		t.Fatalf("spoofed request leaked u to upstream: %+v", lastCall)
	}
	if lastCall.apiKey != integrationAdminKey {
		t.Fatalf("spoofed request upstream apiKey = %q, want %q", lastCall.apiKey, integrationAdminKey)
	}
	spoofedRaw := spoofedRes.Body.String()
	for _, forbidden := range []string{"member-song", "nds_"} {
		if strings.Contains(spoofedRaw, forbidden) {
			t.Fatalf("spoofed response contains %q: %s", forbidden, spoofedRaw)
		}
	}
}

func TestMusicIntegrationUnboundMemberReturns409WithoutUpstream(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "should not call upstream", http.StatusInternalServerError)
	})
	app := upstream.app(t)
	adminCookie, adminRes, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if adminRes.Code != http.StatusOK {
		t.Fatalf("admin login status = %d, want 200", adminRes.Code)
	}
	createMemberViaAdmin(t, app.Handler, adminCookie, "xiaoman", "member-pass-1")
	memberCookie, memberRes, _ := testutil.Login(t, app.Handler, "xiaoman", "member-pass-1")
	if memberRes.Code != http.StatusOK {
		t.Fatalf("member login status = %d, want 200", memberRes.Code)
	}
	headers := map[string]string{"Cookie": memberCookie}

	getPaths := []string{
		"/api/library/stats",
		"/api/songs",
		"/api/albums",
		"/api/artists",
		"/api/playlists",
		"/api/tracks/t1",
		"/api/albums/a1",
		"/api/artists/ar1",
		"/api/playlists/p1",
		"/api/tracks/t1/lyrics",
		"/api/search?q=%E6%AD%8C",
		"/api/discover",
		"/api/moods",
		"/api/moods/foryou",
		"/api/starred",
		"/api/cover/c1",
		"/api/tracks/t1/audio",
	}
	for _, path := range getPaths {
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusConflict {
			t.Fatalf("%s status = %d, want 409; body = %s", path, res.Code, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != "navidrome_not_bound" {
			t.Fatalf("%s error code = %q, want navidrome_not_bound", path, code)
		}
		if strings.Contains(res.Body.String(), "nds_") {
			t.Fatalf("%s response leaks API key: %s", path, res.Body.String())
		}
	}

	starRes := doRequest(t, app.Handler, http.MethodPut, "/api/star",
		`{"id":"t1","type":"song","starred":true}`, headers)
	if starRes.Code != http.StatusConflict {
		t.Fatalf("star status = %d, want 409; body = %s", starRes.Code, starRes.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, starRes)); code != "navidrome_not_bound" {
		t.Fatalf("star error code = %q", code)
	}

	scrobbleRes := doRequest(t, app.Handler, http.MethodPost, "/api/scrobble",
		`{"submissions":[{"id":"t1"}]}`, headers)
	if scrobbleRes.Code != http.StatusConflict {
		t.Fatalf("scrobble status = %d, want 409; body = %s", scrobbleRes.Code, scrobbleRes.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, scrobbleRes)); code != "navidrome_not_bound" {
		t.Fatalf("scrobble error code = %q", code)
	}

	// The unbound admin also gets 409 and must not fall back to any shared key.
	adminStats := doRequest(t, app.Handler, http.MethodGet, "/api/library/stats", "",
		map[string]string{"Cookie": adminCookie})
	if adminStats.Code != http.StatusConflict {
		t.Fatalf("unbound admin status = %d, want 409; body = %s", adminStats.Code, adminStats.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, adminStats)); code != "navidrome_not_bound" {
		t.Fatalf("unbound admin error code = %q", code)
	}

	if got := upstream.requestCount(); got != 0 {
		t.Fatalf("upstream called %d times, want 0", got)
	}
}

func TestMusicIntegrationSubsonicErrorMapping(t *testing.T) {
	// 70, 43 and 50 use atomic so the upstream handler and the test goroutine
	// do not race under -race.
	var mode atomic.Int32
	const (
		modeCode70 int32 = 70
		modeCode43 int32 = 43
		modeCode50 int32 = 50
	)
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/rest/getSong") {
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
			return
		}
		code := int(mode.Load())
		writeSubsonicFailed(w, code, fmt.Sprintf("upstream detail %d nds_admin", code))
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	adminCookie, adminRes, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if adminRes.Code != http.StatusOK {
		t.Fatalf("admin login status = %d, want 200", adminRes.Code)
	}
	headers := map[string]string{"Cookie": adminCookie}

	cases := []struct {
		mode       int32
		wantStatus int
		wantCode   string
	}{
		{modeCode70, http.StatusNotFound, "not_found"},
		{modeCode43, http.StatusBadGateway, "navidrome_auth_failed"},
		{modeCode50, http.StatusForbidden, "navidrome_forbidden"},
	}
	for _, tc := range cases {
		mode.Store(tc.mode)
		res := doRequest(t, app.Handler, http.MethodGet, "/api/tracks/t1", "", headers)
		if res.Code != tc.wantStatus {
			t.Fatalf("code %d status = %d, want %d; body = %s", tc.mode, res.Code, tc.wantStatus, res.Body.String())
		}
		if code := errorCode(t, decodeJSON(t, res)); code != tc.wantCode {
			t.Fatalf("code %d error code = %q, want %q", tc.mode, code, tc.wantCode)
		}
		raw := res.Body.String()
		for _, forbidden := range []string{"nds_", "upstream detail"} {
			if strings.Contains(raw, forbidden) {
				t.Fatalf("code %d response leaks %q: %s", tc.mode, forbidden, raw)
			}
		}
	}
	if got := upstream.requestCount(); got != 3 {
		t.Fatalf("upstream calls = %d, want 3", got)
	}

	// Network failure maps to 502 navidrome_unreachable.
	failingClient := &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return nil, fmt.Errorf("network down nds_admin")
	})}
	unreachableApp := testutil.MakeTestApp(t, nil, failingClient)
	bindMusicNavidrome(t, unreachableApp)
	unreachableCookie, unreachableLogin, _ := testutil.Login(t, unreachableApp.Handler, "admin", "admin-pass-1")
	if unreachableLogin.Code != http.StatusOK {
		t.Fatalf("unreachable app login status = %d, want 200", unreachableLogin.Code)
	}
	netRes := doRequest(t, unreachableApp.Handler, http.MethodGet, "/api/tracks/t1", "",
		map[string]string{"Cookie": unreachableCookie})
	if netRes.Code != http.StatusBadGateway {
		t.Fatalf("network status = %d, want 502; body = %s", netRes.Code, netRes.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, netRes)); code != "navidrome_unreachable" {
		t.Fatalf("network error code = %q, want navidrome_unreachable", code)
	}
	netRaw := netRes.Body.String()
	for _, forbidden := range []string{"nds_", "network down"} {
		if strings.Contains(netRaw, forbidden) {
			t.Fatalf("network response leaks %q: %s", forbidden, netRaw)
		}
	}
}

func TestMusicIntegrationAuthSessionMeAndUnknownPathAfterRoutesMounted(t *testing.T) {
	app, _, adminCookie, memberCookie := setupIntegrationTwoUsers(t)

	sessionRes := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "",
		map[string]string{"Cookie": adminCookie})
	if sessionRes.Code != http.StatusOK {
		t.Fatalf("admin session status = %d, want 200; body = %s", sessionRes.Code, sessionRes.Body.String())
	}
	sessionUser, _ := decodeJSON(t, sessionRes)["user"].(map[string]any)
	if sessionUser["username"] != "admin" || sessionUser["role"] != "admin" ||
		sessionUser["hasNavidromeBinding"] != true {
		t.Fatalf("admin session user = %v", sessionUser)
	}
	if strings.Contains(sessionRes.Body.String(), "nds_") {
		t.Fatalf("session response leaks API key: %s", sessionRes.Body.String())
	}

	meRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": adminCookie})
	if meRes.Code != http.StatusOK {
		t.Fatalf("admin me status = %d, want 200; body = %s", meRes.Code, meRes.Body.String())
	}
	meUser, _ := decodeJSON(t, meRes)["user"].(map[string]any)
	if meUser["username"] != "admin" || meUser["navidromeUsername"] != "admin" ||
		meUser["hasNavidromeBinding"] != true {
		t.Fatalf("admin me user = %v", meUser)
	}
	if strings.Contains(meRes.Body.String(), "nds_") {
		t.Fatalf("me response leaks API key: %s", meRes.Body.String())
	}

	memberSessionRes := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "",
		map[string]string{"Cookie": memberCookie})
	if memberSessionRes.Code != http.StatusOK {
		t.Fatalf("member session status = %d, want 200; body = %s", memberSessionRes.Code, memberSessionRes.Body.String())
	}
	memberSessionUser, _ := decodeJSON(t, memberSessionRes)["user"].(map[string]any)
	if memberSessionUser["username"] != "xiaoman" || memberSessionUser["role"] != "member" ||
		memberSessionUser["hasNavidromeBinding"] != true {
		t.Fatalf("member session user = %v", memberSessionUser)
	}
	if strings.Contains(memberSessionRes.Body.String(), "nds_") {
		t.Fatalf("member session response leaks API key: %s", memberSessionRes.Body.String())
	}

	memberMeRes := doRequest(t, app.Handler, http.MethodGet, "/api/me", "",
		map[string]string{"Cookie": memberCookie})
	if memberMeRes.Code != http.StatusOK {
		t.Fatalf("member me status = %d, want 200; body = %s", memberMeRes.Code, memberMeRes.Body.String())
	}
	memberMeUser, _ := decodeJSON(t, memberMeRes)["user"].(map[string]any)
	if memberMeUser["username"] != "xiaoman" || memberMeUser["navidromeUsername"] != "xiaoman" ||
		memberMeUser["hasNavidromeBinding"] != true {
		t.Fatalf("member me user = %v", memberMeUser)
	}
	if strings.Contains(memberMeRes.Body.String(), "nds_") {
		t.Fatalf("member me response leaks API key: %s", memberMeRes.Body.String())
	}

	anonymousSession := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "", nil)
	if anonymousSession.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous session status = %d, want 401", anonymousSession.Code)
	}
	if code := errorCode(t, decodeJSON(t, anonymousSession)); code != "unauthenticated" {
		t.Fatalf("anonymous session error code = %q", code)
	}

	anonymousMe := doRequest(t, app.Handler, http.MethodGet, "/api/me", "", nil)
	if anonymousMe.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous me status = %d, want 401", anonymousMe.Code)
	}

	unknown := doRequest(t, app.Handler, http.MethodGet, "/api/nope", "", nil)
	if unknown.Code != http.StatusNotFound {
		t.Fatalf("unknown path status = %d, want 404; body = %s", unknown.Code, unknown.Body.String())
	}
	if code := errorCode(t, decodeJSON(t, unknown)); code != "not_found" {
		t.Fatalf("unknown path error code = %q", code)
	}

	logout := doRequest(t, app.Handler, http.MethodPost, "/api/auth/logout", "",
		map[string]string{"Cookie": adminCookie})
	if logout.Code != http.StatusNoContent {
		t.Fatalf("logout status = %d, want 204; body = %s", logout.Code, logout.Body.String())
	}
	afterLogout := doRequest(t, app.Handler, http.MethodGet, "/api/auth/session", "",
		map[string]string{"Cookie": adminCookie})
	if afterLogout.Code != http.StatusUnauthorized {
		t.Fatalf("session after logout status = %d, want 401", afterLogout.Code)
	}
}

func rawJSONField(t *testing.T, rec *httptest.ResponseRecorder, key string) string {
	t.Helper()
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &fields); err != nil {
		t.Fatalf("decode raw JSON %q: %v", rec.Body.String(), err)
	}
	raw, ok := fields[key]
	if !ok {
		t.Fatalf("missing JSON field %q in %s", key, rec.Body.String())
	}
	return strings.TrimSpace(string(raw))
}

func TestMusicIntegrationEmptyCollectionsSerializeAsArrays(t *testing.T) {
	upstream := newMusicUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/rest/search3"):
			writeSubsonicOK(w, `"searchResult3":{"song":[],"album":[],"artist":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getPlaylists"):
			writeSubsonicOK(w, `"playlists":{"playlist":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getAlbumList2"):
			writeSubsonicOK(w, `"albumList2":{"album":[]}`)
		case strings.HasSuffix(r.URL.Path, "/rest/getStarred2"):
			writeSubsonicOK(w, "")
		default:
			http.Error(w, "unexpected "+r.URL.Path, http.StatusInternalServerError)
		}
	})
	app := upstream.app(t)
	bindMusicNavidrome(t, app)
	adminCookie, adminRes, _ := testutil.Login(t, app.Handler, "admin", "admin-pass-1")
	if adminRes.Code != http.StatusOK {
		t.Fatalf("admin login status = %d, want 200", adminRes.Code)
	}
	headers := map[string]string{"Cookie": adminCookie}

	getRaw := func(path string) *httptest.ResponseRecorder {
		t.Helper()
		res := doRequest(t, app.Handler, http.MethodGet, path, "", headers)
		if res.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200; body = %s", path, res.Code, res.Body.String())
		}
		return res
	}

	artists := getRaw("/api/artists")
	if raw := rawJSONField(t, artists, "artists"); raw != "[]" {
		t.Fatalf("/api/artists artists = %s, want []", raw)
	}

	playlists := getRaw("/api/playlists")
	if raw := rawJSONField(t, playlists, "playlists"); raw != "[]" {
		t.Fatalf("/api/playlists playlists = %s, want []", raw)
	}

	albums := getRaw("/api/albums")
	if raw := rawJSONField(t, albums, "albums"); raw != "[]" {
		t.Fatalf("/api/albums albums = %s, want []", raw)
	}

	songs := getRaw("/api/songs?offset=10")
	if raw := rawJSONField(t, songs, "songs"); raw != "[]" {
		t.Fatalf("/api/songs out-of-range songs = %s, want []", raw)
	}
	songsBody := decodeJSON(t, songs)
	if songsBody["total"] != float64(0) || songsBody["offset"] != float64(10) || songsBody["limit"] != float64(50) {
		t.Fatalf("/api/songs out-of-range paging = %v", songsBody)
	}

	starred := getRaw("/api/starred")
	wantStarred := `{"tracks":[],"albums":[],"artists":[],"playlists":[]}`
	if got := strings.TrimSpace(starred.Body.String()); got != wantStarred {
		t.Fatalf("/api/starred body = %s, want %s", got, wantStarred)
	}

	for _, res := range []*httptest.ResponseRecorder{artists, playlists, albums, songs, starred} {
		if strings.Contains(res.Body.String(), "null") {
			t.Fatalf("empty collection response contains null: %s", res.Body.String())
		}
	}
}
