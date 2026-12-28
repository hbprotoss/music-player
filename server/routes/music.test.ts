import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

function catalogFetchImpl() {
  return vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/search3')) {
      return new Response(
        JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            searchResult3: {
              song: [
                {
                  id: 't1',
                  title: 'B',
                  artist: '甲',
                  artistId: 'ar1',
                  album: 'A1',
                  duration: 10,
                  created: '2026-01-02',
                  starred: true,
                },
                {
                  id: 't2',
                  title: 'A',
                  artist: '乙',
                  artistId: 'ar2',
                  album: 'A2',
                  duration: 30,
                  created: '2026-01-01',
                },
              ],
              album: [{ id: 'a1', name: 'A1', artist: '甲', songCount: 1, duration: 10 }],
              artist: [
                { id: 'ar1', name: '甲', albumCount: 1 },
                { id: 'ar2', name: '乙', albumCount: 1 },
              ],
            },
          },
        }),
        { status: 200 },
      )
    }
    if (url.pathname.endsWith('/rest/getPlaylists')) {
      return new Response(
        JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            playlists: { playlist: [{ id: 'p1', name: '列表', songCount: 1, duration: 10 }] },
          },
        }),
        { status: 200 },
      )
    }
    if (url.pathname.endsWith('/rest/getSong')) {
      return new Response(
        JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            song: { id: 't1', title: 'B', artist: '甲', album: 'A1', duration: 10 },
          },
        }),
        { status: 200 },
      )
    }
    throw new Error('unexpected ' + url.pathname)
  })
}

it('未绑定 Navidrome 的用户访问音乐接口返回 409 navidrome_not_bound', async () => {
  const { app } = await makeTestApp()
  const { cookie } = await login(app)
  const res = await app.request('/api/library/stats', { headers: { cookie } })
  expect(res.status).toBe(409)
  expect(await res.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
})

it('未登录访问音乐接口返回 401', async () => {
  const { app } = await makeTestApp()
  for (const path of [
    '/api/library/stats',
    '/api/songs',
    '/api/albums',
    '/api/artists',
    '/api/playlists',
    '/api/tracks/t1',
  ]) {
    const res = await app.request(path)
    expect(res.status, path).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'unauthenticated' } })
  }
})

it('stats / songs / artists / playlists 从缓存快照返回，songs 支持排序过滤分页', async () => {
  const fetchImpl = catalogFetchImpl()
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const stats = (await (await app.request('/api/library/stats', { headers })).json()) as any
  expect(stats).toEqual({ songs: 2, albums: 1, artists: 2, playlists: 1 })

  const songs = (await (
    await app.request('/api/songs?sort=title&order=asc&limit=1&offset=0', { headers })
  ).json()) as any
  expect(songs).toMatchObject({ total: 2, offset: 0, limit: 1 })
  expect(songs.songs.map((s: { id: string }) => s.id)).toEqual(['t2'])

  const recent = (await (await app.request('/api/songs', { headers })).json()) as any
  expect(recent).toMatchObject({ total: 2, offset: 0, limit: 50 })
  expect(recent.songs.map((s: { id: string }) => s.id)).toEqual(['t1', 't2'])

  const byDuration = (await (
    await app.request('/api/songs?sort=duration&order=desc', { headers })
  ).json()) as any
  expect(byDuration.songs.map((s: { id: string }) => s.id)).toEqual(['t2', 't1'])

  const filtered = (await (await app.request('/api/songs?artistId=ar1', { headers })).json()) as any
  expect(filtered.songs.map((s: { id: string }) => s.id)).toEqual(['t1'])
  expect(filtered.total).toBe(1)

  const artists = (await (await app.request('/api/artists', { headers })).json()) as any
  expect(artists.artists.map((a: { id: string }) => a.id)).toEqual(['ar1', 'ar2'])

  const playlists = (await (await app.request('/api/playlists', { headers })).json()) as any
  expect(playlists.playlists.map((p: { id: string }) => p.id)).toEqual(['p1'])

  const track = (await (await app.request('/api/tracks/t1', { headers })).json()) as any
  expect(track.track.id).toBe('t1')

  expect(JSON.stringify({ stats, songs, recent, byDuration, filtered, artists, playlists, track })).not.toContain(
    'nds_test_key',
  )
})

