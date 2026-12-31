package navidrome

import (
	"math"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// TrackDTO mirrors the frontend track shape.
type TrackDTO struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	Artist      string   `json:"artist"`
	ArtistID    string   `json:"artistId,omitempty"`
	Album       string   `json:"album"`
	AlbumID     string   `json:"albumId,omitempty"`
	CoverArt    string   `json:"coverArt,omitempty"`
	Duration    float64  `json:"duration"`
	Track       *float64 `json:"track,omitempty"`
	DiscNumber  *float64 `json:"discNumber,omitempty"`
	Year        *float64 `json:"year,omitempty"`
	Genre       string   `json:"genre,omitempty"`
	Suffix      string   `json:"suffix,omitempty"`
	BitRate     *float64 `json:"bitRate,omitempty"`
	Size        *float64 `json:"size,omitempty"`
	ContentType string   `json:"contentType,omitempty"`
	PlayCount   *float64 `json:"playCount,omitempty"`
	Starred     bool     `json:"starred"`
	Created     string   `json:"created,omitempty"`
}

// AlbumDTO mirrors the frontend album shape.
type AlbumDTO struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Artist    string   `json:"artist"`
	ArtistID  string   `json:"artistId,omitempty"`
	Year      *float64 `json:"year,omitempty"`
	CoverArt  string   `json:"coverArt,omitempty"`
	SongCount float64  `json:"songCount"`
	Duration  float64  `json:"duration"`
	PlayCount float64  `json:"playCount"`
	Starred   bool     `json:"starred"`
	Created   string   `json:"created,omitempty"`
	Genre     string   `json:"genre,omitempty"`
}

// ArtistDTO mirrors the frontend artist shape.
type ArtistDTO struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	AlbumCount float64 `json:"albumCount"`
	CoverArt   string  `json:"coverArt,omitempty"`
	ImageURL   string  `json:"imageUrl,omitempty"`
	Starred    bool    `json:"starred"`
}

// PlaylistDTO mirrors the frontend playlist shape.
type PlaylistDTO struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Comment   string  `json:"comment,omitempty"`
	Owner     string  `json:"owner,omitempty"`
	Public    bool    `json:"public"`
	SongCount float64 `json:"songCount"`
	Duration  float64 `json:"duration"`
	Changed   string  `json:"changed,omitempty"`
	CoverArt  string  `json:"coverArt,omitempty"`
}

// LyricsLineDTO mirrors the frontend lyric line shape.
type LyricsLineDTO struct {
	Start       *float64 `json:"start,omitempty"`
	End         *float64 `json:"end,omitempty"`
	Text        string   `json:"text"`
	Translation string   `json:"translation,omitempty"`
}

// LyricsDTO mirrors the frontend lyrics shape.
type LyricsDTO struct {
	Synced bool            `json:"synced"`
	Lines  []LyricsLineDTO `json:"lines"`
}

// SearchResultDTO mirrors the frontend search result shape.
type SearchResultDTO struct {
	Query     string        `json:"query"`
	Tracks    []TrackDTO    `json:"tracks"`
	Albums    []AlbumDTO    `json:"albums"`
	Artists   []ArtistDTO   `json:"artists"`
	Playlists []PlaylistDTO `json:"playlists"`
	Total     int           `json:"total"`
}

// StarredDTO mirrors the frontend starred collection shape.
type StarredDTO struct {
	Tracks    []TrackDTO    `json:"tracks"`
	Albums    []AlbumDTO    `json:"albums"`
	Artists   []ArtistDTO   `json:"artists"`
	Playlists []PlaylistDTO `json:"playlists"`
}

// DiscoverDTO mirrors the frontend discover shape.
type DiscoverDTO struct {
	Newest   []AlbumDTO `json:"newest"`
	Frequent []AlbumDTO `json:"frequent"`
	Recent   []AlbumDTO `json:"recent"`
	Starred  []AlbumDTO `json:"starred"`
	Random   []AlbumDTO `json:"random"`
	Genres   []string   `json:"genres"`
}

// MoodDTO mirrors the frontend mood shape.
type MoodDTO struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// AlbumDetail is the album detail response body.
type AlbumDetail struct {
	Album AlbumDTO   `json:"album"`
	Songs []TrackDTO `json:"songs"`
}

// ArtistDetail is the artist detail response body.
type ArtistDetail struct {
	Artist ArtistDTO  `json:"artist"`
	Albums []AlbumDTO `json:"albums"`
}

