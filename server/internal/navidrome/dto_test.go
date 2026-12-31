package navidrome

import (
	"encoding/json"
	"math"
	"reflect"
	"testing"
)

func ptr(v float64) *float64 { return &v }

func decodeJSON(t *testing.T, s string) any {
	t.Helper()
	var out any
	if err := json.Unmarshal([]byte(s), &out); err != nil {
		t.Fatalf("decode json %s: %v", s, err)
	}
	return out
}

func toJSONValue(t *testing.T, v any) any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	return out
}

func assertJSONEqual(t *testing.T, got any, wantJSON string) {
	t.Helper()
	gotV := toJSONValue(t, got)
	wantV := decodeJSON(t, wantJSON)
	if !reflect.DeepEqual(gotV, wantV) {
		gb, _ := json.Marshal(gotV)
		wb, _ := json.Marshal(wantV)
		t.Fatalf("json mismatch\n got: %s\nwant: %s", gb, wb)
	}
}

func TestDTOMapTrackFallbackAndStarred(t *testing.T) {
	track := MapTrack(map[string]any{
		"id":       "t1",
		"title":    "歌",
		"artist":   "人",
		"album":    "专",
		"duration": float64(123),
		"suffix":   "flac",
		"bitRate":  float64(900),
		"size":     float64(12345),
		"starred":  "2026-01-01",
	})
	if track == nil {
		t.Fatal("MapTrack returned nil")
	}
	assertJSONEqual(t, track, `{
		"id": "t1", "title": "歌", "artist": "人", "album": "专",
		"duration": 123, "suffix": "flac", "bitRate": 900, "size": 12345, "starred": true
	}`)

	if got := MapTrack(map[string]any{"id": "", "title": "x"}); got != nil {
		t.Fatalf("empty id should map to nil, got %+v", got)
	}
	fallback := MapTrack(map[string]any{"id": "t2"})
	if fallback == nil {
		t.Fatal("MapTrack returned nil for id-only input")
	}
	assertJSONEqual(t, fallback, `{"id":"t2","title":"","artist":"","album":"","duration":0,"starred":false}`)
}

func TestDTOMapAlbumArtistPlaylist(t *testing.T) {
	album := MapAlbum(map[string]any{
		"id":        "a1",
		"name":      "专辑",
		"artist":    "歌手",
		"songCount": float64(3),
		"duration":  float64(300),
		"year":      float64(2025),
	})
	if album == nil {
		t.Fatal("MapAlbum returned nil")
	}
	assertJSONEqual(t, album, `{
		"id":"a1","title":"专辑","artist":"歌手","songCount":3,"duration":300,
		"playCount":0,"starred":false,"year":2025
	}`)

	artist := MapArtist(map[string]any{
		"id":         "ar1",
		"name":       "歌手",
		"albumCount": float64(2),
	})
	if artist == nil {
		t.Fatal("MapArtist returned nil")
	}
	assertJSONEqual(t, artist, `{"id":"ar1","name":"歌手","albumCount":2,"starred":false}`)

	playlist := MapPlaylist(map[string]any{
		"id":        "p1",
		"name":      "列表",
		"public":    true,
		"songCount": float64(2),
		"duration":  float64(100),
	})
	if playlist == nil {
		t.Fatal("MapPlaylist returned nil")
	}
	assertJSONEqual(t, playlist, `{
		"id":"p1","title":"列表","public":true,"songCount":2,"duration":100
	}`)
}

