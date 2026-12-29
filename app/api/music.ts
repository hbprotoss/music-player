import { apiFetch } from "./client";
import type {
  Album,
  AlbumDetail,
  AlbumsResult,
  Artist,
  ArtistDetail,
  Discover,
  FetchAlbumsParams,
  FetchSongsParams,
  LibraryStats,
  Lyrics,
  Mood,
  Playlist,
  PlaylistDetail,
  ScrobbleSubmission,
  SearchResult,
  SearchType,
  SongsResult,
  StarType,
  Starred,
  Track,
} from "./types";

export async function fetchStats(): Promise<LibraryStats> {
  return apiFetch<LibraryStats>("/api/library/stats");
}

export async function fetchSongs(params: FetchSongsParams = {}): Promise<SongsResult> {
  const query = new URLSearchParams();
  if (params.sort !== undefined) query.set("sort", params.sort);
  if (params.order !== undefined) query.set("order", params.order);
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.artistId !== undefined) query.set("artistId", params.artistId);
  const suffix = query.toString();
  return apiFetch<SongsResult>(`/api/songs${suffix ? `?${suffix}` : ""}`);
}

export async function fetchAlbums(params: FetchAlbumsParams = {}): Promise<AlbumsResult> {
  const query = new URLSearchParams();
  if (params.sort !== undefined) query.set("sort", params.sort);
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  const suffix = query.toString();
  return apiFetch<AlbumsResult>(`/api/albums${suffix ? `?${suffix}` : ""}`);
}

export async function fetchArtists(): Promise<Artist[]> {
  const data = await apiFetch<{ artists: Artist[] }>("/api/artists");
  return data.artists;
}

export async function fetchPlaylists(): Promise<Playlist[]> {
  const data = await apiFetch<{ playlists: Playlist[] }>("/api/playlists");
  return data.playlists;
}

export async function fetchAlbum(id: string): Promise<AlbumDetail> {
  return apiFetch<AlbumDetail>(`/api/albums/${encodeURIComponent(id)}`);
}

export async function fetchArtist(id: string): Promise<ArtistDetail> {
  return apiFetch<ArtistDetail>(`/api/artists/${encodeURIComponent(id)}`);
}

export async function fetchPlaylist(id: string): Promise<PlaylistDetail> {
  return apiFetch<PlaylistDetail>(`/api/playlists/${encodeURIComponent(id)}`);
}

export async function fetchTrack(id: string): Promise<Track> {
  const data = await apiFetch<{ track: Track }>(`/api/tracks/${encodeURIComponent(id)}`);
  return data.track;
}

export async function searchMusic(
  q: string,
  type: SearchType = "all",
  signal?: AbortSignal,
): Promise<SearchResult> {
  const query = new URLSearchParams({ q, type });
  return apiFetch<SearchResult>(`/api/search?${query.toString()}`, { signal });
}

export async function fetchDiscover(): Promise<Discover> {
  return apiFetch<Discover>("/api/discover");
}

export async function fetchMoods(): Promise<Mood[]> {
  const data = await apiFetch<{ moods: Mood[] }>("/api/moods");
  return data.moods;
}

export async function fetchMood(id: string): Promise<Album[]> {
  const data = await apiFetch<{ albums: Album[] }>(`/api/moods/${encodeURIComponent(id)}`);
  return data.albums;
}

export async function fetchLyrics(trackId: string, signal?: AbortSignal): Promise<Lyrics> {
  return apiFetch<Lyrics>(`/api/tracks/${encodeURIComponent(trackId)}/lyrics`, { signal });
}

export async function fetchStarred(): Promise<Starred> {
  return apiFetch<Starred>("/api/starred");
}

export async function setStar(type: StarType, id: string, starred: boolean): Promise<void> {
  await apiFetch<{ ok: boolean; starred: boolean }>("/api/star", {
    method: "PUT",
    body: JSON.stringify({ id, type, starred }),
  });
}

export async function scrobble(submissions: ScrobbleSubmission[]): Promise<void> {
  await apiFetch<{ ok: boolean; count: number }>("/api/scrobble", {
    method: "POST",
    body: JSON.stringify({ submissions }),
  });
}
