package routes

import (
	"math"
	"net/http"
	"reflect"
	"strings"
	"sync"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

var (
	searchTypes = []string{"all", "song", "album", "artist", "playlist"}
	starTypes   = []string{"song", "album", "artist", "playlist"}
	starParams  = map[string]string{
		"song":     "id",
		"album":    "albumId",
		"artist":   "artistId",
		"playlist": "playlistId",
	}
)

const (
	discoverSize          = 20
	moodSize              = 12
	maxScrobbleSubmission = 100
)

type moodsResponse struct {
	Moods []navidrome.MoodDTO `json:"moods"`
}

type moodAlbumsResponse struct {
	Albums []navidrome.AlbumDTO `json:"albums"`
}

type starResponse struct {
	OK      bool `json:"ok"`
	Starred bool `json:"starred"`
}

type scrobbleResponse struct {
	OK    bool `json:"ok"`
	Count int  `json:"count"`
}

func (h *musicHandler) search(w http.ResponseWriter, r *http.Request) error {
	rawType, typePresent := queryValue(r, "type")
	searchType, ok := parseEnum(rawType, typePresent, searchTypes, "all")
	if !ok {
		invalidRequest(w)
		return nil
	}

	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		httpx.WriteJSON(w, http.StatusOK, navidrome.SearchResultDTO{
			Query:     "",
			Tracks:    make([]navidrome.TrackDTO, 0),
			Albums:    make([]navidrome.AlbumDTO, 0),
			Artists:   make([]navidrome.ArtistDTO, 0),
			Playlists: make([]navidrome.PlaylistDTO, 0),
			Total:     0,
		})
		return nil
	}

	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}

	needle := strings.ToLower(q)
	hit := func(values ...string) bool {
		for _, value := range values {
			if strings.Contains(strings.ToLower(value), needle) {
				return true
			}
		}
		return false
	}

	tracks := make([]navidrome.TrackDTO, 0)
	albums := make([]navidrome.AlbumDTO, 0)
	artists := make([]navidrome.ArtistDTO, 0)
	playlists := make([]navidrome.PlaylistDTO, 0)

	if searchType == "all" || searchType == "song" {
		for _, song := range snapshot.Songs {
			if hit(song.Title, song.Artist, song.Album, song.Genre) {
				tracks = append(tracks, song)
			}
		}
	}
	if searchType == "all" || searchType == "album" {
		for _, album := range snapshot.Albums {
			if hit(album.Title, album.Artist, album.Genre) {
				albums = append(albums, album)
			}
		}
	}
	if searchType == "all" || searchType == "artist" {
		for _, artist := range snapshot.Artists {
			if hit(artist.Name) {
				artists = append(artists, artist)
			}
		}
	}
	if searchType == "all" || searchType == "playlist" {
		for _, playlist := range snapshot.Playlists {
			if hit(playlist.Title, playlist.Comment, playlist.Owner) {
				playlists = append(playlists, playlist)
			}
		}
	}

	httpx.WriteJSON(w, http.StatusOK, navidrome.SearchResultDTO{
		Query:     q,
		Tracks:    tracks,
		Albums:    albums,
		Artists:   artists,
		Playlists: playlists,
		Total:     len(tracks) + len(albums) + len(artists) + len(playlists),
	})
	return nil
}

func asAnySlice(value any) ([]any, bool) {
	if value == nil {
		return nil, false
	}
	if list, ok := value.([]any); ok {
		return list, true
	}
	rv := reflect.ValueOf(value)
	if rv.Kind() != reflect.Slice && rv.Kind() != reflect.Array {
		return nil, false
	}
	list := make([]any, rv.Len())
	for i := 0; i < rv.Len(); i++ {
		list[i] = rv.Index(i).Interface()
	}
	return list, true
}

func extractGenres(res map[string]any) []string {
	result := make([]string, 0)
	genres, ok := res["genres"].(map[string]any)
	if !ok {
		return result
	}
	list, ok := asAnySlice(genres["genre"])
	if !ok {
		return result
	}
	for _, entry := range list {
		if value, ok := entry.(string); ok {
			if value != "" {
				result = append(result, value)
			}
			continue
		}
		obj, ok := entry.(map[string]any)
		if !ok {
			continue
		}
		if value, ok := obj["value"].(string); ok && value != "" {
			result = append(result, value)
		}
	}
	return result
}

func (h *musicHandler) discover(w http.ResponseWriter, r *http.Request) error {
	creds := h.creds(r)
	albumTypes := []string{"newest", "frequent", "recent", "starred", "random"}
	albums := make([][]navidrome.AlbumDTO, len(albumTypes))
	var genres []string

	var wg sync.WaitGroup
	var mu sync.Mutex
	var firstErr error
	recordErr := func(err error) {
		if err == nil {
			return
		}
		mu.Lock()
		if firstErr == nil {
			firstErr = err
		}
		mu.Unlock()
	}

	for i, albumType := range albumTypes {
		wg.Add(1)
		go func(index int, listType string) {
			defer wg.Done()
			res, err := h.client.Request(r.Context(), "getAlbumList2", map[string]any{
				"type": listType,
				"size": discoverSize,
			}, creds)
			if err != nil {
				recordErr(err)
				return
			}
			albums[index] = albumsFromAlbumList2(res)
		}(i, albumType)
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		res, err := h.client.Request(r.Context(), "getGenres", map[string]any{}, creds)
		if err != nil {
			recordErr(err)
			return
		}
		genres = extractGenres(res)
	}()
	wg.Wait()

	if firstErr != nil {
		return firstErr
	}
	if genres == nil {
		genres = make([]string, 0)
	}
	httpx.WriteJSON(w, http.StatusOK, navidrome.DiscoverDTO{
		Newest:   albums[0],
		Frequent: albums[1],
		Recent:   albums[2],
		Starred:  albums[3],
		Random:   albums[4],
		Genres:   genres,
	})
	return nil
}