func TestDTOMapOptionalFieldsAndJSONShape(t *testing.T) {
	track := MapTrack(decodeJSON(t, `{
		"id":"t1","title":"歌","artist":"人","artistId":"ar1","album":"专","albumId":"al1",
		"coverArt":"cover-1","duration":10,"track":2,"discNumber":1,"year":2020,
		"genre":"Rock","suffix":"mp3","bitRate":320,"size":100,"contentType":"audio/mpeg",
		"playCount":5,"starred":null,"created":1700000000
	}`))
	if track == nil {
		t.Fatal("MapTrack returned nil")
	}
	assertJSONEqual(t, track, `{
		"id":"t1","title":"歌","artist":"人","artistId":"ar1","album":"专","albumId":"al1",
		"coverArt":"cover-1","duration":10,"track":2,"discNumber":1,"year":2020,
		"genre":"Rock","suffix":"mp3","bitRate":320,"size":100,"contentType":"audio/mpeg",
		"playCount":5,"starred":false,"created":"1700000000"
	}`)

	album := MapAlbum(decodeJSON(t, `{
		"id":"a1","name":"专辑","artist":"歌手","artistId":"ar1","year":2021,
		"coverArt":"cover-a","songCount":3,"duration":300,"playCount":4,
		"starred":"2026-01-01","created":"2025-01-01T00:00:00Z","genre":"Pop"
	}`))
	if album == nil {
		t.Fatal("MapAlbum returned nil")
	}
	assertJSONEqual(t, album, `{
		"id":"a1","title":"专辑","artist":"歌手","artistId":"ar1","year":2021,
		"coverArt":"cover-a","songCount":3,"duration":300,"playCount":4,
		"starred":true,"created":"2025-01-01T00:00:00Z","genre":"Pop"
	}`)

	artist := MapArtist(decodeJSON(t, `{
		"id":"ar1","name":"歌手","albumCount":2,"coverArt":"cover-ar",
		"artistImageUrl":"https://img/ar.jpg","starred":"yes"
	}`))
	if artist == nil {
		t.Fatal("MapArtist returned nil")
	}
	assertJSONEqual(t, artist, `{
		"id":"ar1","name":"歌手","albumCount":2,"coverArt":"cover-ar",
		"imageUrl":"https://img/ar.jpg","starred":true
	}`)

	playlist := MapPlaylist(decodeJSON(t, `{
		"id":"p1","name":"列表","comment":"备注","owner":"me","public":true,
		"songCount":2,"duration":100,"changed":1700000000,"coverArt":"cover-p"
	}`))
	if playlist == nil {
		t.Fatal("MapPlaylist returned nil")
	}
	assertJSONEqual(t, playlist, `{
		"id":"p1","title":"列表","comment":"备注","owner":"me","public":true,
		"songCount":2,"duration":100,"changed":"1700000000","coverArt":"cover-p"
	}`)

	// Optional fields must be omitted when absent, while explicit zero values must be kept.
	noCover := MapTrack(map[string]any{"id": "t2", "track": float64(0)})
	assertJSONEqual(t, noCover, `{
		"id":"t2","title":"","artist":"","album":"","duration":0,"track":0,"starred":false
	}`)
	assertJSONEqual(t, MapAlbum(map[string]any{"id": "a2"}), `{
		"id":"a2","title":"","artist":"","songCount":0,"duration":0,"playCount":0,"starred":false
	}`)
	assertJSONEqual(t, MapArtist(map[string]any{"id": "ar2"}), `{
		"id":"ar2","name":"","albumCount":0,"starred":false
	}`)
	assertJSONEqual(t, MapPlaylist(map[string]any{"id": "p2"}), `{
		"id":"p2","title":"","public":false,"songCount":0,"duration":0
	}`)
}

func TestDTOAlbumNamePrecedenceAndArtistImageFallback(t *testing.T) {
	album := MapAlbum(map[string]any{"id": "a1", "name": "名称", "title": "标题"})
	if album == nil || album.Title != "名称" {
		t.Fatalf("album title = %+v, want 名称", album)
	}
	album = MapAlbum(map[string]any{"id": "a1", "name": "", "title": "标题"})
	if album == nil || album.Title != "标题" {
		t.Fatalf("album title = %+v, want 标题", album)
	}
	artist := MapArtist(map[string]any{
		"id": "ar1", "imageUrl": "https://img/direct.jpg", "artistImageUrl": "https://img/fallback.jpg",
	})
	if artist == nil || artist.ImageURL != "https://img/direct.jpg" {
		t.Fatalf("artist imageUrl = %+v, want direct", artist)
	}
	playlist := MapPlaylist(map[string]any{"id": "p1", "name": "名称", "title": "标题"})
	if playlist == nil || playlist.Title != "名称" {
		t.Fatalf("playlist title = %+v, want 名称", playlist)
	}
}

