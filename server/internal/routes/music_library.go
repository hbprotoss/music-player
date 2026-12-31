package routes

import (
	"net/http"
	"sort"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

type libraryStatsResponse struct {
	Songs     int `json:"songs"`
	Albums    int `json:"albums"`
	Artists   int `json:"artists"`
	Playlists int `json:"playlists"`
}

type songsResponse struct {
	Songs  []navidrome.TrackDTO `json:"songs"`
	Total  int                  `json:"total"`
	Offset int                  `json:"offset"`
	Limit  int                  `json:"limit"`
}

type albumsResponse struct {
	Albums []navidrome.AlbumDTO `json:"albums"`
	Offset int                  `json:"offset"`
	Limit  int                  `json:"limit"`
}

type artistsResponse struct {
	Artists []navidrome.ArtistDTO `json:"artists"`
}

type playlistsResponse struct {
	Playlists []navidrome.PlaylistDTO `json:"playlists"`
}

func (h *musicHandler) stats(w http.ResponseWriter, r *http.Request) error {
	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, libraryStatsResponse{
		Songs:     len(snapshot.Songs),
		Albums:    len(snapshot.Albums),
		Artists:   len(snapshot.Artists),
		Playlists: len(snapshot.Playlists),
	})
	return nil
}

func (h *musicHandler) songs(w http.ResponseWriter, r *http.Request) error {
	rawSort, sortPresent := queryValue(r, "sort")
	sortBy, ok := parseEnum(rawSort, sortPresent, songSorts, "recent")
	if !ok {
		invalidRequest(w)
		return nil
	}
	defaultOrder := "asc"
	if sortBy == "recent" {
		defaultOrder = "desc"
	}
	rawOrder, orderPresent := queryValue(r, "order")
	order, ok := parseEnum(rawOrder, orderPresent, orders, defaultOrder)
	if !ok {
		invalidRequest(w)
		return nil
	}
	rawOffset, offsetPresent := queryValue(r, "offset")
	offset, ok := parseInteger(rawOffset, offsetPresent, 0, 0, maxOffset)
	if !ok {
		invalidRequest(w)
		return nil
	}
	rawLimit, limitPresent := queryValue(r, "limit")
	limit, ok := parseInteger(rawLimit, limitPresent, defaultLimit, 1, maxLimit)
	if !ok {
		invalidRequest(w)
		return nil
	}

	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}

	artistID, artistPresent := queryValue(r, "artistId")
	filtered := make([]navidrome.TrackDTO, 0, len(snapshot.Songs))
	for _, track := range snapshot.Songs {
		if artistPresent && artistID != "" && track.ArtistID != artistID {
			continue
		}
		filtered = append(filtered, track)
	}

	collator := collate.New(language.MustParse("zh-Hans-CN"))
	sort.SliceStable(filtered, func(i, j int) bool {
		var cmp int
		switch sortBy {
		case "title":
			cmp = collator.CompareString(filtered[i].Title, filtered[j].Title)
		case "duration":
			switch {
			case filtered[i].Duration < filtered[j].Duration:
				cmp = -1
			case filtered[i].Duration > filtered[j].Duration:
				cmp = 1
			}
		default:
			cmp = collator.CompareString(filtered[i].Created, filtered[j].Created)
		}
		if order == "desc" {
			return cmp > 0
		}
		return cmp < 0
	})

	total := len(filtered)
	start := offset
	if start > total {
		start = total
	}
	end := start + limit
	if end > total {
		end = total
	}
	songs := make([]navidrome.TrackDTO, 0, end-start)
	songs = append(songs, filtered[start:end]...)

	httpx.WriteJSON(w, http.StatusOK, songsResponse{
		Songs:  songs,
		Total:  total,
		Offset: offset,
		Limit:  limit,
	})
	return nil
}

func albumsFromAlbumList2(res map[string]any) []navidrome.AlbumDTO {
	albumList2, ok := res["albumList2"].(map[string]any)
	if !ok {
		return navidrome.MapAlbums(nil)
	}
	return navidrome.MapAlbums(albumList2["album"])
}

func (h *musicHandler) albums(w http.ResponseWriter, r *http.Request) error {
	rawSort, sortPresent := queryValue(r, "sort")
	sortBy, ok := parseEnum(rawSort, sortPresent, albumSorts, "newest")
	if !ok {
		invalidRequest(w)
		return nil
	}
	rawOffset, offsetPresent := queryValue(r, "offset")
	offset, ok := parseInteger(rawOffset, offsetPresent, 0, 0, maxOffset)
	if !ok {
		invalidRequest(w)
		return nil
	}
	rawLimit, limitPresent := queryValue(r, "limit")
	limit, ok := parseInteger(rawLimit, limitPresent, defaultLimit, 1, maxLimit)
	if !ok {
		invalidRequest(w)
		return nil
	}

	res, err := h.client.Request(r.Context(), "getAlbumList2", map[string]any{
		"type":   albumSortTypes[sortBy],
		"size":   limit,
		"offset": offset,
	}, h.creds(r))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, albumsResponse{
		Albums: albumsFromAlbumList2(res),
		Offset: offset,
		Limit:  limit,
	})
	return nil
}

func (h *musicHandler) artists(w http.ResponseWriter, r *http.Request) error {
	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}
	artists := snapshot.Artists
	if artists == nil {
		artists = make([]navidrome.ArtistDTO, 0)
	}
	httpx.WriteJSON(w, http.StatusOK, artistsResponse{Artists: artists})
	return nil
}

func (h *musicHandler) playlists(w http.ResponseWriter, r *http.Request) error {
	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}
	playlists := snapshot.Playlists
	if playlists == nil {
		playlists = make([]navidrome.PlaylistDTO, 0)
	}
	httpx.WriteJSON(w, http.StatusOK, playlistsResponse{Playlists: playlists})
	return nil
}
