import { Hono, type Context, type Handler } from 'hono'
import type { AppConfig } from '../config'
import { requireAuth } from '../auth/middleware'
import { requireNavidromeBinding } from '../auth/navidrome'
import type { SessionRepo } from '../auth/sessions'
import { CatalogService } from '../navidrome/catalog'
import { mapAlbums, mapTrack } from '../navidrome/dto'
import { SubsonicClient } from '../navidrome/subsonic'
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
    const albumList2 = res.albumList2
    const album =
      typeof albumList2 === 'object' && albumList2 !== null && !Array.isArray(albumList2)
        ? (albumList2 as Record<string, unknown>).album
        : undefined
    return c.json({ albums: mapAlbums(album), offset, limit })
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

  return routes
}