func TestDTOStarredTruthiness(t *testing.T) {
	cases := []struct {
		name    string
		starred any
		want    bool
	}{
		{"true", true, true},
		{"one", float64(1), true},
		{"yes", "yes", true},
		{"zero string", "0", true},
		{"false", false, false},
		{"zero", float64(0), false},
		{"empty string", "", false},
		{"nil", nil, false},
		{"nan", math.NaN(), false},
		{"inf", math.Inf(1), true},
		{"object", map[string]any{}, true},
		{"array", []any{}, true},
	}
	for _, tc := range cases {
		raw := map[string]any{"id": "t1"}
		if tc.name != "missing" {
			raw["starred"] = tc.starred
		}
		got := MapTrack(raw)
		if got == nil {
			t.Fatalf("%s: MapTrack returned nil", tc.name)
		}
		if got.Starred != tc.want {
			t.Errorf("%s: starred = %v, want %v", tc.name, got.Starred, tc.want)
		}
	}
}

func TestDTOInvalidMalformedInputs(t *testing.T) {
	if got := MapTrack(nil); got != nil {
		t.Errorf("MapTrack(nil) = %+v, want nil", got)
	}
	if got := MapTrack("x"); got != nil {
		t.Errorf("MapTrack(string) = %+v, want nil", got)
	}
	if got := MapTrack([]any{}); got != nil {
		t.Errorf("MapTrack(array) = %+v, want nil", got)
	}
	if got := MapTrack(map[string]any{"id": float64(123)}); got != nil {
		t.Errorf("MapTrack(non-string id) = %+v, want nil", got)
	}
	if got := MapAlbum(map[string]any{}); got != nil {
		t.Errorf("MapAlbum(empty) = %+v, want nil", got)
	}
	if got := MapArtist(map[string]any{"id": ""}); got != nil {
		t.Errorf("MapArtist(empty id) = %+v, want nil", got)
	}
	if got := MapPlaylist(float64(42)); got != nil {
		t.Errorf("MapPlaylist(number) = %+v, want nil", got)
	}
	if got := MapAlbum(nil); got != nil {
		t.Errorf("MapAlbum(nil) = %+v, want nil", got)
	}
	if got := MapArtist([]any{}); got != nil {
		t.Errorf("MapArtist(array) = %+v, want nil", got)
	}
	if got := MapPlaylist("p"); got != nil {
		t.Errorf("MapPlaylist(string) = %+v, want nil", got)
	}

	emptyTracks := MapTracks("bad")
	if emptyTracks == nil || len(emptyTracks) != 0 {
		t.Fatalf("MapTracks(non-array) = %#v, want non-nil empty", emptyTracks)
	}
	assertJSONEqual(t, emptyTracks, `[]`)

	tracks := MapTracks([]any{
		map[string]any{"id": "t1"}, nil, map[string]any{}, "x", map[string]any{"id": "t2"},
	})
	gotIDs := make([]string, 0, len(tracks))
	for _, tr := range tracks {
		gotIDs = append(gotIDs, tr.ID)
	}
	if !reflect.DeepEqual(gotIDs, []string{"t1", "t2"}) {
		t.Errorf("MapTracks ids = %v, want [t1 t2]", gotIDs)
	}

	albums := MapAlbums([]any{map[string]any{"id": "a1"}, nil})
	if len(albums) != 1 || albums[0].ID != "a1" {
		t.Errorf("MapAlbums = %+v", albums)
	}
	artists := MapArtists([]any{map[string]any{"id": "ar1"}, nil})
	if len(artists) != 1 || artists[0].ID != "ar1" {
		t.Errorf("MapArtists = %+v", artists)
	}
	playlists := MapPlaylists([]any{map[string]any{"id": "p1"}, nil})
	if len(playlists) != 1 || playlists[0].ID != "p1" {
		t.Errorf("MapPlaylists = %+v", playlists)
	}
	if MapAlbums(nil) == nil || MapArtists(nil) == nil || MapPlaylists(nil) == nil || MapTracks(nil) == nil {
		t.Error("map slice helpers must return non-nil slices")
	}
}

