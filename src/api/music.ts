import { apiFetch } from './client'
import type { ArtId } from '../lib/art'

export interface Track {
  id: string
  title: string
  artist: string
  artistId?: string
  album: string
  albumId?: string
  coverArt?: string
  duration: number
  track?: number
  discNumber?: number
  year?: number
  genre?: string
  suffix?: string
  bitRate?: number
  size?: number
  contentType?: string
  playCount?: number
  starred: boolean
  created?: string
  // 过渡字段：兼容仍引用占位曲库结构的旧组件
  art?: ArtId
  tags?: string[]
  lyrics?: string[]
}

export interface Album {
  id: string
  title: string
  artist: string
  artistId?: string
  year?: number
  coverArt?: string
  songCount: number
  duration: number
  playCount: number
  starred: boolean
  created?: string
  genre?: string
}

export interface Artist {
  id: string
  name: string
  albumCount: number
  coverArt?: string
  imageUrl?: string
  starred: boolean
}

export interface Playlist {
  id: string
  title: string
  comment?: string
  owner?: string
  public: boolean
  songCount: number
  duration: number
  changed?: string
  coverArt?: string
}

export interface LyricsLine {
  start?: number
  end?: number
  text: string
  translation?: string
}

export interface Lyrics {
  synced: boolean
  lines: LyricsLine[]
}

export interface SearchResult {
  query: string
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  playlists: Playlist[]
  total: number
}

export interface Starred {
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  playlists: Playlist[]
}

export interface Discover {
  newest: Album[]
  frequent: Album[]
  recent: Album[]
  starred: Album[]
  random: Album[]
  genres: string[]
}

export interface Mood {
  id: string
  label: string
}

export interface LibraryStats {
  songs: number
  albums: number
  artists: number
  playlists: number
}

export interface ScrobbleSubmission {
  id: string
  time?: number
  submission?: boolean
}

export type StarType = 'song' | 'album' | 'artist' | 'playlist'

export type SearchType = 'all' | 'song' | 'album' | 'artist' | 'playlist'

export type SongSort = 'recent' | 'title' | 'duration'

export type AlbumSort =
  | 'newest'
  | 'recent'
  | 'frequent'
  | 'starred'
  | 'alphabetical'
  | 'random'

export interface FetchSongsParams {
  sort?: SongSort
  order?: 'asc' | 'desc'
  offset?: number
  limit?: number
  artistId?: string
}

export interface FetchAlbumsParams {
  sort?: AlbumSort
  offset?: number
  limit?: number
}

export interface SongsResult {
  songs: Track[]
  total: number
  offset: number
  limit: number
}

export interface AlbumsResult {
  albums: Album[]
  offset: number
  limit: number
}

export interface AlbumDetail {
  album: Album
  songs: Track[]
}

export interface ArtistDetail {
  artist: Artist
  albums: Album[]
  songs: Track[]
}

export interface PlaylistDetail {
  playlist: Playlist
  tracks: Track[]
}

export async function fetchStats(): Promise<LibraryStats> {
  return apiFetch<LibraryStats>('/api/library/stats')
}

export async function fetchSongs(params: FetchSongsParams = {}): Promise<SongsResult> {
  const query = new URLSearchParams()
  if (params.sort !== undefined) query.set('sort', params.sort)
  if (params.order !== undefined) query.set('order', params.order)
  if (params.offset !== undefined) query.set('offset', String(params.offset))
  if (params.limit !== undefined) query.set('limit', String(params.limit))
  if (params.artistId !== undefined) query.set('artistId', params.artistId)
  const suffix = query.toString()
  return apiFetch<SongsResult>(`/api/songs${suffix ? `?${suffix}` : ''}`)
}

export async function fetchAlbums(params: FetchAlbumsParams = {}): Promise<AlbumsResult> {
  const query = new URLSearchParams()
  if (params.sort !== undefined) query.set('sort', params.sort)
  if (params.offset !== undefined) query.set('offset', String(params.offset))
  if (params.limit !== undefined) query.set('limit', String(params.limit))
  const suffix = query.toString()
  return apiFetch<AlbumsResult>(`/api/albums${suffix ? `?${suffix}` : ''}`)
}

export async function fetchArtists(): Promise<Artist[]> {
  const data = await apiFetch<{ artists: Artist[] }>('/api/artists')
  return data.artists
}

export async function fetchPlaylists(): Promise<Playlist[]> {
  const data = await apiFetch<{ playlists: Playlist[] }>('/api/playlists')
  return data.playlists
}

export async function fetchAlbum(id: string): Promise<AlbumDetail> {
  return apiFetch<AlbumDetail>(`/api/albums/${encodeURIComponent(id)}`)
}

export async function fetchArtist(id: string): Promise<ArtistDetail> {
  return apiFetch<ArtistDetail>(`/api/artists/${encodeURIComponent(id)}`)
}

export async function fetchPlaylist(id: string): Promise<PlaylistDetail> {
  return apiFetch<PlaylistDetail>(`/api/playlists/${encodeURIComponent(id)}`)
}

export async function fetchTrack(id: string): Promise<Track> {
  const data = await apiFetch<{ track: Track }>(`/api/tracks/${encodeURIComponent(id)}`)
  return data.track
}

export async function searchMusic(
  q: string,
  type: SearchType = 'all',
  signal?: AbortSignal,
): Promise<SearchResult> {
  const query = new URLSearchParams({ q, type })
  return apiFetch<SearchResult>(`/api/search?${query.toString()}`, { signal })
}

export async function fetchDiscover(): Promise<Discover> {
  return apiFetch<Discover>('/api/discover')
}

export async function fetchMoods(): Promise<Mood[]> {
  const data = await apiFetch<{ moods: Mood[] }>('/api/moods')
  return data.moods
}

export async function fetchMood(id: string): Promise<Album[]> {
  const data = await apiFetch<{ albums: Album[] }>(`/api/moods/${encodeURIComponent(id)}`)
  return data.albums
}

export async function fetchLyrics(trackId: string): Promise<Lyrics> {
  return apiFetch<Lyrics>(`/api/tracks/${encodeURIComponent(trackId)}/lyrics`)
}

export async function fetchStarred(): Promise<Starred> {
  return apiFetch<Starred>('/api/starred')
}

export async function setStar(type: StarType, id: string, starred: boolean): Promise<void> {
  await apiFetch<{ ok: boolean; starred: boolean }>('/api/star', {
    method: 'PUT',
    body: JSON.stringify({ id, type, starred }),
  })
}

export async function scrobble(submissions: ScrobbleSubmission[]): Promise<void> {
  await apiFetch<{ ok: boolean; count: number }>('/api/scrobble', {
    method: 'POST',
    body: JSON.stringify({ submissions }),
  })
}
