package routes

import (
	"errors"
	"net/http"

	"github.com/hbprotoss/music-player/server/internal/httpx"
	"github.com/hbprotoss/music-player/server/internal/navidrome"
)

type trackResponse struct {
	Track navidrome.TrackDTO `json:"track"`
}

type artistDetailResponse struct {
	Artist navidrome.ArtistDTO  `json:"artist"`
	Albums []navidrome.AlbumDTO `json:"albums"`
	Songs  []navidrome.TrackDTO `json:"songs"`
}

func (h *musicHandler) track(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	res, err := h.client.Request(r.Context(), "getSong", map[string]any{"id": id}, h.creds(r))
	if err != nil {
		return err
	}
	track := navidrome.MapTrack(res["song"])
	if track == nil {
		notFound(w)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, trackResponse{Track: *track})
	return nil
}

func (h *musicHandler) album(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	res, err := h.client.Request(r.Context(), "getAlbum", map[string]any{"id": id}, h.creds(r))
	if err != nil {
		return err
	}
	detail := navidrome.MapAlbumDetail(res["album"])
	if detail == nil {
		notFound(w)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
	return nil
}

func (h *musicHandler) artist(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	res, err := h.client.Request(r.Context(), "getArtist", map[string]any{"id": id}, h.creds(r))
	if err != nil {
		return err
	}
	detail := navidrome.MapArtistDetail(res["artist"])
	if detail == nil {
		notFound(w)
		return nil
	}
	snapshot, err := h.catalog.GetLibrary(r.Context(), h.userID(r), h.creds(r))
	if err != nil {
		return err
	}
	songs := make([]navidrome.TrackDTO, 0)
	for _, song := range snapshot.Songs {
		if song.ArtistID == id {
			songs = append(songs, song)
		}
	}
	httpx.WriteJSON(w, http.StatusOK, artistDetailResponse{
		Artist: detail.Artist,
		Albums: detail.Albums,
		Songs:  songs,
	})
	return nil
}

func (h *musicHandler) playlist(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	res, err := h.client.Request(r.Context(), "getPlaylist", map[string]any{"id": id}, h.creds(r))
	if err != nil {
		return err
	}
	detail := navidrome.MapPlaylistDetail(res["playlist"])
	if detail == nil {
		notFound(w)
		return nil
	}
	httpx.WriteJSON(w, http.StatusOK, detail)
	return nil
}

func (h *musicHandler) lyrics(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	creds := h.creds(r)
	lyricsRes, err := h.client.Request(r.Context(), "getLyricsBySongId", map[string]any{"id": id}, creds)
	if err != nil {
		return err
	}
	if structured := navidrome.ParseLyricsBySongID(lyricsRes); structured != nil {
		httpx.WriteJSON(w, http.StatusOK, structured)
		return nil
	}

	songRes, err := h.client.Request(r.Context(), "getSong", map[string]any{"id": id}, creds)
	if err != nil {
		return err
	}
	song := navidrome.MapTrack(songRes["song"])
	artist, title := "", ""
	if song != nil {
		artist = song.Artist
		title = song.Title
	}

	plainRes, err := h.client.Request(r.Context(), "getLyrics", map[string]any{
		"artist": artist,
		"title":  title,
	}, creds)
	if err != nil {
		var subsonicErr *navidrome.SubsonicError
		if errors.As(err, &subsonicErr) && subsonicErr.Code != nil && *subsonicErr.Code == 70 {
			httpx.WriteJSON(w, http.StatusOK, navidrome.LyricsDTO{
				Synced: false,
				Lines:  make([]navidrome.LyricsLineDTO, 0),
			})
			return nil
		}
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, navidrome.SplitPlainLyrics(plainRes["lyrics"]))
	return nil
}