func TestDTONumericFallbacks(t *testing.T) {
	track := MapTrack(map[string]any{
		"id": "t1", "duration": "NaN", "bitRate": math.Inf(1), "track": nil, "year": "2020",
	})
	if track == nil {
		t.Fatal("MapTrack returned nil")
	}
	if track.Duration != 0 {
		t.Errorf("duration = %v, want 0", track.Duration)
	}
	if track.BitRate != nil {
		t.Errorf("bitRate = %v, want nil", *track.BitRate)
	}
	if track.Track != nil {
		t.Errorf("track = %v, want nil", *track.Track)
	}
	if track.Year == nil || *track.Year != 2020 {
		t.Errorf("year = %v, want 2020", track.Year)
	}

	album := MapAlbum(map[string]any{"id": "a1", "songCount": "x", "duration": float64(-1)})
	if album == nil || album.SongCount != 0 || album.Duration != 0 {
		t.Fatalf("album = %+v, want songCount 0 duration 0", album)
	}
	artist := MapArtist(map[string]any{"id": "ar1", "albumCount": nil})
	if artist == nil || artist.AlbumCount != 0 {
		t.Fatalf("artist = %+v, want albumCount 0", artist)
	}
	playlist := MapPlaylist(map[string]any{
		"id": "p1", "songCount": math.NaN(), "duration": "50",
	})
	if playlist == nil || playlist.SongCount != 0 || playlist.Duration != 50 || playlist.Public {
		t.Fatalf("playlist = %+v, want songCount 0 duration 50 public false", playlist)
	}
	// Trimmed numeric strings and explicit zero values are accepted.
	parsed := MapTrack(map[string]any{"id": "t2", "duration": " 12.5 ", "playCount": "0"})
	if parsed == nil || parsed.Duration != 12.5 {
		t.Fatalf("parsed = %+v, want duration 12.5", parsed)
	}
	if parsed.PlayCount == nil || *parsed.PlayCount != 0 {
		t.Fatalf("playCount = %v, want 0", parsed.PlayCount)
	}
}

func TestDTOSortAlbumTracksDefaultsStableNoMutation(t *testing.T) {
	tracks := []TrackDTO{
		{ID: "x2", Track: ptr(2)},
		{ID: "x1", Track: ptr(1)},
		{ID: "tie-a", DiscNumber: ptr(1), Track: ptr(1)},
		{ID: "tie-b", DiscNumber: ptr(1), Track: ptr(1)},
		{ID: "zero"},
	}
	snapshot := make([]string, len(tracks))
	for i, tr := range tracks {
		snapshot[i] = tr.ID
	}
	sorted := SortAlbumTracks(tracks)
	got := make([]string, len(sorted))
	for i, tr := range sorted {
		got[i] = tr.ID
	}
	want := []string{"zero", "x1", "x2", "tie-a", "tie-b"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("sorted = %v, want %v", got, want)
	}
	for i, tr := range tracks {
		if tr.ID != snapshot[i] {
			t.Errorf("input mutated at %d: %q, want %q", i, tr.ID, snapshot[i])
		}
	}
	if sorted[0].ID == "zero" {
		sorted[0].ID = "changed"
		if tracks[4].ID != "zero" {
			t.Error("SortAlbumTracks shares backing array with input")
		}
	}
	if empty := SortAlbumTracks(nil); empty == nil || len(empty) != 0 {
		t.Errorf("SortAlbumTracks(nil) = %#v, want non-nil empty", empty)
	}
}

