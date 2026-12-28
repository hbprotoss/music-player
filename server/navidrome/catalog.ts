import type {
  AlbumDto,
  ArtistDto,
  PlaylistDto,
  TrackDto,
} from './dto'
import { mapAlbums, mapArtists, mapPlaylists, mapTracks } from './dto'
import type { SubsonicClient, SubsonicCredentials } from './subsonic'

export interface CatalogSnapshot {
  songs: TrackDto[]
  albums: AlbumDto[]
  artists: ArtistDto[]
  playlists: PlaylistDto[]
}

export type CatalogClient = Pick<SubsonicClient, 'request'>

export interface CatalogServiceOptions {
  client: CatalogClient
  ttlMs?: number
  now?: () => number
  pageSize?: number
}

interface CacheEntry {
  expiresAt: number
  snapshot: CatalogSnapshot
}

const DEFAULT_TTL_MS = 60_000
const DEFAULT_PAGE_SIZE = 500
const MAX_PAGES = 1000

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export class CatalogService {
  private readonly client: CatalogClient
  private readonly ttlMs: number
  private readonly now: () => number
  private readonly pageSize: number
  private readonly cache = new Map<number, CacheEntry>()
  private readonly inflight = new Map<number, Promise<CatalogSnapshot>>()
  private readonly generations = new Map<number, number>()

  constructor(opts: CatalogServiceOptions) {
    this.client = opts.client
    this.ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS
    this.now = opts.now ?? Date.now
    const pageSize = Math.floor(opts.pageSize ?? DEFAULT_PAGE_SIZE)
    this.pageSize = pageSize >= 1 ? pageSize : DEFAULT_PAGE_SIZE
  }

  async getLibrary(userId: number, credentials: SubsonicCredentials): Promise<CatalogSnapshot> {
    const cached = this.cache.get(userId)
    if (cached && this.now() < cached.expiresAt) return cached.snapshot

    const pending = this.inflight.get(userId)
    if (pending) return pending

    const generation = this.generations.get(userId) ?? 0
    let entry: Promise<CatalogSnapshot>
    entry = this.fetchLibrary(credentials)
      .then((snapshot) => {
        if ((this.generations.get(userId) ?? 0) === generation) {
          this.cache.set(userId, {
            expiresAt: this.now() + this.ttlMs,
            snapshot,
          })
        }
        return snapshot
      })
      .finally(() => {
        if (this.inflight.get(userId) === entry) this.inflight.delete(userId)
      })
    this.inflight.set(userId, entry)
    return entry
  }

  invalidate(userId: number): void {
    this.cache.delete(userId)
    this.inflight.delete(userId)
    this.generations.set(userId, (this.generations.get(userId) ?? 0) + 1)
  }

  private async fetchLibrary(credentials: SubsonicCredentials): Promise<CatalogSnapshot> {
    const songs: TrackDto[] = []
    const albums: AlbumDto[] = []
    const artists: ArtistDto[] = []
    let songOffset = 0
    let albumOffset = 0
    let artistOffset = 0
    let songsDone = false
    let albumsDone = false
    let artistsDone = false

    for (let page = 0; page < MAX_PAGES; page++) {
      if (songsDone && albumsDone && artistsDone) break

      const response = await this.client.request<Record<string, unknown>>(
        'search3',
        {
          query: '',
          songCount: this.pageSize,
          songOffset,
          albumCount: this.pageSize,
          albumOffset,
          artistCount: this.pageSize,
          artistOffset,
        },
        credentials,
      )
      const result = asRecord(response.searchResult3)

      if (!songsDone) {
        const raw = asArray(result?.song)
        songs.push(...mapTracks(raw))
        songOffset += raw.length
        if (raw.length < this.pageSize) songsDone = true
      }
      if (!albumsDone) {
        const raw = asArray(result?.album)
        albums.push(...mapAlbums(raw))
        albumOffset += raw.length
        if (raw.length < this.pageSize) albumsDone = true
      }
      if (!artistsDone) {
        const raw = asArray(result?.artist)
        artists.push(...mapArtists(raw))
        artistOffset += raw.length
        if (raw.length < this.pageSize) artistsDone = true
      }
    }

    const playlistsResponse = await this.client.request<Record<string, unknown>>(
      'getPlaylists',
      {},
      credentials,
    )
    const playlists = mapPlaylists(asRecord(playlistsResponse.playlists)?.playlist)

    return { songs, albums, artists, playlists }
  }
}
