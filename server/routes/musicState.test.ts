import { expect, it, vi } from 'vitest'
import { bindTestNavidrome, login, makeTestApp } from '../test/helpers'

function ok(payload: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ 'subsonic-response': { status: 'ok', ...payload } }), {
    status: 200,
  })
}

it('star 按 type 映射上游参数并支持 unstar，成功后失效缓存', async () => {
  let searchCount = 0
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/search3')) {
      searchCount += 1
      return ok({ searchResult3: { song: [], album: [], artist: [] } })
    }
    if (url.pathname.endsWith('/rest/getPlaylists')) {
      return ok({ playlists: { playlist: [] } })
    }
    if (url.pathname.endsWith('/rest/star') || url.pathname.endsWith('/rest/unstar')) {
      return ok()
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie }

  // 先填充缓存
  const statsBefore = await app.request('/api/library/stats', { headers })
  expect(statsBefore.status).toBe(200)
  expect(searchCount).toBe(1)

  const album = await app.request('/api/star', {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'a1', type: 'album', starred: true }),
  })
  expect(album.status).toBe(200)
  expect(await album.json()).toEqual({ ok: true, starred: true })

  const albumCall = new URL(String(fetchImpl.mock.calls.at(-1)?.[0]))
  expect(albumCall.pathname).toMatch(/\/rest\/star$/)
  expect(albumCall.searchParams.get('albumId')).toBe('a1')
  expect(albumCall.searchParams.get('id')).toBeNull()

  // star 后缓存应失效，再取统计会重新拉取
  const statsAfter = await app.request('/api/library/stats', { headers })
  expect(statsAfter.status).toBe(200)
  expect(searchCount).toBe(2)

  const cases = [
    { type: 'song', starred: false, method: 'unstar', param: 'id' },
    { type: 'artist', starred: true, method: 'star', param: 'artistId' },
    { type: 'playlist', starred: false, method: 'unstar', param: 'playlistId' },
  ] as const
  for (const item of cases) {
    const res = await app.request('/api/star', {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'x1', type: item.type, starred: item.starred }),
    })
    expect(res.status, item.type).toBe(200)
    expect(await res.json()).toEqual({ ok: true, starred: item.starred })
    const call = new URL(String(fetchImpl.mock.calls.at(-1)?.[0]))
    expect(call.pathname).toMatch(new RegExp(`/rest/${item.method}$`))
    expect(call.searchParams.get(item.param)).toBe('x1')
    if (item.param !== 'id') expect(call.searchParams.get('id')).toBeNull()
  }

  expect(JSON.stringify(cases)).not.toContain('nds_test_key')
})

it('star 非法 body 返回 400 且不调用上游', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new Error('should not call upstream')
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie, 'content-type': 'application/json' }

  const bodies = [
    JSON.stringify({ id: 'x', type: 'bad', starred: true }),
    JSON.stringify({ id: '', type: 'song', starred: true }),
    JSON.stringify({ id: 'x', type: 'song', starred: 'yes' }),
    JSON.stringify({ type: 'song', starred: true }),
    JSON.stringify({ id: 'x', type: 'song' }),
    JSON.stringify(['x']),
    'not-json',
  ]
  for (const body of bodies) {
    const res = await app.request('/api/star', { method: 'PUT', headers, body })
    expect(res.status, body).toBe(400)
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('starred 映射 getStarred2 的 song/album/artist/playlist', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getStarred2')) {
      return ok({
        starred2: {
          song: [
            {
              id: 's1',
              title: '一',
              artist: '甲',
              artistId: 'ar1',
              album: '专',
              albumId: 'a1',
              duration: 10,
              starred: '2026-01-01',
            },
          ],
          album: [{ id: 'a1', name: '专', artist: '甲', songCount: 1, duration: 10 }],
          artist: [{ id: 'ar1', name: '甲', albumCount: 1 }],
          playlist: [{ id: 'p1', name: '列表', songCount: 1, duration: 10 }],
        },
      })
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/starred', { headers: { cookie } })
  expect(res.status).toBe(200)
  const body = (await res.json()) as any
  expect(body.tracks.map((t: { id: string }) => t.id)).toEqual(['s1'])
  expect(body.tracks[0]).toMatchObject({ starred: true, title: '一', artist: '甲' })
  expect(body.albums.map((a: { id: string }) => a.id)).toEqual(['a1'])
  expect(body.artists.map((a: { id: string }) => a.id)).toEqual(['ar1'])
  expect(body.playlists.map((p: { id: string }) => p.id)).toEqual(['p1'])
  expect(JSON.stringify(body)).not.toContain('nds_test_key')
})