func TestDTOMapAlbumDetail(t *testing.T) {
	detail := MapAlbumDetail(decodeJSON(t, `{
		"id":"a1","name":"专辑","artist":"歌手",
		"song":[
			{"id":"s2","title":"二","artist":"歌手","album":"专辑","duration":2,"discNumber":1,"track":2},
			{"id":"","title":"无效"},
			{"id":"s1","title":"一","artist":"歌手","album":"专辑","duration":1,"discNumber":1,"track":1}
		]
	}`))
	if detail == nil {
		t.Fatal("MapAlbumDetail returned nil")
	}
	if detail.Album.ID != "a1" || detail.Album.Title != "专辑" ||
		detail.Album.SongCount != 0 || detail.Album.Duration != 0 ||
		detail.Album.PlayCount != 0 || detail.Album.Starred {
		t.Fatalf("album = %+v", detail.Album)
	}
	if len(detail.Songs) != 2 || detail.Songs[0].ID != "s1" || detail.Songs[1].ID != "s2" {
		t.Fatalf("songs = %+v", detail.Songs)
	}

	if got := MapAlbumDetail(map[string]any{}); got != nil {
		t.Errorf("MapAlbumDetail(empty) = %+v, want nil", got)
	}
	if got := MapAlbumDetail(nil); got != nil {
		t.Errorf("MapAlbumDetail(nil) = %+v, want nil", got)
	}
	noSongs := MapAlbumDetail(map[string]any{"id": "a1"})
	if noSongs == nil || noSongs.Songs == nil || len(noSongs.Songs) != 0 {
		t.Fatalf("noSongs = %+v, want non-nil empty songs", noSongs)
	}
	assertJSONEqual(t, noSongs, `{
		"album":{"id":"a1","title":"","artist":"","songCount":0,"duration":0,"playCount":0,"starred":false},
		"songs":[]
	}`)

	fallback := MapAlbumDetail(decodeJSON(t, `{
		"id":"a1","songs":[{"id":"s1","track":1}]
	}`))
	if fallback == nil || len(fallback.Songs) != 1 || fallback.Songs[0].ID != "s1" {
		t.Fatalf("songs fallback = %+v", fallback)
	}
	nullSong := MapAlbumDetail(decodeJSON(t, `{
		"id":"a1","song":null,"songs":[{"id":"s2"}]
	}`))
	if nullSong == nil || len(nullSong.Songs) != 1 || nullSong.Songs[0].ID != "s2" {
		t.Fatalf("null song fallback = %+v", nullSong)
	}
}

func TestDTOMapArtistDetail(t *testing.T) {
	detail := MapArtistDetail(decodeJSON(t, `{
		"id":"ar1","name":"歌手","albumCount":2,
		"album":[
			{"id":"a1","name":"一","artist":"歌手"},
			null,
			{"id":"a2","name":"二","artist":"歌手"}
		]
	}`))
	if detail == nil {
		t.Fatal("MapArtistDetail returned nil")
	}
	if detail.Artist.ID != "ar1" || detail.Artist.Name != "歌手" ||
		detail.Artist.AlbumCount != 2 || detail.Artist.Starred {
		t.Fatalf("artist = %+v", detail.Artist)
	}
	if len(detail.Albums) != 2 || detail.Albums[0].ID != "a1" || detail.Albums[1].ID != "a2" {
		t.Fatalf("albums = %+v", detail.Albums)
	}
	if got := MapArtistDetail(nil); got != nil {
		t.Errorf("MapArtistDetail(nil) = %+v, want nil", got)
	}
}

