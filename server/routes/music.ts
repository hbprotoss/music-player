import { Hono, type Context, type Handler } from 'hono'
import type { AppConfig } from '../config'
import { requireAuth } from '../auth/middleware'
import { mapNavidromeError, requireNavidromeBinding } from '../auth/navidrome'
import type { SessionRepo } from '../auth/sessions'
import { CatalogService } from '../navidrome/catalog'
import {
  mapAlbumDetail,
  mapAlbums,
  mapArtistDetail,
  mapArtists,
  mapPlaylistDetail,
  mapPlaylists,
  mapTrack,
  mapTracks,
  parseLyricsBySongId,
  splitPlainLyrics,
} from '../navidrome/dto'
import type {
  DiscoverDto,
  LyricsDto,
  MoodDto,
  SearchResultDto,
  StarredDto,
} from '../navidrome/dto'
import { SubsonicClient, SubsonicError } from '../navidrome/subsonic'
import type { AppEnv } from '../types'
import type { UserRepo } from '../users/repo'

export interface MusicRouteDeps {
  config: AppConfig
  userRepo: UserRepo
  sessionRepo: SessionRepo
  fetchImpl?: typeof fetch
  now?: () => number
  catalog?: CatalogService
}

const MAX_OFFSET = 1_000_000_000
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 500

const SONG_SORTS = ['recent', 'title', 'duration'] as const
type SongSort = (typeof SONG_SORTS)[number]
const ORDERS = ['asc', 'desc'] as const
type Order = (typeof ORDERS)[number]

const ALBUM_SORT_TYPES = {
  newest: 'newest',
  recent: 'recent',
  frequent: 'frequent',
  starred: 'starred',
  alphabetical: 'alphabeticalByName',
  random: 'random',
} as const
type AlbumSort = keyof typeof ALBUM_SORT_TYPES
const ALBUM_SORTS = Object.keys(ALBUM_SORT_TYPES) as AlbumSort[]

const SEARCH_TYPES = ['all', 'song', 'album', 'artist', 'playlist'] as const
type SearchType = (typeof SEARCH_TYPES)[number]

const STAR_TYPES = ['song', 'album', 'artist', 'playlist'] as const
type StarType = (typeof STAR_TYPES)[number]

const STAR_PARAMS: Record<StarType, string> = {
  song: 'id',
  album: 'albumId',
  artist: 'artistId',
  playlist: 'playlistId',
}

const MAX_SCROBBLE_SUBMISSIONS = 100

interface ScrobbleItem {
  id: string
  time?: number
  submission?: boolean
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

async function readJsonBody(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return null
  }
}

function parseStarBody(body: unknown): { id: string; type: StarType; starred: boolean } | null {
  const raw = asRecord(body)
  if (!raw) return null
  const { id, type, starred } = raw
  if (typeof id !== 'string' || id.trim().length === 0) return null
  if (typeof type !== 'string' || !(STAR_TYPES as readonly string[]).includes(type)) return null
  if (typeof starred !== 'boolean') return null
  return { id, type: type as StarType, starred }
}

function parseScrobbleSubmissions(body: unknown): ScrobbleItem[] | null {
  const raw = asRecord(body)
  if (!raw) return null
  const submissions = raw.submissions
  if (!Array.isArray(submissions)) return null
  if (submissions.length < 1 || submissions.length > MAX_SCROBBLE_SUBMISSIONS) return null
  const result: ScrobbleItem[] = []
  for (const entry of submissions) {
    const item = asRecord(entry)
    if (!item) return null
    if (typeof item.id !== 'string' || item.id.trim().length === 0) return null
    if (item.time !== undefined && (typeof item.time !== 'number' || !Number.isFinite(item.time))) {
      return null
    }
    if (item.submission !== undefined && typeof item.submission !== 'boolean') return null
    const parsed: ScrobbleItem = { id: item.id }
    if (item.time !== undefined) parsed.time = item.time as number
    if (item.submission !== undefined) parsed.submission = item.submission as boolean
    result.push(parsed)
  }
  return result
}

function albumsFromAlbumList2(res: Record<string, unknown>) {
  const albumList2 = res.albumList2
  const album =
    typeof albumList2 === 'object' && albumList2 !== null && !Array.isArray(albumList2)
      ? (albumList2 as Record<string, unknown>).album
      : undefined
  return mapAlbums(album)
}

