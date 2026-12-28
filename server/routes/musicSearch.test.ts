import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

function ok(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', ...payload } }), {
    status: 200,
  })
}

function searchCatalogFetchImpl() {
  return vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/search3')) {
      return ok({
        searchResult3: {
          song: [
            {
              id: 's1',
              title: 'Night Sea',
              artist: '陈屿',
              artistId: 'ar1',
              album: '夜海',
              albumId: 'a1',
              genre: 'Ambient',
              duration: 200,
            },
            {
              id: 's2',
              title: 'Dawn',
              artist: 'Other',
              artistId: 'ar2',
              album: 'Morning',
              albumId: 'a2',
              genre: 'Pop',
              duration: 180,
            },
          ],
          album: [
            { id: 'a1', name: 'Night Sea EP', artist: '陈屿', genre: 'Ambient', songCount: 1 },
            { id: 'a2', name: 'Morning', artist: 'Other', genre: 'Pop', songCount: 1 },
          ],
          artist: [
            { id: 'ar1', name: '陈屿', albumCount: 1 },
            { id: 'ar2', name: 'Other', albumCount: 1 },
          ],
        },
      })
    }
    if (url.pathname.endsWith('/rest/getPlaylists')) {
      return ok({
        playlists: {
          playlist: [
            { id: 'p1', name: '夜海歌单', comment: 'night sea mix', owner: '陈屿', songCount: 1 },
            { id: 'p2', name: 'Other', comment: 'upbeat', owner: 'Other', songCount: 1 },
          ],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
}

it('search 对缓存全库做包含匹配，支持中文和大小写', async () => {
  const fetchImpl = searchCatalogFetchImpl()
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const sea = (await (await app.request('/api/search?q=sea', { headers })).json()) as any
  expect(sea.query).toBe('sea')
  expect(sea.tracks.map((t: { id: string }) => t.id)).toEqual(['s1'])
  expect(sea.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(sea.artists).toEqual([])
  expect(sea.playlists.map((p: { id: string }) => p.id)).toEqual(['p1'])
  expect(sea.total).toBe(3)

  const upper = (await (await app.request('/api/search?q=SEA', { headers })).json()) as any
  expect(upper.tracks.map((t: { id: string }) => t.id)).toEqual(['s1'])
  expect(upper.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(upper.playlists.map((p: { id: string }) => p.id)).toEqual(['p1'])
  expect(upper.total).toBe(3)

  const zh = (await (
    await app.request(`/api/search?q=${encodeURIComponent('陈')}`, { headers })
  ).json()) as any
  expect(zh.tracks.map((t: { id: string }) => t.id)).toEqual(['s1'])
  expect(zh.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(zh.artists.map((a: { id: string }) => a.id)).toEqual(['ar1'])
  expect(zh.playlists.map((p: { id: string }) => p.id)).toEqual(['p1'])
  expect(zh.total).toBe(4)

  const albumsOnly = (await (await app.request('/api/search?q=night&type=album', { headers })).json()) as any
  expect(albumsOnly.tracks).toEqual([])
  expect(albumsOnly.artists).toEqual([])
  expect(albumsOnly.playlists).toEqual([])
  expect(albumsOnly.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(albumsOnly.total).toBe(1)

  const genre = (await (await app.request('/api/search?q=ambient&type=song', { headers })).json()) as any
  expect(genre.tracks.map((t: { id: string }) => t.id)).toEqual(['s1'])

  const empty = (await (await app.request('/api/search?q=%20%20', { headers })).json()) as any
  expect(empty).toEqual({
    query: '',
    tracks: [],
    albums: [],
    artists: [],
    playlists: [],
    total: 0,
  })

  expect(JSON.stringify({ sea, upper, zh, albumsOnly, genre, empty })).not.toContain('nds_test_key')
})

it('search 空 q 不调用上游且非法 type 返回 400', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new Error('should not call upstream')
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const empty = await app.request('/api/search?q=', { headers })
  expect(empty.status).toBe(200)
  expect(await empty.json()).toEqual({
    query: '',
    tracks: [],
    albums: [],
    artists: [],
    playlists: [],
    total: 0,
  })

  const bad = await app.request('/api/search?q=x&type=bad', { headers })
  expect(bad.status).toBe(400)
  expect(await bad.json()).toMatchObject({ error: { code: 'invalid_request' } })
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('discover 调用五种 getAlbumList2 与 getGenres', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getAlbumList2')) {
      const type = url.searchParams.get('type') ?? 'unknown'
      return ok({
        albumList2: {
          album: [{ id: `a-${type}`, name: `Album ${type}`, artist: '甲', songCount: 1 }],
        },
      })
    }
    if (url.pathname.endsWith('/rest/getGenres')) {
      return ok({
        genres: { genre: [{ value: 'Rock', songCount: 1 }, { value: 'Jazz', songCount: 2 }, { value: 7 }] },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const res = await app.request('/api/discover', { headers })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.genres).toEqual(['Rock', 'Jazz'])
  for (const type of ['newest', 'frequent', 'recent', 'starred', 'random']) {
    expect(body[type].map((a: { id: string }) => a.id)).toEqual([`a-${type}`])
  }
  expect(JSON.stringify(body)).not.toContain('nds_test_key')

  const albumCalls = fetchImpl.mock.calls
    .map((call) => new URL(String(call[0])))
    .filter((url) => url.pathname.endsWith('/rest/getAlbumList2'))
  expect(albumCalls.map((url) => url.searchParams.get('type')).sort()).toEqual(
    ['frequent', 'newest', 'random', 'recent', 'starred'].sort(),
  )
  for (const url of albumCalls) {
    expect(url.searchParams.get('size')).toBe('20')
  }
  expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes('/rest/getGenres'))).toBe(true)
})

it('moods 列出 foryou + 曲风；moods/:id 根据 genre 调 getAlbumList2 byGenre', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getGenres')) {
      return ok({
        genres: { genre: [{ value: 'Rock' }, { value: 'Jazz' }, { value: '' }, { value: 42 }] },
      })
    }
    if (url.pathname.endsWith('/rest/getAlbumList2')) {
      const type = url.searchParams.get('type') ?? ''
      const genre = url.searchParams.get('genre') ?? ''
      const id = url.searchParams.get('size') === '12' ? `alb-${type}-${genre || 'none'}` : 'alb-x'
      return ok({
        albumList2: {
          album: [{ id, name: 'Album', artist: '甲', songCount: 1 }],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const moodsRes = await app.request('/api/moods', { headers })
  expect(moodsRes.status).toBe(200)
  const moods = (await moodsRes.json()) as any
  expect(moods).toEqual({
    moods: [
      { id: 'foryou', label: '为你推荐' },
      { id: 'genre:Rock', label: 'Rock' },
      { id: 'genre:Jazz', label: 'Jazz' },
    ],
  })

  fetchImpl.mockClear()
  const foryouRes = await app.request('/api/moods/foryou', { headers })
  expect(foryouRes.status).toBe(200)
  expect(((await foryouRes.json()) as any).albums[0].id).toBe('alb-random-none')
  const foryouUrl = new URL(String(fetchImpl.mock.calls[0]?.[0]))
  expect(foryouUrl.pathname).toMatch(/\/rest\/getAlbumList2$/)
  expect(foryouUrl.searchParams.get('type')).toBe('random')
  expect(foryouUrl.searchParams.get('size')).toBe('12')

  fetchImpl.mockClear()
  const genreRes = await app.request('/api/moods/genre:Rock', { headers })
  expect(genreRes.status).toBe(200)
  const genreBody = (await genreRes.json()) as any
  expect(genreBody.albums[0].id).toBe('alb-byGenre-Rock')
  const genreUrl = new URL(String(fetchImpl.mock.calls[0]?.[0]))
  expect(genreUrl.pathname).toMatch(/\/rest\/getAlbumList2$/)
  expect(genreUrl.searchParams.get('type')).toBe('byGenre')
  expect(genreUrl.searchParams.get('genre')).toBe('Rock')
  expect(genreUrl.searchParams.get('size')).toBe('12')
  expect(JSON.stringify(genreBody)).not.toContain('nds_test_key')

  fetchImpl.mockClear()
  for (const path of ['/api/moods/unknown', '/api/moods/genre:']) {
    const res = await app.request(path, { headers })
    expect(res.status, path).toBe(404)
    expect(await res.json(), path).toMatchObject({ error: { code: 'not_found' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('新增搜索/发现/心情接口未登录返回 401，未绑定返回 409', async () => {
  const { app } = await makeTestApp()
  const paths = [
    '/api/search?q=x',
    '/api/discover',
    '/api/moods',
    '/api/moods/foryou',
  ]
  for (const path of paths) {
    const res = await app.request(path)
    expect(res.status, path).toBe(401)
    expect(await res.json(), path).toMatchObject({ error: { code: 'unauthenticated' } })
  }

  const { cookie } = await login(app)
  for (const path of paths) {
    const res = await app.request(path, { headers: { cookie } })
    expect(res.status, path).toBe(409)
    expect(await res.json(), path).toMatchObject({ error: { code: 'navidrome_not_bound' } })
  }
})
