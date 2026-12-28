import { expect, it, vi } from 'vitest'
import { CatalogService } from './catalog'

const c = { username: 'u', apiKey: 'k' }

it('search3 空查询分页拉完三种实体，再拉 playlists', async () => {
  const request = vi.fn(async (method: string, params: Record<string, unknown>, _creds?: unknown) => {
    if (method === 'search3') {
      const songOffset = Number(params.songOffset ?? 0)
      const albumOffset = Number(params.albumOffset ?? 0)
      return {
        status: 'ok',
        searchResult3: {
          song: songOffset === 0 ? [{ id: 't1' }, { id: 't2' }] : songOffset === 2 ? [{ id: 't3' }] : [],
          album: albumOffset === 0 ? [{ id: 'al1' }] : [],
          artist: [{ id: 'ar1' }],
        },
      }
    }
    if (method === 'getPlaylists') return { status: 'ok', playlists: { playlist: [{ id: 'p1' }] } }
    throw new Error('unexpected ' + method)
  })
  const svc = new CatalogService({ client: { request } as any, pageSize: 2 })
  const snap = await svc.getLibrary(1, c)
  expect(snap.songs.map((s) => s.id)).toEqual(['t1', 't2', 't3'])
  expect(snap.albums.map((a) => a.id)).toEqual(['al1'])
  expect(snap.artists.map((a) => a.id)).toEqual(['ar1'])
  expect(snap.playlists.map((p) => p.id)).toEqual(['p1'])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
  expect(request.mock.calls[0][2]).toEqual(c)
})

it('同一用户 TTL 内复用缓存；不同用户/失效后重新拉取；并发共享 in-flight', async () => {
  let now = 0
  const request = vi.fn(async (method: string) => {
    if (method === 'search3') {
      return { status: 'ok', searchResult3: { song: [], album: [], artist: [] } }
    }
    return { status: 'ok', playlists: { playlist: [] } }
  })
  const svc = new CatalogService({ client: { request } as any, now: () => now })
  await Promise.all([svc.getLibrary(1, c), svc.getLibrary(1, c)])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(1)
  now = 61_000
  await svc.getLibrary(1, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
  await svc.getLibrary(2, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(3)
  svc.invalidate(1)
  await svc.getLibrary(1, c)
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(4)
})

it('请求失败后不留下 in-flight / 缓存，之后可重试', async () => {
  let shouldFail = true
  const request = vi.fn(async (method: string) => {
    if (method === 'search3') {
      if (shouldFail) {
        shouldFail = false
        throw new Error('boom')
      }
      return { status: 'ok', searchResult3: { song: [], album: [], artist: [] } }
    }
    return { status: 'ok', playlists: { playlist: [] } }
  })
  const svc = new CatalogService({ client: { request } as any })
  await expect(svc.getLibrary(1, c)).rejects.toThrow('boom')
  const snap = await svc.getLibrary(1, c)
  expect(snap.songs).toEqual([])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
})

it('默认每页 500，search3 使用空查询并分别推进各实体 offset', async () => {
  const request = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (method === 'search3') {
      const songOffset = Number(params.songOffset ?? 0)
      const albumOffset = Number(params.albumOffset ?? 0)
      const artistOffset = Number(params.artistOffset ?? 0)
      return {
        status: 'ok',
        searchResult3: {
          song:
            songOffset === 0
              ? Array.from({ length: 500 }, (_, i) => ({ id: `s${i}` }))
              : [],
          album: albumOffset === 0 ? [{ id: 'al1' }] : [],
          artist: artistOffset === 0 ? [{ id: 'ar1' }] : [],
        },
      }
    }
    return { status: 'ok', playlists: { playlist: [] } }
  })
  const svc = new CatalogService({ client: { request } as any })
  const snap = await svc.getLibrary(1, c)
  expect(snap.songs).toHaveLength(500)
  const searches = request.mock.calls.filter(([m]) => m === 'search3')
  expect(searches).toHaveLength(2)
  expect(searches[0][1]).toMatchObject({
    query: '',
    songCount: 500,
    songOffset: 0,
    albumCount: 500,
    albumOffset: 0,
    artistCount: 500,
    artistOffset: 0,
  })
  expect(searches[1][1]).toMatchObject({ query: '', songCount: 500, songOffset: 500 })
})

it('失效发生在拉取中时，旧结果不会写入缓存', async () => {
  let resolveFirst: (value: unknown) => void = () => {}
  let searches = 0
  const request = vi.fn((method: string) => {
    if (method === 'search3') {
      searches++
      if (searches === 1) {
        return new Promise((resolve) => {
          resolveFirst = resolve
        })
      }
      return Promise.resolve({ status: 'ok', searchResult3: { song: [], album: [], artist: [] } })
    }
    return Promise.resolve({ status: 'ok', playlists: { playlist: [] } })
  })
  const svc = new CatalogService({ client: { request } as any })
  const first = svc.getLibrary(1, c)
  svc.invalidate(1)
  resolveFirst({
    status: 'ok',
    searchResult3: { song: [{ id: 'old' }], album: [], artist: [] },
  })
  const oldSnap = await first
  expect(oldSnap.songs.map((s) => s.id)).toEqual(['old'])
  const fresh = await svc.getLibrary(1, c)
  expect(fresh.songs).toEqual([])
  expect(request.mock.calls.filter(([m]) => m === 'search3')).toHaveLength(2)
})

it('服务端一直返回满页时在最大页数内结束，不会死循环', async () => {
  const request = vi.fn(async (method: string) => {
    if (method === 'search3') {
      return { status: 'ok', searchResult3: { song: [{ id: 's' }], album: [], artist: [] } }
    }
    return { status: 'ok', playlists: { playlist: [] } }
  })
  const svc = new CatalogService({ client: { request } as any, pageSize: 1 })
  const snap = await svc.getLibrary(1, c)
  const searches = request.mock.calls.filter(([m]) => m === 'search3')
  expect(searches.length).toBeLessThanOrEqual(1000)
  expect(searches.length).toBeGreaterThan(1)
  expect(snap.songs.length).toBe(searches.length)
})