// PlaylistDetail is the playlist detail response body.
type PlaylistDetail struct {
	Playlist PlaylistDTO `json:"playlist"`
	Tracks   []TrackDTO  `json:"tracks"`
}

func record(value any) map[string]any {
	if value == nil {
		return nil
	}
	raw, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	return raw
}

// asSlice returns the elements of a JSON array (or any Go slice) as []any.
func asSlice(value any) ([]any, bool) {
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

func strValue(value any) string {
	s, ok := value.(string)
	if !ok {
		return ""
	}
	return s
}

func numValue(value any) *float64 {
	switch v := value.(type) {
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return nil
		}
		return &v
	case string:
		trimmed := strings.TrimSpace(v)
		if trimmed == "" {
			return nil
		}
		parsed, err := strconv.ParseFloat(trimmed, 64)
		if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
			return nil
		}
		return &parsed
	default:
		return nil
	}
}

func nonNeg(value *float64) float64 {
	if value == nil {
		return 0
	}
	if *value < 0 {
		return 0
	}
	return *value
}

func timestampValue(value any) string {
	switch v := value.(type) {
	case string:
		if len(v) > 0 {
			return v
		}
		return ""
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return ""
		}
		return strconv.FormatFloat(v, 'f', -1, 64)
	default:
		return ""
	}
}

// truthy implements JavaScript Boolean() semantics for decoded JSON values.
func truthy(value any) bool {
	switch v := value.(type) {
	case nil:
		return false
	case bool:
		return v
	case float64:
		return v != 0 && !math.IsNaN(v)
	case string:
		return len(v) > 0
	default:
		return true
	}
}

// MapTrack maps a raw Subsonic song object to a TrackDTO.
func MapTrack(raw any) *TrackDTO {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	id := strValue(rawMap["id"])
	if id == "" {
		return nil
	}

	dto := &TrackDTO{
		ID:       id,
		Title:    strValue(rawMap["title"]),
		Artist:   strValue(rawMap["artist"]),
		Album:    strValue(rawMap["album"]),
		Duration: nonNeg(numValue(rawMap["duration"])),
		Starred:  truthy(rawMap["starred"]),
	}
	if artistID := strValue(rawMap["artistId"]); artistID != "" {
		dto.ArtistID = artistID
	}
	if albumID := strValue(rawMap["albumId"]); albumID != "" {
		dto.AlbumID = albumID
	}
	if coverArt := strValue(rawMap["coverArt"]); coverArt != "" {
		dto.CoverArt = coverArt
	}
	dto.Track = numValue(rawMap["track"])
	dto.DiscNumber = numValue(rawMap["discNumber"])
	dto.Year = numValue(rawMap["year"])
	if genre := strValue(rawMap["genre"]); genre != "" {
		dto.Genre = genre
	}
	if suffix := strValue(rawMap["suffix"]); suffix != "" {
		dto.Suffix = suffix
	}
	dto.BitRate = numValue(rawMap["bitRate"])
	dto.Size = numValue(rawMap["size"])
	if contentType := strValue(rawMap["contentType"]); contentType != "" {
		dto.ContentType = contentType
	}
	dto.PlayCount = numValue(rawMap["playCount"])
	if created := timestampValue(rawMap["created"]); created != "" {
		dto.Created = created
	}
	return dto
}

// MapAlbum maps a raw Subsonic album object to an AlbumDTO.
func MapAlbum(raw any) *AlbumDTO {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	id := strValue(rawMap["id"])
	if id == "" {
		return nil
	}

	title := strValue(rawMap["name"])
	if title == "" {
		title = strValue(rawMap["title"])
	}

	dto := &AlbumDTO{
		ID:        id,
		Title:     title,
		Artist:    strValue(rawMap["artist"]),
		SongCount: nonNeg(numValue(rawMap["songCount"])),
		Duration:  nonNeg(numValue(rawMap["duration"])),
		PlayCount: nonNeg(numValue(rawMap["playCount"])),
		Starred:   truthy(rawMap["starred"]),
	}
	if artistID := strValue(rawMap["artistId"]); artistID != "" {
		dto.ArtistID = artistID
	}
	dto.Year = numValue(rawMap["year"])
	if coverArt := strValue(rawMap["coverArt"]); coverArt != "" {
		dto.CoverArt = coverArt
	}
	if created := timestampValue(rawMap["created"]); created != "" {
		dto.Created = created
	}
	if genre := strValue(rawMap["genre"]); genre != "" {
		dto.Genre = genre
	}
	return dto
}

