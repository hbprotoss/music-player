// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Album, Artist, Playlist, Track } from '@/api/music'

vi.mock('@/api/music', () => ({
  fetchStats: vi.fn(),
  fetchSongs: vi.fn(),
  fetchAlbums: vi.fn(),
  fetchArtists: vi.fn(),
  fetchPlaylists: vi.fn(),
  fetchAlbum: vi.fn(),
  fetchArtist: vi.fn(),
  fetchPlaylist: vi.fn(),
  searchMusic: vi.fn(),
  fetchMoods: vi.fn(),
  fetchMood: vi.fn(),
  fetchDiscover: vi.fn(),
}))

const track = (id: string, title = `曲目 ${id}`): Track => ({
  id,
  title,
  artist: '陈屿',
  album: '夜航',
  duration: 180,
  starred: false,
})

const album = (id: string, title = `专辑 ${id}`): Album => ({
  id,
  title,
  artist: '陈屿',
  songCount: 1,
  duration: 180,
  playCount: 0,
  starred: false,
})

const artist = (id: string, name = `歌手 ${id}`): Artist => ({
  id,
  name,
  albumCount: 1,
  starred: false,
})

const playlist = (id: string, title = `歌单 ${id}`): Playlist => ({
  id,
  title,
  public: false,
  songCount: 1,
  duration: 180,
})

async function setup() {
  const catalog = await import('./catalog')
  const music = vi.mocked(await import('@/api/music'))
  const { ApiError } = await import('@/api/client')
  return { catalog, music, ApiError }
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})