function extractGenres(res: Record<string, unknown>): string[] {
  const genres = res.genres
  const list =
    typeof genres === 'object' && genres !== null && !Array.isArray(genres)
      ? (genres as Record<string, unknown>).genre
      : undefined
  if (!Array.isArray(list)) return []
  const result: string[] = []
  for (const entry of list) {
    if (typeof entry === 'string') {
      if (entry.length > 0) result.push(entry)
      continue
    }
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const value = (entry as Record<string, unknown>).value
    if (typeof value === 'string' && value.length > 0) result.push(value)
  }
  return result
}

function copySelected(source: Response, names: readonly string[]): Headers {
  const headers = new Headers()
  for (const name of names) {
    const value = source.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  return headers
}

function upstreamFailure(
  c: Context<AppEnv>,
  upstream: Response,
  rateLimitMessage = '请求过于频繁，请稍后重试',
): Response {
  if (upstream.status === 404) return notFound(c)
  if (upstream.status === 429) {
    const retryAfter = upstream.headers.get('retry-after')
    if (retryAfter !== null) c.header('Retry-After', retryAfter)
    return c.json({ error: { code: 'rate_limited', message: rateLimitMessage } }, 429)
  }
  return c.json({ error: { code: 'navidrome_error', message: 'Navidrome 请求失败' } }, 502)
}

async function cancelBody(body: ReadableStream<Uint8Array> | null): Promise<void> {
  if (body === null) return
  try {
    await body.cancel()
  } catch {
    // 忽略取消失败（body 可能已被消费或已关闭）
  }
}

function isJsonContentType(value: string | null): boolean {
  if (value === null) return false
  const mime = value.split(';', 1)[0]?.trim().toLowerCase()
  return mime === 'application/json' || mime === 'text/json'
}

async function mediaUpstreamFailure(c: Context<AppEnv>, upstream: Response): Promise<Response> {
  await cancelBody(upstream.body)
  if (upstream.status === 401) {
    return mapNavidromeError(
      c,
      new SubsonicError({ kind: 'failed', code: 40, message: 'Navidrome 凭据无效，请重新绑定' }),
    )
  }
  return upstreamFailure(c, upstream)
}

async function inspectMediaSuccess(
  c: Context<AppEnv>,
  upstream: Response,
): Promise<Response | null> {
  if (!isJsonContentType(upstream.headers.get('content-type'))) return null
  let payload: unknown
  try {
    payload = JSON.parse(await upstream.text())
  } catch {
    await cancelBody(upstream.body)
    return mapNavidromeError(
      c,
      new SubsonicError({ kind: 'unreachable', message: 'Navidrome 响应不是合法 JSON' }),
    )
  }
  const subsonic = asRecord(asRecord(payload)?.['subsonic-response'])
  if (subsonic === null) {
    return mapNavidromeError(
      c,
      new SubsonicError({ kind: 'unreachable', message: 'Navidrome 响应格式不正确' }),
    )
  }
  const errorRec = asRecord(subsonic.error)
  const code = typeof errorRec?.code === 'number' ? errorRec.code : undefined
  const message =
    typeof errorRec?.message === 'string' && errorRec.message.length > 0
      ? errorRec.message
      : 'Navidrome 请求失败'
  if (subsonic.status === 'failed' || (subsonic.status !== 'ok' && errorRec !== null)) {
    return mapNavidromeError(
      c,
      new SubsonicError({
        kind: 'failed',
        ...(code !== undefined ? { code } : {}),
        message,
      }),
    )
  }
  return mapNavidromeError(
    c,
    new SubsonicError({ kind: 'unreachable', message: 'Navidrome 响应格式不正确' }),
  )
}

function invalidRequest(c: Context<AppEnv>, message = '请求参数不合法'): Response {
  return c.json({ error: { code: 'invalid_request', message } }, 400)
}

function notFound(c: Context<AppEnv>): Response {
  return c.json({ error: { code: 'not_found', message: '内容不存在' } }, 404)
}

function parseEnum<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: T,
): T | null {
  if (raw === undefined) return fallback
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : null
}

function parseInteger(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number | null {
  if (raw === undefined) return fallback
  if (!/^\d+$/.test(raw)) return null
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max) return null
  return value
}