it('albums 调用 getAlbumList2 并按 sort 映射 type、size、offset', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getAlbumList2')) {
      return new Response(
        JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            albumList2: {
              album: [{ id: 'a1', name: 'A1', artist: '甲', songCount: 1, duration: 10 }],
            },
          },
        }),
        { status: 200 },
      )
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const res = await app.request('/api/albums?sort=frequent&limit=5&offset=10', { headers })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.offset).toBe(10)
  expect(body.limit).toBe(5)
  expect(body.albums[0].id).toBe('a1')
  expect(JSON.stringify(body)).not.toContain('nds_test_key')

  const firstUrl = new URL(String(fetchImpl.mock.calls[0]?.[0]))
  expect(firstUrl.searchParams.get('type')).toBe('frequent')
  expect(firstUrl.searchParams.get('size')).toBe('5')
  expect(firstUrl.searchParams.get('offset')).toBe('10')
  expect(firstUrl.searchParams.get('u')).toBe('admin')
  expect(firstUrl.searchParams.get('apiKey')).toBe('nds_test_key')

  const alpha = await app.request('/api/albums?sort=alphabetical', { headers })
  expect(alpha.status).toBe(200)
  const secondUrl = new URL(String(fetchImpl.mock.calls[1]?.[0]))
  expect(secondUrl.searchParams.get('type')).toBe('alphabeticalByName')
  expect(secondUrl.searchParams.get('size')).toBe('50')
  expect(secondUrl.searchParams.get('offset')).toBe('0')
})

it('非法 sort / order / limit / offset 返回 400 invalid_request', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new Error('should not call upstream')
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  for (const path of [
    '/api/songs?sort=bad',
    '/api/songs?order=sideways',
    '/api/songs?limit=0',
    '/api/songs?limit=501',
    '/api/songs?limit=abc',
    '/api/songs?offset=-1',
    '/api/songs?offset=abc',
    '/api/songs?offset=1000000001',
    '/api/albums?sort=bad',
    '/api/albums?limit=999',
    '/api/albums?offset=-5',
  ]) {
    const res = await app.request(path, { headers })
    expect(res.status, path).toBe(400)
    expect(await res.json(), path).toMatchObject({ error: { code: 'invalid_request' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('tracks/:id 缺失返回 404 not_found，上游错误映射为 Navidrome 错误且不返回 401', async () => {
  let mode: 'missing' | 'auth' | 'unreachable' = 'missing'
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getSong')) {
      if (mode === 'missing') {
        return new Response(
          JSON.stringify({ 'subsonic-response': { status: 'ok' } }),
          { status: 200 },
        )
      }
      if (mode === 'auth') {
        return new Response(
          JSON.stringify({
            'subsonic-response': {
              status: 'failed',
              error: { code: 40, message: 'Wrong username or password' },
            },
          }),
          { status: 200 },
        )
      }
      throw new Error('network down')
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const missing = await app.request('/api/tracks/none', { headers })
  expect(missing.status).toBe(404)
  expect(await missing.json()).toMatchObject({ error: { code: 'not_found' } })

  mode = 'auth'
  const authFailed = await app.request('/api/tracks/t1', { headers })
  expect(authFailed.status).toBe(502)
  expect(await authFailed.json()).toMatchObject({ error: { code: 'navidrome_auth_failed' } })

  mode = 'unreachable'
  const unreachable = await app.request('/api/tracks/t1', { headers })
  expect(unreachable.status).toBe(502)
  expect(await unreachable.json()).toMatchObject({ error: { code: 'navidrome_unreachable' } })
})

it('音乐路由挂载后 /api/auth/login 与 /api/me 仍可用', async () => {
  const { app } = await makeTestApp()
  const { cookie, res } = await login(app)
  expect(res.status).toBe(200)
  expect(cookie).toContain('session=')
  const me = await app.request('/api/me', { headers: { cookie } })
  expect(me.status).toBe(200)
})