func (h *musicHandler) moods(w http.ResponseWriter, r *http.Request) error {
	res, err := h.client.Request(r.Context(), "getGenres", map[string]any{}, h.creds(r))
	if err != nil {
		return err
	}
	genres := extractGenres(res)
	moods := make([]navidrome.MoodDTO, 0, len(genres)+1)
	moods = append(moods, navidrome.MoodDTO{ID: "foryou", Label: "为你推荐"})
	for _, genre := range genres {
		moods = append(moods, navidrome.MoodDTO{ID: "genre:" + genre, Label: genre})
	}
	httpx.WriteJSON(w, http.StatusOK, moodsResponse{Moods: moods})
	return nil
}

func (h *musicHandler) mood(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	var params map[string]any
	switch {
	case id == "foryou":
		params = map[string]any{"type": "random", "size": moodSize}
	case strings.HasPrefix(id, "genre:"):
		genre := strings.TrimPrefix(id, "genre:")
		if genre == "" {
			notFound(w)
			return nil
		}
		params = map[string]any{"type": "byGenre", "genre": genre, "size": moodSize}
	default:
		notFound(w)
		return nil
	}
	res, err := h.client.Request(r.Context(), "getAlbumList2", params, h.creds(r))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, moodAlbumsResponse{Albums: albumsFromAlbumList2(res)})
	return nil
}

type starInput struct {
	ID      string
	Type    string
	Starred bool
}

func parseStarBody(raw any) (starInput, bool) {
	var input starInput
	body, ok := raw.(map[string]any)
	if !ok {
		return input, false
	}
	id, ok := body["id"].(string)
	if !ok || strings.TrimSpace(id) == "" {
		return input, false
	}
	starType, ok := body["type"].(string)
	if !ok {
		return input, false
	}
	validType := false
	for _, candidate := range starTypes {
		if starType == candidate {
			validType = true
			break
		}
	}
	if !validType {
		return input, false
	}
	starred, ok := body["starred"].(bool)
	if !ok {
		return input, false
	}
	return starInput{ID: id, Type: starType, Starred: starred}, true
}

func (h *musicHandler) star(w http.ResponseWriter, r *http.Request) error {
	raw, ok := decodeJSONBody(r)
	if !ok {
		invalidRequest(w)
		return nil
	}
	input, ok := parseStarBody(raw)
	if !ok {
		invalidRequest(w)
		return nil
	}
	method := "unstar"
	if input.Starred {
		method = "star"
	}
	if _, err := h.client.Request(r.Context(), method, map[string]any{
		starParams[input.Type]: input.ID,
	}, h.creds(r)); err != nil {
		return err
	}
	h.catalog.Invalidate(h.userID(r))
	httpx.WriteJSON(w, http.StatusOK, starResponse{OK: true, Starred: input.Starred})
	return nil
}

func (h *musicHandler) starred(w http.ResponseWriter, r *http.Request) error {
	res, err := h.client.Request(r.Context(), "getStarred2", map[string]any{}, h.creds(r))
	if err != nil {
		return err
	}
	starred2, _ := res["starred2"].(map[string]any)
	httpx.WriteJSON(w, http.StatusOK, navidrome.StarredDTO{
		Tracks:    navidrome.MapTracks(starred2["song"]),
		Albums:    navidrome.MapAlbums(starred2["album"]),
		Artists:   navidrome.MapArtists(starred2["artist"]),
		Playlists: navidrome.MapPlaylists(starred2["playlist"]),
	})
	return nil
}

type scrobbleItem struct {
	ID         string
	Time       *float64
	Submission *bool
}

func parseScrobbleSubmissions(raw any) ([]scrobbleItem, bool) {
	body, ok := raw.(map[string]any)
	if !ok {
		return nil, false
	}
	submissions, ok := body["submissions"].([]any)
	if !ok || len(submissions) < 1 || len(submissions) > maxScrobbleSubmission {
		return nil, false
	}
	result := make([]scrobbleItem, 0, len(submissions))
	for _, entry := range submissions {
		item, ok := entry.(map[string]any)
		if !ok {
			return nil, false
		}
		id, ok := item["id"].(string)
		if !ok || strings.TrimSpace(id) == "" {
			return nil, false
		}
		parsed := scrobbleItem{ID: id}
		if rawTime, exists := item["time"]; exists {
			value, ok := rawTime.(float64)
			if !ok || math.IsNaN(value) || math.IsInf(value, 0) {
				return nil, false
			}
			parsed.Time = &value
		}
		if rawSubmission, exists := item["submission"]; exists {
			value, ok := rawSubmission.(bool)
			if !ok {
				return nil, false
			}
			parsed.Submission = &value
		}
		result = append(result, parsed)
	}
	return result, true
}

func (h *musicHandler) scrobble(w http.ResponseWriter, r *http.Request) error {
	raw, ok := decodeJSONBody(r)
	if !ok {
		invalidRequest(w)
		return nil
	}
	items, ok := parseScrobbleSubmissions(raw)
	if !ok {
		invalidRequest(w)
		return nil
	}
	creds := h.creds(r)
	for _, item := range items {
		timeValue := any(h.now())
		if item.Time != nil {
			timeValue = *item.Time
		}
		submission := true
		if item.Submission != nil {
			submission = *item.Submission
		}
		if _, err := h.client.Request(r.Context(), "scrobble", map[string]any{
			"id":         item.ID,
			"time":       timeValue,
			"submission": submission,
		}, creds); err != nil {
			return err
		}
	}
	httpx.WriteJSON(w, http.StatusOK, scrobbleResponse{OK: true, Count: len(items)})
	return nil
}
