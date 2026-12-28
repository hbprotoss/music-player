import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

function ok(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', ...payload } }), {
    status: 200,
  })
}

function failed(code: number, message = 'failed'): Response {
  return new Response(
    JSON.stringify({ 'subsonic-response': { status: 'failed', error: { code, message } } }),
    { status: 200 },
  )
}

it('album 详情映射 song 并按 disc/track 排序', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getAlbum')) {
      expect(url.searchParams.get('id')).toBe('a1')
      return ok({
        album: {
          id: 'a1',
          name: '夜海',
          artist: '陈屿',
          artistId: 'ar1',
          songCount: 2,
          duration: 300,
          song: [
            { id: 's2', title: '第二首', artist: '陈屿', album: '夜海', discNumber: 1, track: 2, duration: 120 },
            { id: 's1', title: '第一首', artist: '陈屿', album: '夜海', discNumber: 1, track: 1, duration: 180 },
          ],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/albums/a1', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.album).toMatchObject({ id: 'a1', title: '夜海', artist: '陈屿', songCount: 2 })
  expect(body.songs.map((s: { id: string }) => s.id)).toEqual(['s1', 's2'])
  expect(JSON.stringify(body)).not.toContain('nds_test_key')
})

it('artist 详情返回 albums，并用缓存快照聚合该歌手歌曲', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getArtist')) {
      expect(url.searchParams.get('id')).toBe('ar1')
      return ok({
        artist: {
          id: 'ar1',
          name: '陈屿',
          albumCount: 1,
          album: [{ id: 'a1', name: '夜海', artist: '陈屿', artistId: 'ar1', songCount: 2 }],
        },
      })
    }
    if (url.pathname.endsWith('/rest/search3')) {
      return ok({
        searchResult3: {
          song: [
            { id: 's1', title: '一', artist: '陈屿', artistId: 'ar1', album: '夜海' },
            { id: 's2', title: '二', artist: '其他', artistId: 'ar2', album: '别的' },
            { id: 's3', title: '三', artist: '陈屿', artistId: 'ar1', album: '夜海' },
          ],
          album: [],
          artist: [],
        },
      })
    }
    if (url.pathname.endsWith('/rest/getPlaylists')) {
      return ok({ playlists: { playlist: [] } })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/artists/ar1', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.artist).toMatchObject({ id: 'ar1', name: '陈屿' })
  expect(body.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(body.songs.map((s: { id: string }) => s.id)).toEqual(['s1', 's3'])
  expect(JSON.stringify(body)).not.toContain('nds_test_key')
})

it('playlist 详情映射 entry 数组', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getPlaylist')) {
      expect(url.searchParams.get('id')).toBe('p1')
      return ok({
        playlist: {
          id: 'p1',
          name: '夜海歌单',
          owner: '陈屿',
          public: true,
          songCount: 2,
          duration: 30,
          entry: [
            { id: 's1', title: '一', artist: '陈屿', album: '夜海', duration: 10 },
            { id: 's2', title: '二', artist: '陈屿', album: '夜海', duration: 20 },
          ],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/playlists/p1', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.playlist).toMatchObject({ id: 'p1', title: '夜海歌单', public: true })
  expect(body.tracks.map((t: { id: string }) => t.id)).toEqual(['s1', 's2'])
  expect(JSON.stringify(body)).not.toContain('nds_test_key')
})

it('lyrics 优先 getLyricsBySongId，解析 start 与 translation', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getLyricsBySongId')) {
      expect(url.searchParams.get('id')).toBe('t1')
      return ok({
        lyricsList: {
          structuredLyrics: [
            {
              synced: true,
              line: [
                { start: 500, value: '第一句', translation: 'one' },
                { start: 2000, value: '第二句' },
              ],
            },
          ],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/tracks/t1/lyrics', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.synced).toBe(true)
  expect(body.lines[0]).toEqual({ start: 0.5, text: '第一句', translation: 'one' })
  expect(body.lines[1]).toEqual({ start: 2, text: '第二句' })
})

it('无同步歌词时回退 getLyrics，最终无歌词返回空数组', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getLyricsBySongId')) {
      return ok({ lyricsList: { structuredLyrics: [] } })
    }
    if (url.pathname.endsWith('/rest/getSong')) {
      expect(url.searchParams.get('id')).toBe('t1')
      return ok({ song: { id: 't1', title: '夜海', artist: '陈屿' } })
    }
    if (url.pathname.endsWith('/rest/getLyrics')) {
      expect(url.searchParams.get('artist')).toBe('陈屿')
      expect(url.searchParams.get('title')).toBe('夜海')
      return ok({ lyrics: { value: 'a\n\nb' } })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  const res = await app.request('/api/tracks/t1/lyrics', { headers })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ synced: false, lines: [{ text: 'a' }, { text: 'b' }] })

  fetchImpl.mockClear()
  const emptyFetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getLyricsBySongId')) {
      return ok({ lyricsList: { structuredLyrics: [] } })
    }
    if (url.pathname.endsWith('/rest/getSong')) {
      return ok({ song: { id: 't1', title: '夜海', artist: '陈屿' } })
    }
    if (url.pathname.endsWith('/rest/getLyrics')) {
      return ok({ lyrics: { value: '   \n\n' } })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const second = await makeTestApp({}, { fetchImpl: emptyFetchImpl })
  bindTestNavidrome(second.db, second.config)
  const secondLogin = await login(second.app)
  const emptyRes = await second.app.request('/api/tracks/t1/lyrics', {
    headers: { cookie: secondLogin.cookie },
  })
  expect(emptyRes.status).toBe(200)
  expect(await emptyRes.json()).toEqual({ synced: false, lines: [] })
  expect(emptyFetchImpl).toHaveBeenCalled()
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('getLyrics 上游 code 70 视为无歌词返回空态，其他错误继续映射', async () => {
  const lyricsFetch = (code: number) =>
    vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/rest/getLyricsBySongId')) {
        return ok({ lyricsList: { structuredLyrics: [] } })
      }
      if (url.pathname.endsWith('/rest/getSong')) {
        return ok({ song: { id: 't1', title: '夜海', artist: '陈屿' } })
      }
      if (url.pathname.endsWith('/rest/getLyrics')) return failed(code)
      throw new Error('unexpected ' + url.pathname)
    })

  const noLyrics = await makeTestApp({}, { fetchImpl: lyricsFetch(70) })
  bindTestNavidrome(noLyrics.db, noLyrics.config)
  const l1 = await login(noLyrics.app)
  const res70 = await noLyrics.app.request('/api/tracks/t1/lyrics', { headers: { cookie: l1.cookie } })
  expect(res70.status).toBe(200)
  expect(await res70.json()).toEqual({ synced: false, lines: [] })

  const otherError = await makeTestApp({}, { fetchImpl: lyricsFetch(0) })
  bindTestNavidrome(otherError.db, otherError.config)
  const l2 = await login(otherError.app)
  const res0 = await otherError.app.request('/api/tracks/t1/lyrics', { headers: { cookie: l2.cookie } })
  expect(res0.status).toBeGreaterThanOrEqual(400)
  expect(await res0.json()).toMatchObject({ error: { code: expect.any(String), message: expect.any(String) } })
})

it('详情与歌词接口未登录返回 401，未绑定返回 409', async () => {
  const { app } = await makeTestApp()
  const paths = [
    '/api/albums/a1',
    '/api/artists/ar1',
    '/api/playlists/p1',
    '/api/tracks/t1/lyrics',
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

it('详情缺失资源时返回 404 not_found', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (
      url.pathname.endsWith('/rest/getAlbum') ||
      url.pathname.endsWith('/rest/getArtist') ||
      url.pathname.endsWith('/rest/getPlaylist')
    ) {
      return ok({})
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  for (const path of ['/api/albums/missing', '/api/artists/missing', '/api/playlists/missing']) {
    const res = await app.request(path, { headers: { cookie } })
    expect(res.status, path).toBe(404)
    expect(await res.json(), path).toMatchObject({ error: { code: 'not_found' } })
  }
})