func TestDTOMapPlaylistDetail(t *testing.T) {
	detail := MapPlaylistDetail(decodeJSON(t, `{
		"id":"p1","name":"列表","songCount":2,
		"entry":[
			{"id":"t1","title":"一","duration":10},
			{"id":""},
			{"id":"t2","title":"二","duration":20}
		]
	}`))
	if detail == nil {
		t.Fatal("MapPlaylistDetail returned nil")
	}
	if detail.Playlist.ID != "p1" || detail.Playlist.Title != "列表" ||
		detail.Playlist.Public || detail.Playlist.SongCount != 2 || detail.Playlist.Duration != 0 {
		t.Fatalf("playlist = %+v", detail.Playlist)
	}
	if len(detail.Tracks) != 2 || detail.Tracks[0].ID != "t1" || detail.Tracks[1].ID != "t2" {
		t.Fatalf("tracks = %+v", detail.Tracks)
	}
	if got := MapPlaylistDetail(nil); got != nil {
		t.Errorf("MapPlaylistDetail(nil) = %+v, want nil", got)
	}
}

func TestDTOParseLyricsBySongID(t *testing.T) {
	parsed := ParseLyricsBySongID(decodeJSON(t, `{
		"lyricsList":{"structuredLyrics":[{
			"synced":true,
			"line":[
				{"start":500,"end":1750,"value":"第一句","translation":"one"},
				{"start":2000,"value":"第二句"},
				{"value":"无时间轴"},
				{"value":"","text":"回退文本"},
				{"start":3000,"value":"双语的原文\n译文"},
				{"start":4000,"value":"已有明确译文\n保留换行","translation":"explicit"}
			]
		}]}
	}`))
	if parsed == nil {
		t.Fatal("ParseLyricsBySongID returned nil")
	}
	assertJSONEqual(t, parsed, `{
		"synced":true,
		"lines":[
			{"start":0.5,"end":1.75,"text":"第一句","translation":"one"},
			{"start":2,"text":"第二句"},
			{"text":"无时间轴"},
			{"text":"回退文本"},
			{"start":3,"text":"双语的原文","translation":"译文"},
			{"start":4,"text":"已有明确译文\n保留换行","translation":"explicit"}
		]
	}`)

	if got := ParseLyricsBySongID(nil); got != nil {
		t.Errorf("ParseLyricsBySongID(nil) = %+v, want nil", got)
	}
	if got := ParseLyricsBySongID(map[string]any{}); got != nil {
		t.Errorf("no structuredLyrics = %+v, want nil", got)
	}
	if got := ParseLyricsBySongID(map[string]any{
		"lyricsList": map[string]any{"structuredLyrics": "bad"},
	}); got != nil {
		t.Errorf("non-array structuredLyrics = %+v, want nil", got)
	}
	emptyLines := ParseLyricsBySongID(decodeJSON(t, `{
		"lyricsList":{"structuredLyrics":[{"synced":true,"line":[{"value":"  "},{"value":""},null]}]}
	}`))
	if emptyLines != nil {
		t.Errorf("all-empty lines = %+v, want nil", emptyLines)
	}

	// structuredLyrics can live directly on the root, and invalid lyricsList falls back to root.
	direct := ParseLyricsBySongID(decodeJSON(t, `{
		"lyricsList":"bad",
		"structuredLyrics":[
			{"line":[{"value":"  "}]},
			{"synced":"yes","line":[{"value":"一\n二"}]}
		]
	}`))
	if direct == nil {
		t.Fatal("root structuredLyrics returned nil")
	}
	assertJSONEqual(t, direct, `{"synced":true,"lines":[{"text":"一","translation":"二"}]}`)

	// Start/end only accept finite numbers (numeric strings are ignored), synced uses JS truthiness.
	weird := ParseLyricsBySongID(map[string]any{
		"structuredLyrics": []any{
			map[string]any{
				"synced": float64(0),
				"line": []any{
					map[string]any{
						"start": "500", "end": math.Inf(1), "value": "line",
						"translation": float64(1),
					},
				},
			},
		},
	})
	if weird == nil {
		t.Fatal("weird lyrics returned nil")
	}
	assertJSONEqual(t, weird, `{"synced":false,"lines":[{"text":"line"}]}`)
}