describe('catalog store', () => {
  it('loadLibrary 分页拉完歌曲与专辑并缓存映射', async () => {
    const { catalog, music } = await setup()
    music.fetchStats.mockResolvedValue({ songs: 3, albums: 2, artists: 1, playlists: 1 })
    music.fetchSongs.mockImplementation(async (params = {}) => {
      const offset = params.offset ?? 0
      if (offset === 0) {
        return { songs: [track('t1'), track('t2')], total: 3, offset: 0, limit: 500 }
      }
      return { songs: [track('t3')], total: 3, offset, limit: 500 }
    })
    music.fetchAlbums.mockResolvedValue({
      albums: [album('al1'), album('al2')],
      offset: 0,
      limit: 500,
    })
    music.fetchArtists.mockResolvedValue([artist('ar1')])
    music.fetchPlaylists.mockResolvedValue([playlist('p1')])

    await catalog.loadLibrary(true)

    expect(catalog.catalogState.library.songs.map((s) => s.id)).toEqual(['t1', 't2', 't3'])
    expect(catalog.trackById('t3')?.title).toBeTruthy()
    expect(catalog.catalogState.library.albums.map((a) => a.id)).toEqual(['al1', 'al2'])
    expect(catalog.albumById('al2')?.title).toBeTruthy()
    expect(catalog.artistById('ar1')?.name).toBeTruthy()
    expect(catalog.playlistById('p1')?.title).toBeTruthy()
    expect(catalog.catalogState.library.stats).toMatchObject({ songs: 3, albums: 2 })
    expect(catalog.catalogState.library.loaded).toBe(true)
    expect(catalog.catalogState.library.loading).toBe(false)
    expect(music.fetchSongs).toHaveBeenCalledTimes(2)
    expect(music.fetchSongs).toHaveBeenLastCalledWith({ offset: 2, limit: 500 })
    expect(music.fetchAlbums).toHaveBeenCalledWith({
      sort: 'alphabetical',
      offset: 0,
      limit: 500,
    })
  })

  it('并发 loadLibrary 共享请求；搜索缓存结果；详情缓存曲目', async () => {
    const { catalog, music } = await setup()
    music.fetchStats.mockResolvedValue({ songs: 1, albums: 1, artists: 1, playlists: 1 })
    music.fetchSongs.mockResolvedValue({
      songs: [track('s1')],
      total: 1,
      offset: 0,
      limit: 500,
    })
    music.fetchAlbums.mockResolvedValue({ albums: [album('al1')], offset: 0, limit: 500 })
    music.fetchArtists.mockResolvedValue([artist('ar1')])
    music.fetchPlaylists.mockResolvedValue([playlist('pl1')])

    await Promise.all([catalog.loadLibrary(true), catalog.loadLibrary(true)])
    expect(music.fetchStats).toHaveBeenCalledTimes(1)

    const controller = new AbortController()
    music.searchMusic.mockResolvedValue({
      query: '夜',
      tracks: [track('t9')],
      albums: [album('al9')],
      artists: [artist('ar9')],
      playlists: [playlist('pl9')],
      total: 4,
    })
    const result = await catalog.searchLibrary('夜', 'all', controller.signal)
    expect(music.searchMusic).toHaveBeenCalledWith('夜', 'all', controller.signal)
    expect(result.tracks[0].id).toBe('t9')
    expect(catalog.trackById('t9')?.id).toBe('t9')
    expect(catalog.albumById('al9')?.id).toBe('al9')
    expect(catalog.artistById('ar9')?.id).toBe('ar9')
    expect(catalog.playlistById('pl9')?.id).toBe('pl9')

    music.fetchAlbum.mockResolvedValue({
      album: album('al1', '专辑一'),
      songs: [track('t5')],
    })
    const detail = await catalog.loadAlbumDetail('al1')
    expect(detail.songs[0].id).toBe('t5')
    expect(catalog.trackById('t5')?.id).toBe('t5')
    expect(catalog.albumById('al1')?.title).toBe('专辑一')

    music.fetchPlaylist.mockResolvedValue({
      playlist: playlist('pl2', '歌单二'),
      tracks: [track('t7')],
    })
    await catalog.loadPlaylistDetail('pl2')
    expect(catalog.trackById('t7')?.id).toBe('t7')
    expect(catalog.playlistById('pl2')?.title).toBe('歌单二')

    music.fetchArtist.mockResolvedValue({
      artist: artist('ar2', '歌手二'),
      albums: [album('al3')],
      songs: [track('t8')],
    })
    await catalog.loadArtistDetail('ar2')
    expect(catalog.artistById('ar2')?.name).toBe('歌手二')
    expect(catalog.albumById('al3')?.id).toBe('al3')
    expect(catalog.trackById('t8')?.id).toBe('t8')
  })

  it('loadLibrary 失败时写入中文错误并允许重试', async () => {
    const { catalog, music, ApiError } = await setup()
    music.fetchStats.mockRejectedValue(new ApiError(502, 'upstream_error', '曲库服务暂不可用'))
    music.fetchSongs.mockResolvedValue({ songs: [], total: 0, offset: 0, limit: 500 })
    music.fetchAlbums.mockResolvedValue({ albums: [], offset: 0, limit: 500 })
    music.fetchArtists.mockResolvedValue([])
    music.fetchPlaylists.mockResolvedValue([])

    await expect(catalog.loadLibrary(true)).rejects.toThrow('曲库服务暂不可用')
    expect(catalog.catalogState.library.error).toBe('曲库服务暂不可用')
    expect(catalog.catalogState.library.loading).toBe(false)
    expect(catalog.catalogState.library.loaded).toBe(false)

    music.fetchStats.mockRejectedValue(new Error('network'))
    await expect(catalog.loadLibrary(true)).rejects.toThrow('network')
    expect(catalog.catalogState.library.error).toBe('无法加载音乐库')

    music.fetchStats.mockResolvedValue({ songs: 0, albums: 0, artists: 0, playlists: 0 })
    await catalog.loadLibrary()
    expect(catalog.catalogState.library.error).toBe('')
    expect(catalog.catalogState.library.loaded).toBe(true)
  })

  it('loadMoods / loadDiscover / loadStats 缓存去重，loadMood 缓存专辑', async () => {
    const { catalog, music } = await setup()
    music.fetchMoods.mockResolvedValue([{ id: 'foryou', label: '为你推荐' }])
    music.fetchMood.mockResolvedValue([album('m1')])
    music.fetchDiscover.mockResolvedValue({
      newest: [],
      frequent: [],
      recent: [],
      starred: [],
      random: [album('d1')],
      genres: ['流行'],
    })
    music.fetchStats.mockResolvedValue({ songs: 10, albums: 5, artists: 2, playlists: 1 })

    const moods = await catalog.loadMoods()
    expect(moods).toEqual([{ id: 'foryou', label: '为你推荐' }])
    expect(catalog.catalogState.moods).toEqual(moods)
    await catalog.loadMoods()
    expect(music.fetchMoods).toHaveBeenCalledTimes(1)
    await catalog.loadMoods(true)
    expect(music.fetchMoods).toHaveBeenCalledTimes(2)

    const moodAlbums = await catalog.loadMood('foryou')
    expect(music.fetchMood).toHaveBeenCalledWith('foryou')
    expect(moodAlbums[0].id).toBe('m1')
    expect(catalog.albumById('m1')?.title).toBeTruthy()

    const discover = await catalog.loadDiscover()
    expect(catalog.catalogState.discover).toEqual(discover)
    await catalog.loadDiscover()
    expect(music.fetchDiscover).toHaveBeenCalledTimes(1)
    await catalog.loadDiscover(true)
    expect(music.fetchDiscover).toHaveBeenCalledTimes(2)

    const stats = await catalog.loadStats()
    expect(stats.songs).toBe(10)
    expect(catalog.catalogState.library.stats).toEqual(stats)
    await catalog.loadStats()
    expect(music.fetchStats).toHaveBeenCalledTimes(1)
    await catalog.loadStats(true)
    expect(music.fetchStats).toHaveBeenCalledTimes(2)
  })
})