it('starred 上游缺少 starred2 或数组时返回空数组', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/getStarred2')) {
      return ok({})
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const { app, config, db } = await makeTestApp({}, { fetchImpl })
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)

  const res = await app.request('/api/starred', { headers: { cookie } })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ tracks: [], albums: [], artists: [], playlists: [] })
})

it('scrobble 批量转发，默认 time/submission，超过 100 条返回 400', async () => {
  const fetchImpl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/rest/scrobble')) {
      return ok()
    }
    throw new Error('unexpected ' + url.pathname)
  })
  const deps = { fetchImpl, now: () => 1000 }
  const { app, config, db } = await makeTestApp({}, deps)
  bindTestNavidrome(db, config)
  const { cookie } = await login(app)
  const headers = { cookie, 'content-type': 'application/json' }

  const res = await app.request('/api/scrobble', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      submissions: [{ id: 't1' }, { id: 't2', time: 123, submission: false }],
    }),
  })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ ok: true, count: 2 })

  expect(fetchImpl).toHaveBeenCalledTimes(2)
  const first = new URL(String(fetchImpl.mock.calls[0]?.[0]))
  expect(first.pathname).toMatch(/\/rest\/scrobble$/)
  expect(first.searchParams.get('id')).toBe('t1')
  expect(first.searchParams.get('time')).toBe('1000')
  expect(first.searchParams.get('submission')).toBe('true')
  const second = new URL(String(fetchImpl.mock.calls[1]?.[0]))
  expect(second.searchParams.get('id')).toBe('t2')
  expect(second.searchParams.get('time')).toBe('123')
  expect(second.searchParams.get('submission')).toBe('false')

  const before = fetchImpl.mock.calls.length
  const tooMany = await app.request('/api/scrobble', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      submissions: Array.from({ length: 101 }, (_, index) => ({ id: `t${index}` })),
    }),
  })
  expect(tooMany.status).toBe(400)
  expect(await tooMany.json()).toMatchObject({ error: { code: 'invalid_request' } })
  expect(fetchImpl.mock.calls.length).toBe(before)

  const invalidBodies = [
    JSON.stringify({}),
    JSON.stringify({ submissions: [] }),
    JSON.stringify({ submissions: 'x' }),
    JSON.stringify({ submissions: [{ id: '' }] }),
    JSON.stringify({ submissions: [{ id: 'x', time: '123' }] }),
    JSON.stringify({ submissions: [{ id: 'x', time: null }] }),
    JSON.stringify({ submissions: [{ id: 'x', submission: 'true' }] }),
    JSON.stringify({ submissions: ['x'] }),
    'not-json',
  ]
  for (const body of invalidBodies) {
    const bad = await app.request('/api/scrobble', { method: 'POST', headers, body })
    expect(bad.status, body).toBe(400)
    expect(await bad.json()).toMatchObject({ error: { code: 'invalid_request' } })
  }
  expect(fetchImpl.mock.calls.length).toBe(before)
})

it('star / starred / scrobble 未登录返回 401，未绑定返回 409', async () => {
  const fetchImpl = vi.fn(async () => {
    throw new Error('should not call upstream')
  })
  const { app } = await makeTestApp({}, { fetchImpl })
  const jsonHeaders = { 'content-type': 'application/json' }

  const requests = [
    { path: '/api/star', init: { method: 'PUT', headers: jsonHeaders, body: JSON.stringify({ id: 'x', type: 'song', starred: true }) } },
    { path: '/api/starred', init: { method: 'GET', headers: jsonHeaders } },
    { path: '/api/scrobble', init: { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ submissions: [{ id: 'x' }] }) } },
  ] as const

  for (const request of requests) {
    const res = await app.request(request.path, request.init)
    expect(res.status, request.path).toBe(401)
    expect(await res.json()).toMatchObject({ error: { code: 'unauthenticated' } })
  }

  const { cookie } = await login(app)
  for (const request of requests) {
    const init = {
      ...request.init,
      headers: { ...request.init.headers, cookie },
    }
    const res = await app.request(request.path, init)
    expect(res.status, request.path).toBe(409)
    expect(await res.json()).toMatchObject({ error: { code: 'navidrome_not_bound' } })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})
