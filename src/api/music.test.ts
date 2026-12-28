// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchAlbum,
  fetchAlbums,
  fetchArtist,
  fetchArtists,
  fetchDiscover,
  fetchLyrics,
  fetchMood,
  fetchMoods,
  fetchPlaylist,
  fetchPlaylists,
  fetchSongs,
  fetchStarred,
  fetchStats,
  fetchTrack,
  scrobble,
  searchMusic,
  setStar,
} from './music'

const ok = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const track = {
  id: 't1',
  title: '夜航',
  artist: '陈屿',
  album: '夜航',
  duration: 180,
  starred: false,
}

const album = {
  id: 'al1',
  title: '夜航',
  artist: '陈屿',
  songCount: 1,
  duration: 180,
  playCount: 0,
  starred: false,
}

const artist = {
  id: 'ar1',
  name: '陈屿',
  albumCount: 1,
  starred: false,
}

const playlist = {
  id: 'p1',
  title: '深夜电台',
  public: false,
  songCount: 1,
  duration: 180,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('music API', () => {
  it('searchMusic 编码查询并转发 AbortSignal', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      expect(url.pathname).toMatch(/\/api\/search$/)
      expect(url.searchParams.get('q')).toBe('陈屿')
      expect(url.searchParams.get('type')).toBe('all')
      expect(init?.signal).toBe(signal)
      return new Response(
        JSON.stringify({ query: '陈屿', tracks: [], albums: [], artists: [], playlists: [], total: 0 }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    await expect(searchMusic('陈屿', 'all', signal)).resolves.toMatchObject({
      query: '陈屿',
      total: 0,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('setStar / scrobble 使用 PUT / POST 与正确 body', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ ok: true, starred: true }))
      .mockResolvedValueOnce(ok({ ok: true, count: 1 }))
    vi.stubGlobal('fetch', fetchMock)

    await setStar('song', 't1', true)
    const starUrl = new URL(String(fetchMock.mock.calls[0][0]))
    expect(starUrl.pathname).toMatch(/\/api\/star$/)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'PUT',
      credentials: 'same-origin',
      body: JSON.stringify({ id: 't1', type: 'song', starred: true }),
    })

    await scrobble([{ id: 't1', time: 1700000000, submission: true }])
    const scrobbleUrl = new URL(String(fetchMock.mock.calls[1][0]))
    expect(scrobbleUrl.pathname).toMatch(/\/api\/scrobble$/)
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ submissions: [{ id: 't1', time: 1700000000, submission: true }] }),
    })
  })

  it('曲库列表与统计接口', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ songs: 3, albums: 2, artists: 1, playlists: 1 }))
      .mockResolvedValueOnce(ok({ songs: [track], total: 1, offset: 0, limit: 500 }))
      .mockResolvedValueOnce(ok({ albums: [album], offset: 0, limit: 500 }))
      .mockResolvedValueOnce(ok({ artists: [artist] }))
      .mockResolvedValueOnce(ok({ playlists: [playlist] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchStats()).resolves.toEqual({ songs: 3, albums: 2, artists: 1, playlists: 1 })
    await expect(fetchSongs({ limit: 500, offset: 0, sort: 'title', artistId: 'ar1' })).resolves.toMatchObject({
      songs: [track],
      total: 1,
    })
    await expect(fetchAlbums({ sort: 'alphabetical', limit: 500 })).resolves.toEqual({
      albums: [album],
      offset: 0,
      limit: 500,
    })
    await expect(fetchArtists()).resolves.toEqual([artist])
    await expect(fetchPlaylists()).resolves.toEqual([playlist])

    const songsUrl = new URL(String(fetchMock.mock.calls[1][0]))
    expect(songsUrl.pathname).toMatch(/\/api\/songs$/)
    expect(songsUrl.searchParams.get('limit')).toBe('500')
    expect(songsUrl.searchParams.get('offset')).toBe('0')
    expect(songsUrl.searchParams.get('sort')).toBe('title')
    expect(songsUrl.searchParams.get('artistId')).toBe('ar1')
    expect(songsUrl.searchParams.has('order')).toBe(false)

    const albumsUrl = new URL(String(fetchMock.mock.calls[2][0]))
    expect(albumsUrl.pathname).toMatch(/\/api\/albums$/)
    expect(albumsUrl.searchParams.get('sort')).toBe('alphabetical')
    expect(albumsUrl.searchParams.get('limit')).toBe('500')
    expect(albumsUrl.searchParams.has('offset')).toBe(false)

    expect(new URL(String(fetchMock.mock.calls[3][0])).pathname).toMatch(/\/api\/artists$/)
    expect(new URL(String(fetchMock.mock.calls[4][0])).pathname).toMatch(/\/api\/playlists$/)
  })

  it('详情、发现、情绪、歌词与收藏接口', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ album, songs: [track] }))
      .mockResolvedValueOnce(ok({ artist, albums: [album], songs: [track] }))
      .mockResolvedValueOnce(ok({ playlist, tracks: [track] }))
      .mockResolvedValueOnce(ok({ track }))
      .mockResolvedValueOnce(
        ok({
          newest: [album],
          frequent: [],
          recent: [],
          starred: [],
          random: [],
          genres: ['流行'],
        }),
      )
      .mockResolvedValueOnce(ok({ moods: [{ id: 'foryou', label: '为你推荐' }] }))
      .mockResolvedValueOnce(ok({ albums: [album] }))
      .mockResolvedValueOnce(ok({ synced: true, lines: [{ start: 1000, text: '夜航' }] }))
      .mockResolvedValueOnce(ok({ tracks: [track], albums: [album], artists: [artist], playlists: [playlist] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchAlbum('al 1')).resolves.toEqual({ album, songs: [track] })
    await expect(fetchArtist('ar 1')).resolves.toEqual({ artist, albums: [album], songs: [track] })
    await expect(fetchPlaylist('p 1')).resolves.toEqual({ playlist, tracks: [track] })
    await expect(fetchTrack('t 1')).resolves.toEqual(track)
    await expect(fetchDiscover()).resolves.toMatchObject({ newest: [album], genres: ['流行'] })
    await expect(fetchMoods()).resolves.toEqual([{ id: 'foryou', label: '为你推荐' }])
    await expect(fetchMood('genre:流行')).resolves.toEqual([album])
    await expect(fetchLyrics('t 1')).resolves.toEqual({
      synced: true,
      lines: [{ start: 1000, text: '夜航' }],
    })
    await expect(fetchStarred()).resolves.toEqual({
      tracks: [track],
      albums: [album],
      artists: [artist],
      playlists: [playlist],
    })

    const paths = fetchMock.mock.calls.map((call) => new URL(String(call[0])))
    expect(paths[0].pathname).toMatch(/\/api\/albums\/al%201$/)
    expect(paths[1].pathname).toMatch(/\/api\/artists\/ar%201$/)
    expect(paths[2].pathname).toMatch(/\/api\/playlists\/p%201$/)
    expect(paths[3].pathname).toMatch(/\/api\/tracks\/t%201$/)
    expect(paths[4].pathname).toMatch(/\/api\/discover$/)
    expect(paths[5].pathname).toMatch(/\/api\/moods$/)
    expect(paths[6].pathname).toMatch(/\/api\/moods\/genre%3A%E6%B5%81%E8%A1%8C$/)
    expect(paths[7].pathname).toMatch(/\/api\/tracks\/t%201\/lyrics$/)
    expect(paths[8].pathname).toMatch(/\/api\/starred$/)
  })
})