// MapArtist maps a raw Subsonic artist object to an ArtistDTO.
func MapArtist(raw any) *ArtistDTO {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	id := strValue(rawMap["id"])
	if id == "" {
		return nil
	}

	imageURL := strValue(rawMap["imageUrl"])
	if imageURL == "" {
		imageURL = strValue(rawMap["artistImageUrl"])
	}

	dto := &ArtistDTO{
		ID:         id,
		Name:       strValue(rawMap["name"]),
		AlbumCount: nonNeg(numValue(rawMap["albumCount"])),
		Starred:    truthy(rawMap["starred"]),
	}
	if coverArt := strValue(rawMap["coverArt"]); coverArt != "" {
		dto.CoverArt = coverArt
	}
	if imageURL != "" {
		dto.ImageURL = imageURL
	}
	return dto
}

// MapPlaylist maps a raw Subsonic playlist object to a PlaylistDTO.
func MapPlaylist(raw any) *PlaylistDTO {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	id := strValue(rawMap["id"])
	if id == "" {
		return nil
	}

	title := strValue(rawMap["name"])
	if title == "" {
		title = strValue(rawMap["title"])
	}

	dto := &PlaylistDTO{
		ID:        id,
		Title:     title,
		Public:    truthy(rawMap["public"]),
		SongCount: nonNeg(numValue(rawMap["songCount"])),
		Duration:  nonNeg(numValue(rawMap["duration"])),
	}
	if comment := strValue(rawMap["comment"]); comment != "" {
		dto.Comment = comment
	}
	if owner := strValue(rawMap["owner"]); owner != "" {
		dto.Owner = owner
	}
	if changed := timestampValue(rawMap["changed"]); changed != "" {
		dto.Changed = changed
	}
	if coverArt := strValue(rawMap["coverArt"]); coverArt != "" {
		dto.CoverArt = coverArt
	}
	return dto
}

// MapTracks maps an array of raw song objects, skipping invalid entries.
func MapTracks(raw any) []TrackDTO {
	result := make([]TrackDTO, 0)
	list, ok := asSlice(raw)
	if !ok {
		return result
	}
	for _, entry := range list {
		if mapped := MapTrack(entry); mapped != nil {
			result = append(result, *mapped)
		}
	}
	return result
}

// MapAlbums maps an array of raw album objects, skipping invalid entries.
func MapAlbums(raw any) []AlbumDTO {
	result := make([]AlbumDTO, 0)
	list, ok := asSlice(raw)
	if !ok {
		return result
	}
	for _, entry := range list {
		if mapped := MapAlbum(entry); mapped != nil {
			result = append(result, *mapped)
		}
	}
	return result
}

// MapArtists maps an array of raw artist objects, skipping invalid entries.
func MapArtists(raw any) []ArtistDTO {
	result := make([]ArtistDTO, 0)
	list, ok := asSlice(raw)
	if !ok {
		return result
	}
	for _, entry := range list {
		if mapped := MapArtist(entry); mapped != nil {
			result = append(result, *mapped)
		}
	}
	return result
}

// MapPlaylists maps an array of raw playlist objects, skipping invalid entries.
func MapPlaylists(raw any) []PlaylistDTO {
	result := make([]PlaylistDTO, 0)
	list, ok := asSlice(raw)
	if !ok {
		return result
	}
	for _, entry := range list {
		if mapped := MapPlaylist(entry); mapped != nil {
			result = append(result, *mapped)
		}
	}
	return result
}

// SortAlbumTracks returns a copy of tracks sorted by disc number, then track
// number, preserving the original order for ties.
func SortAlbumTracks(tracks []TrackDTO) []TrackDTO {
	sorted := make([]TrackDTO, len(tracks))
	copy(sorted, tracks)
	discNumber := func(track TrackDTO) float64 {
		if track.DiscNumber == nil {
			return 0
		}
		return *track.DiscNumber
	}
	trackNumber := func(track TrackDTO) float64 {
		if track.Track == nil {
			return 0
		}
		return *track.Track
	}
	sort.SliceStable(sorted, func(i, j int) bool {
		discI, discJ := discNumber(sorted[i]), discNumber(sorted[j])
		if discI != discJ {
			return discI < discJ
		}
		return trackNumber(sorted[i]) < trackNumber(sorted[j])
	})
	return sorted
}

