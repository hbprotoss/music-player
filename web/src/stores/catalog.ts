import { reactive } from 'vue'
import { ApiError } from '@/api/client'
import {
  fetchAlbum,
  fetchAlbums,
  fetchArtist,
  fetchArtists,
  fetchDiscover,
  fetchMood,
  fetchMoods,
  fetchPlaylist,
  fetchPlaylists,
  fetchSongs,
  fetchStats,
  searchMusic,
  type Album,
  type AlbumDetail,
  type Artist,
  type ArtistDetail,
  type Discover,
  type LibraryStats,
  type Mood,
  type Playlist,
  type PlaylistDetail,
  type SearchResult,
  type SearchType,
  type Track,
} from '@/api/music'

const PAGE_SIZE = 500
const MAX_PAGES = 100

export const catalogState = reactive({
  tracks: {} as Record<string, Track>,
  albums: {} as Record<string, Album>,
  artists: {} as Record<string, Artist>,
  playlists: {} as Record<string, Playlist>,
  library: {
    loaded: false,
    loading: false,
    error: '',
    stats: null as LibraryStats | null,
    songs: [] as Track[],
    albums: [] as Album[],
    artists: [] as Artist[],
    playlists: [] as Playlist[],
  },
  moods: [] as Mood[],
  discover: null as Discover | null,
})

let libraryPromise: Promise<void> | null = null
let statsPromise: Promise<LibraryStats> | null = null
let moodsPromise: Promise<Mood[]> | null = null
let moodsLoaded = false
let discoverPromise: Promise<Discover> | null = null

export function trackById(id: string): Track | undefined {
  return catalogState.tracks[id]
}

export function albumById(id: string): Album | undefined {
  return catalogState.albums[id]
}

export function artistById(id: string): Artist | undefined {
  return catalogState.artists[id]
}

export function playlistById(id: string): Playlist | undefined {
  return catalogState.playlists[id]
}

export function cacheTracks(items: Track[]): void {
  for (const item of items) catalogState.tracks[item.id] = item
}

export function cacheAlbums(items: Album[]): void {
  for (const item of items) catalogState.albums[item.id] = item
}

export function cacheArtists(items: Artist[]): void {
  for (const item of items) catalogState.artists[item.id] = item
}

export function cachePlaylists(items: Playlist[]): void {
  for (const item of items) catalogState.playlists[item.id] = item
}

async function loadAllSongs(): Promise<Track[]> {
  const all: Track[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchSongs({ offset: all.length, limit: PAGE_SIZE })
    all.push(...res.songs)
    if (res.songs.length === 0) break
    if (all.length >= res.total) break
  }
  return all
}

async function loadAllAlbums(): Promise<Album[]> {
  const all: Album[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchAlbums({ sort: 'alphabetical', offset: all.length, limit: PAGE_SIZE })
    all.push(...res.albums)
    if (res.albums.length < PAGE_SIZE) break
  }
  return all
}

export function loadLibrary(force = false): Promise<void> {
  if (libraryPromise) return libraryPromise
  if (!force && catalogState.library.loaded) return Promise.resolve()

  catalogState.library.loading = true
  catalogState.library.error = ''

  const promise = (async () => {
    try {
      const [stats, songs, albums, artists, playlists] = await Promise.all([
        fetchStats(),
        loadAllSongs(),
        loadAllAlbums(),
        fetchArtists(),
        fetchPlaylists(),
      ])
      catalogState.library.songs = songs
      catalogState.library.albums = albums
      catalogState.library.artists = artists
      catalogState.library.playlists = playlists
      catalogState.library.stats = stats
      cacheTracks(songs)
      cacheAlbums(albums)
      cacheArtists(artists)
      cachePlaylists(playlists)
      catalogState.library.loaded = true
    } catch (error) {
      catalogState.library.error = error instanceof ApiError ? error.message : '无法加载音乐库'
      throw error
    } finally {
      catalogState.library.loading = false
      libraryPromise = null
    }
  })()
  libraryPromise = promise
  return promise
}

export function loadStats(force = false): Promise<LibraryStats> {
  if (statsPromise) return statsPromise
  if (!force && catalogState.library.stats) return Promise.resolve(catalogState.library.stats)

  const promise = fetchStats()
    .then((stats) => {
      catalogState.library.stats = stats
      return stats
    })
    .finally(() => {
      statsPromise = null
    })
  statsPromise = promise
  return promise
}

export function loadMoods(force = false): Promise<Mood[]> {
  if (moodsPromise) return moodsPromise
  if (!force && moodsLoaded) return Promise.resolve(catalogState.moods)

  const promise = fetchMoods()
    .then((moods) => {
      catalogState.moods = moods
      moodsLoaded = true
      return moods
    })
    .finally(() => {
      moodsPromise = null
    })
  moodsPromise = promise
  return promise
}

export async function loadMood(id: string): Promise<Album[]> {
  const albums = await fetchMood(id)
  cacheAlbums(albums)
  return albums
}

export function loadDiscover(force = false): Promise<Discover> {
  if (discoverPromise) return discoverPromise
  if (!force && catalogState.discover) return Promise.resolve(catalogState.discover)

  const promise = fetchDiscover()
    .then((discover) => {
      catalogState.discover = discover
      return discover
    })
    .finally(() => {
      discoverPromise = null
    })
  discoverPromise = promise
  return promise
}

export async function loadAlbumDetail(id: string): Promise<AlbumDetail> {
  const detail = await fetchAlbum(id)
  cacheAlbums([detail.album])
  cacheTracks(detail.songs)
  return detail
}

export async function loadPlaylistDetail(id: string): Promise<PlaylistDetail> {
  const detail = await fetchPlaylist(id)
  cachePlaylists([detail.playlist])
  cacheTracks(detail.tracks)
  return detail
}

export async function loadArtistDetail(id: string): Promise<ArtistDetail> {
  const detail = await fetchArtist(id)
  cacheArtists([detail.artist])
  cacheAlbums(detail.albums)
  cacheTracks(detail.songs)
  return detail
}

export async function searchLibrary(
  q: string,
  type: SearchType = 'all',
  signal?: AbortSignal,
): Promise<SearchResult> {
  const result = await searchMusic(q, type, signal)
  cacheTracks(result.tracks)
  cacheAlbums(result.albums)
  cacheArtists(result.artists)
  cachePlaylists(result.playlists)
  return result
}