export function createMusicRoutes(deps: MusicRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>()
  const client = new SubsonicClient({
    baseUrl: deps.config.navidromeUrl,
    fetchImpl: deps.fetchImpl,
  })
  const catalog = deps.catalog ?? new CatalogService({ client, now: deps.now })

  const guards = [
    requireAuth({ userRepo: deps.userRepo, sessionRepo: deps.sessionRepo }),
    requireNavidromeBinding({ config: deps.config }),
  ] as const
  // 逐路由挂鉴权中间件：若用 routes.use('*')，挂载到 /api 后会拦截未知的 /api/* 路径，
  // 使未登录访问未知接口返回 401 而不是 404。
  const get = (path: string, handler: Handler<AppEnv>) => {
    routes.get(path, ...guards, handler)
  }
  const put = (path: string, handler: Handler<AppEnv>) => {
    routes.put(path, ...guards, handler)
  }
  const post = (path: string, handler: Handler<AppEnv>) => {
    routes.post(path, ...guards, handler)
  }
  const now = deps.now ?? (() => Date.now())

  get('/library/stats', async (c) => {
    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    return c.json({
      songs: snapshot.songs.length,
      albums: snapshot.albums.length,
      artists: snapshot.artists.length,
      playlists: snapshot.playlists.length,
    })
  })

  get('/songs', async (c) => {
    const sort = parseEnum<SongSort>(c.req.query('sort'), SONG_SORTS, 'recent')
    if (sort === null) return invalidRequest(c)
    const defaultOrder: Order = sort === 'recent' ? 'desc' : 'asc'
    const order = parseEnum<Order>(c.req.query('order'), ORDERS, defaultOrder)
    const offset = parseInteger(c.req.query('offset'), 0, 0, MAX_OFFSET)
    const limit = parseInteger(c.req.query('limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
    if (order === null || offset === null || limit === null) return invalidRequest(c)

    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    const artistId = c.req.query('artistId')
    const filtered = artistId
      ? snapshot.songs.filter((track) => track.artistId === artistId)
      : [...snapshot.songs]

    const direction = order === 'desc' ? -1 : 1
    filtered.sort((a, b) => {
      let diff = 0
      if (sort === 'title') {
        diff = a.title.localeCompare(b.title, 'zh-Hans-CN')
      } else if (sort === 'duration') {
        diff = a.duration - b.duration
      } else {
        diff = (a.created ?? '').localeCompare(b.created ?? '')
      }
      return diff * direction
    })

    const total = filtered.length
    const songs = filtered.slice(offset, offset + limit)
    return c.json({ songs, total, offset, limit })
  })

  get('/albums', async (c) => {
    const sort = parseEnum<AlbumSort>(c.req.query('sort'), ALBUM_SORTS, 'newest')
    const offset = parseInteger(c.req.query('offset'), 0, 0, MAX_OFFSET)
    const limit = parseInteger(c.req.query('limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
    if (sort === null || offset === null || limit === null) return invalidRequest(c)

    const res = await client.request<Record<string, unknown>>(
      'getAlbumList2',
      { type: ALBUM_SORT_TYPES[sort], size: limit, offset },
      c.get('navidrome'),
    )
    return c.json({ albums: albumsFromAlbumList2(res), offset, limit })
  })

  get('/artists', async (c) => {
    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    return c.json({ artists: snapshot.artists })
  })

  get('/playlists', async (c) => {
    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    return c.json({ playlists: snapshot.playlists })
  })

  get('/tracks/:id', async (c) => {
    const res = await client.request<Record<string, unknown>>(
      'getSong',
      { id: c.req.param('id') },
      c.get('navidrome'),
    )
    const track = mapTrack(res.song)
    if (!track) return notFound(c)
    return c.json({ track })
  })

  get('/albums/:id', async (c) => {
    const res = await client.request<Record<string, unknown>>(
      'getAlbum',
      { id: c.req.param('id') },
      c.get('navidrome'),
    )
    const detail = mapAlbumDetail(res.album)
    if (!detail) return notFound(c)
    return c.json(detail)
  })

  get('/artists/:id', async (c) => {
    const id = c.req.param('id')
    const res = await client.request<Record<string, unknown>>(
      'getArtist',
      { id },
      c.get('navidrome'),
    )
    const detail = mapArtistDetail(res.artist)
    if (!detail) return notFound(c)
    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    const songs = snapshot.songs.filter((song) => song.artistId === id)
    return c.json({ artist: detail.artist, albums: detail.albums, songs })
  })

  get('/playlists/:id', async (c) => {
    const res = await client.request<Record<string, unknown>>(
      'getPlaylist',
      { id: c.req.param('id') },
      c.get('navidrome'),
    )
    const detail = mapPlaylistDetail(res.playlist)
    if (!detail) return notFound(c)
    return c.json(detail)
  })

  get('/tracks/:id/lyrics', async (c) => {
    const id = c.req.param('id')
    const creds = c.get('navidrome')
    const lyricsRes = await client.request<Record<string, unknown>>(
      'getLyricsBySongId',
      { id },
      creds,
    )
    const structured = parseLyricsBySongId(lyricsRes)
    if (structured) return c.json(structured)

    const songRes = await client.request<Record<string, unknown>>('getSong', { id }, creds)
    const song = mapTrack(songRes.song)
    const artist = song?.artist ?? ''
    const title = song?.title ?? ''

    let plainRes: Record<string, unknown>
    try {
      plainRes = await client.request<Record<string, unknown>>(
        'getLyrics',
        { artist, title },
        creds,
      )
    } catch (error) {
      if (error instanceof SubsonicError && error.code === 70) {
        const empty: LyricsDto = { synced: false, lines: [] }
        return c.json(empty)
      }
      throw error
    }
    return c.json(splitPlainLyrics(plainRes.lyrics))
  })

  get('/search', async (c) => {
    const type = parseEnum<SearchType>(c.req.query('type'), SEARCH_TYPES, 'all')
    if (type === null) return invalidRequest(c)
    const q = c.req.query('q')?.trim() ?? ''
    if (q === '') {
      const empty: SearchResultDto = {
        query: '',
        tracks: [],
        albums: [],
        artists: [],
        playlists: [],
        total: 0,
      }
      return c.json(empty)
    }

    const snapshot = await catalog.getLibrary(c.get('user').id, c.get('navidrome'))
    const needle = q.toLowerCase()
    const hit = (...values: (string | undefined)[]): boolean =>
      values.some((value) => typeof value === 'string' && value.toLowerCase().includes(needle))

    const tracks =
      type === 'all' || type === 'song'
        ? snapshot.songs.filter((song) => hit(song.title, song.artist, song.album, song.genre))
        : []
    const albums =
      type === 'all' || type === 'album'
        ? snapshot.albums.filter((album) => hit(album.title, album.artist, album.genre))
        : []
    const artists =
      type === 'all' || type === 'artist'
        ? snapshot.artists.filter((artist) => hit(artist.name))
        : []
    const playlists =
      type === 'all' || type === 'playlist'
        ? snapshot.playlists.filter((playlist) =>
            hit(playlist.title, playlist.comment, playlist.owner),
          )
        : []

    const result: SearchResultDto = {
      query: q,
      tracks,
      albums,
      artists,
      playlists,
      total: tracks.length + albums.length + artists.length + playlists.length,
    }
    return c.json(result)
  })

  get('/discover', async (c) => {
    const creds = c.get('navidrome')
    const [newestRes, frequentRes, recentRes, starredRes, randomRes, genresRes] = await Promise.all([
      client.request<Record<string, unknown>>('getAlbumList2', { type: 'newest', size: 20 }, creds),
      client.request<Record<string, unknown>>('getAlbumList2', { type: 'frequent', size: 20 }, creds),
      client.request<Record<string, unknown>>('getAlbumList2', { type: 'recent', size: 20 }, creds),
      client.request<Record<string, unknown>>('getAlbumList2', { type: 'starred', size: 20 }, creds),
      client.request<Record<string, unknown>>('getAlbumList2', { type: 'random', size: 20 }, creds),
      client.request<Record<string, unknown>>('getGenres', {}, creds),
    ])
    const result: DiscoverDto = {
      newest: albumsFromAlbumList2(newestRes),
      frequent: albumsFromAlbumList2(frequentRes),
      recent: albumsFromAlbumList2(recentRes),
      starred: albumsFromAlbumList2(starredRes),
      random: albumsFromAlbumList2(randomRes),
      genres: extractGenres(genresRes),
    }
    return c.json(result)
  })

  get('/moods', async (c) => {
    const res = await client.request<Record<string, unknown>>('getGenres', {}, c.get('navidrome'))
    const moods: MoodDto[] = [
      { id: 'foryou', label: '为你推荐' },
      ...extractGenres(res).map((genre) => ({ id: `genre:${genre}`, label: genre })),
    ]
    return c.json({ moods })
  })

  get('/moods/:id', async (c) => {
    const id = c.req.param('id') ?? ''
    let params: Record<string, string | number>
    if (id === 'foryou') {
      params = { type: 'random', size: 12 }
    } else if (id.startsWith('genre:')) {
      const genre = id.slice('genre:'.length)
      if (genre.length === 0) return notFound(c)
      params = { type: 'byGenre', genre, size: 12 }
    } else {
      return notFound(c)
    }

    const res = await client.request<Record<string, unknown>>(
      'getAlbumList2',
      params,
      c.get('navidrome'),
    )
    return c.json({ albums: albumsFromAlbumList2(res) })
  })

  put('/star', async (c) => {
    const parsed = parseStarBody(await readJsonBody(c))
    if (!parsed) return invalidRequest(c)
    const params: Record<string, string> = { [STAR_PARAMS[parsed.type]]: parsed.id }
    await client.request(parsed.starred ? 'star' : 'unstar', params, c.get('navidrome'))
    catalog.invalidate(c.get('user').id)
    return c.json({ ok: true, starred: parsed.starred })
  })

  get('/starred', async (c) => {
    const res = await client.request<Record<string, unknown>>(
      'getStarred2',
      {},
      c.get('navidrome'),
    )
    const starred2 = asRecord(res.starred2)
    const result: StarredDto = {
      tracks: mapTracks(starred2?.song),
      albums: mapAlbums(starred2?.album),
      artists: mapArtists(starred2?.artist),
      playlists: mapPlaylists(starred2?.playlist),
    }
    return c.json(result)
  })

  post('/scrobble', async (c) => {
    const submissions = parseScrobbleSubmissions(await readJsonBody(c))
    if (!submissions) return invalidRequest(c)
    const creds = c.get('navidrome')
    for (const item of submissions) {
      await client.request(
        'scrobble',
        {
          id: item.id,
          time: item.time ?? now(),
          submission: item.submission ?? true,
        },
        creds,
      )
    }
    return c.json({ ok: true, count: submissions.length })
  })

  get('/cover/:coverArtId', async (c) => {
    const size = parseInteger(c.req.query('size'), 512, 32, 2048)
    if (size === null) return invalidRequest(c)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    let upstream: Response
    try {
      upstream = await client.raw(
        'getCoverArt',
        { id: c.req.param('coverArtId'), size },
        c.get('navidrome'),
        { signal: controller.signal },
      )
    } finally {
      clearTimeout(timer)
    }
    if (!upstream.ok) {
      if (upstream.status === 429) {
        await cancelBody(upstream.body)
        c.header('Retry-After', upstream.headers.get('retry-after') ?? '5')
        return c.json(
          { error: { code: 'rate_limited', message: '封面请求过于频繁，请稍后重试' } },
          429,
        )
      }
      return mediaUpstreamFailure(c, upstream)
    }
    const mediaError = await inspectMediaSuccess(c, upstream)
    if (mediaError !== null) return mediaError
    const headers = copySelected(upstream, ['content-type', 'content-length'])
    headers.set('Cache-Control', 'private, max-age=86400')
    return new Response(upstream.body, { status: 200, headers })
  })

  get('/tracks/:id/audio', async (c) => {
    const headers = new Headers()
    const range = c.req.header('range')
    const ifRange = c.req.header('if-range')
    if (range !== undefined) headers.set('range', range)
    if (ifRange !== undefined) headers.set('if-range', ifRange)
    const upstream = await client.raw(
      'download',
      { id: c.req.param('id') },
      c.get('navidrome'),
      { headers },
    )
    if (upstream.status === 416) {
      return new Response(upstream.body, {
        status: 416,
        headers: copySelected(upstream, ['content-range', 'accept-ranges']),
      })
    }
    if (!upstream.ok) return mediaUpstreamFailure(c, upstream)
    const mediaError = await inspectMediaSuccess(c, upstream)
    if (mediaError !== null) return mediaError
    const responseHeaders = copySelected(upstream, [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'etag',
      'last-modified',
    ])
    responseHeaders.set('Cache-Control', 'private, max-age=0')
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })
  })

  return routes
}