// MapAlbumDetail maps a raw Subsonic album detail object.
func MapAlbumDetail(raw any) *AlbumDetail {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	album := MapAlbum(rawMap)
	if album == nil {
		return nil
	}
	songsRaw, ok := rawMap["song"]
	if !ok || songsRaw == nil {
		songsRaw = rawMap["songs"]
	}
	return &AlbumDetail{
		Album: *album,
		Songs: SortAlbumTracks(MapTracks(songsRaw)),
	}
}

// MapArtistDetail maps a raw Subsonic artist detail object.
func MapArtistDetail(raw any) *ArtistDetail {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	artist := MapArtist(rawMap)
	if artist == nil {
		return nil
	}
	return &ArtistDetail{
		Artist: *artist,
		Albums: MapAlbums(rawMap["album"]),
	}
}

// MapPlaylistDetail maps a raw Subsonic playlist detail object.
func MapPlaylistDetail(raw any) *PlaylistDetail {
	rawMap := record(raw)
	if rawMap == nil {
		return nil
	}
	playlist := MapPlaylist(rawMap)
	if playlist == nil {
		return nil
	}
	return &PlaylistDetail{
		Playlist: *playlist,
		Tracks:   MapTracks(rawMap["entry"]),
	}
}

var lyricLineBreak = regexp.MustCompile(`\r?\n`)

func splitLyricSegments(text string) []string {
	parts := lyricLineBreak.Split(text, -1)
	segments := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			segments = append(segments, trimmed)
		}
	}
	return segments
}

// ParseLyricsBySongID maps a getLyricsBySongId response to a LyricsDTO.
func ParseLyricsBySongID(raw any) *LyricsDTO {
	root := record(raw)
	if root == nil {
		return nil
	}
	lyricsList := record(root["lyricsList"])
	if lyricsList == nil {
		lyricsList = root
	}
	structured, ok := asSlice(lyricsList["structuredLyrics"])
	if !ok {
		return nil
	}
	for _, entryValue := range structured {
		entry := record(entryValue)
		if entry == nil {
			continue
		}
		lineList, ok := asSlice(entry["line"])
		if !ok {
			continue
		}
		lines := make([]LyricsLineDTO, 0, len(lineList))
		for _, lineValue := range lineList {
			line := record(lineValue)
			if line == nil {
				continue
			}
			value := strValue(line["value"])
			rawText := value
			if rawText == "" {
				rawText = strValue(line["text"])
			}
			segments := splitLyricSegments(rawText)
			if len(segments) == 0 {
				continue
			}
			explicitTranslation := ""
			if translation, ok := line["translation"].(string); ok && translation != "" {
				explicitTranslation = translation
			}
			dto := LyricsLineDTO{Text: segments[0]}
			if explicitTranslation != "" {
				dto.Text = strings.Join(segments, "\n")
			}
			// OpenSubsonic structuredLyrics timeline is in milliseconds; the DTO uses seconds.
			if start, ok := line["start"].(float64); ok && !math.IsNaN(start) && !math.IsInf(start, 0) {
				seconds := start / 1000
				dto.Start = &seconds
			}
			if end, ok := line["end"].(float64); ok && !math.IsNaN(end) && !math.IsInf(end, 0) {
				seconds := end / 1000
				dto.End = &seconds
			}
			if explicitTranslation != "" {
				dto.Translation = explicitTranslation
			} else if len(segments) > 1 {
				dto.Translation = strings.Join(segments[1:], "\n")
			}
			lines = append(lines, dto)
		}
		if len(lines) > 0 {
			return &LyricsDTO{
				Synced: truthy(entry["synced"]),
				Lines:  lines,
			}
		}
	}
	return nil
}

// SplitPlainLyrics splits plain lyrics text into lines.
func SplitPlainLyrics(raw any) LyricsDTO {
	text := ""
	if s, ok := raw.(string); ok {
		text = s
	} else if lyrics := record(raw); lyrics != nil {
		if s, ok := lyrics["value"].(string); ok {
			text = s
		}
	}
	segments := splitLyricSegments(text)
	lines := make([]LyricsLineDTO, 0, len(segments))
	for _, segment := range segments {
		lines = append(lines, LyricsLineDTO{Text: segment})
	}
	return LyricsDTO{Synced: false, Lines: lines}
}