func TestDTOSplitPlainLyrics(t *testing.T) {
	plain := SplitPlainLyrics("第一句\n\n 第二句 \r\n第三句")
	assertJSONEqual(t, plain, `{
		"synced":false,
		"lines":[{"text":"第一句"},{"text":"第二句"},{"text":"第三句"}]
	}`)

	wrapped := SplitPlainLyrics(map[string]any{"value": " a \n b "})
	assertJSONEqual(t, wrapped, `{
		"synced":false,
		"lines":[{"text":"a"},{"text":"b"}]
	}`)

	empty := SplitPlainLyrics(map[string]any{"value": float64(123)})
	if empty.Lines == nil || len(empty.Lines) != 0 {
		t.Fatalf("empty lines = %#v, want non-nil empty", empty.Lines)
	}
	assertJSONEqual(t, empty, `{"synced":false,"lines":[]}`)

	if got := SplitPlainLyrics(nil); got.Synced || got.Lines == nil || len(got.Lines) != 0 {
		t.Errorf("SplitPlainLyrics(nil) = %+v", got)
	}
	if got := SplitPlainLyrics(map[string]any{"other": "x"}); got.Lines == nil || len(got.Lines) != 0 {
		t.Errorf("SplitPlainLyrics(other) = %+v", got)
	}
}

func TestDTOHelpers(t *testing.T) {
	if strValue("x") != "x" || strValue(float64(1)) != "" || strValue(nil) != "" {
		t.Error("strValue mismatch")
	}
	if v := numValue(float64(2.5)); v == nil || *v != 2.5 {
		t.Errorf("numValue(2.5) = %v", v)
	}
	if numValue(math.NaN()) != nil || numValue(math.Inf(-1)) != nil {
		t.Error("numValue should reject non-finite numbers")
	}
	if v := numValue(" 12.5 "); v == nil || *v != 12.5 {
		t.Errorf("numValue(string) = %v", v)
	}
	if v := numValue("0"); v == nil || *v != 0 {
		t.Errorf("numValue(\"0\") = %v", v)
	}
	for _, bad := range []any{"NaN", "Inf", "", "  ", "x", true, nil} {
		if got := numValue(bad); got != nil {
			t.Errorf("numValue(%#v) = %v, want nil", bad, *got)
		}
	}
	if nonNeg(nil) != 0 || nonNeg(ptr(-1)) != 0 || nonNeg(ptr(0)) != 0 || nonNeg(ptr(2.5)) != 2.5 {
		t.Error("nonNeg mismatch")
	}
	if timestampValue("abc") != "abc" || timestampValue("") != "" {
		t.Error("timestampValue string mismatch")
	}
	if timestampValue(float64(1700000000)) != "1700000000" {
		t.Errorf("timestampValue(number) = %q", timestampValue(float64(1700000000)))
	}
	if timestampValue(1.5) != "1.5" {
		t.Errorf("timestampValue(1.5) = %q", timestampValue(1.5))
	}
	if timestampValue(math.NaN()) != "" || timestampValue(math.Inf(1)) != "" ||
		timestampValue(true) != "" || timestampValue(nil) != "" {
		t.Error("timestampValue should reject non-string/non-finite inputs")
	}

	truthyCases := []struct {
		value any
		want  bool
	}{
		{nil, false},
		{false, false},
		{true, true},
		{float64(0), false},
		{float64(1), true},
		{math.NaN(), false},
		{math.Inf(1), true},
		{"", false},
		{"0", true},
		{map[string]any{}, true},
		{[]any{}, true},
	}
	for _, tc := range truthyCases {
		if got := truthy(tc.value); got != tc.want {
			t.Errorf("truthy(%#v) = %v, want %v", tc.value, got, tc.want)
		}
	}
}
