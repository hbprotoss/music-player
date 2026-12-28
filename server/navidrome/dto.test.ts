import { expect, it } from 'vitest'
import {
  mapAlbum,
  mapAlbumDetail,
  mapAlbums,
  mapArtist,
  mapArtistDetail,
  mapArtists,
  mapPlaylist,
  mapPlaylistDetail,
  mapPlaylists,
  mapTrack,
  mapTracks,
  parseLyricsBySongId,
  sortAlbumTracks,
} from './dto'
import type { TrackDto } from './dto'

it('映射 Track，缺失字段安全回退，starred 转 boolean', () => {
  expect(mapTrack({ id: 't1', title: '歌', artist: '人', album: '专', duration: 123, suffix: 'flac', bitRate: 900, size: 12345, starred: '2026-01-01' })).toMatchObject({
    id: 't1', title: '歌', artist: '人', album: '专', duration: 123, suffix: 'flac', bitRate: 900, size: 12345, starred: true,
  })
  expect(mapTrack({ id: '', title: 'x' })).toBeNull()
  expect(mapTrack({ id: 't2' })).toMatchObject({ id: 't2', title: '', artist: '', album: '', duration: 0, starred: false })
})

it('映射 Album / Artist / Playlist 与详情排序', () => {
  expect(mapAlbum({ id: 'a1', name: '专辑', artist: '歌手', songCount: 3, duration: 300, year: 2025 })).toMatchObject({ id: 'a1', title: '专辑', artist: '歌手', songCount: 3, duration: 300, year: 2025, starred: false })
  expect(mapArtist({ id: 'ar1', name: '歌手', albumCount: 2 })).toMatchObject({ id: 'ar1', name: '歌手', albumCount: 2, starred: false })
  expect(mapPlaylist({ id: 'p1', name: '列表', public: true, songCount: 2, duration: 100 })).toMatchObject({ id: 'p1', title: '列表', public: true })
  const sorted = sortAlbumTracks([
    { id: 'b', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 2, starred: false },
    { id: 'a', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 1, starred: false },
    { id: 'c', title: '', artist: '', album: '', duration: 1, discNumber: 2, track: 1, starred: false },
  ] as any)
  expect(sorted.map((t) => t.id)).toEqual(['a', 'b', 'c'])
})

it('映射可选的封面、id、created、播放等信息', () => {
  expect(mapTrack({
    id: 't1',
    title: '歌',
    artist: '人',
    artistId: 'ar1',
    album: '专',
    albumId: 'al1',
    coverArt: 'cover-1',
    duration: 10,
    track: 2,
    discNumber: 1,
    year: 2020,
    genre: 'Rock',
    suffix: 'mp3',
    bitRate: 320,
    size: 100,
    contentType: 'audio/mpeg',
    playCount: 5,
    starred: null,
    created: 1700000000,
  })).toEqual({
    id: 't1',
    title: '歌',
    artist: '人',
    artistId: 'ar1',
    album: '专',
    albumId: 'al1',
    coverArt: 'cover-1',
    duration: 10,
    track: 2,
    discNumber: 1,
    year: 2020,
    genre: 'Rock',
    suffix: 'mp3',
    bitRate: 320,
    size: 100,
    contentType: 'audio/mpeg',
    playCount: 5,
    starred: false,
    created: '1700000000',
  })
  expect(mapAlbum({
    id: 'a1',
    name: '专辑',
    artist: '歌手',
    artistId: 'ar1',
    year: 2021,
    coverArt: 'cover-a',
    songCount: 3,
    duration: 300,
    playCount: 4,
    starred: '2026-01-01',
    created: '2025-01-01T00:00:00Z',
    genre: 'Pop',
  })).toEqual({
    id: 'a1',
    title: '专辑',
    artist: '歌手',
    artistId: 'ar1',
    year: 2021,
    coverArt: 'cover-a',
    songCount: 3,
    duration: 300,
    playCount: 4,
    starred: true,
    created: '2025-01-01T00:00:00Z',
    genre: 'Pop',
  })
  expect(mapArtist({
    id: 'ar1',
    name: '歌手',
    albumCount: 2,
    coverArt: 'cover-ar',
    artistImageUrl: 'https://img/ar.jpg',
    starred: 'yes',
  })).toEqual({
    id: 'ar1',
    name: '歌手',
    albumCount: 2,
    coverArt: 'cover-ar',
    imageUrl: 'https://img/ar.jpg',
    starred: true,
  })
  expect(mapPlaylist({
    id: 'p1',
    name: '列表',
    comment: '备注',
    owner: 'me',
    public: true,
    songCount: 2,
    duration: 100,
    changed: 1700000000,
    coverArt: 'cover-p',
  })).toEqual({
    id: 'p1',
    title: '列表',
    comment: '备注',
    owner: 'me',
    public: true,
    songCount: 2,
    duration: 100,
    changed: '1700000000',
    coverArt: 'cover-p',
  })
})

it('无效或畸形输入返回 null / 空列表，不抛错', () => {
  expect(mapTrack(null)).toBeNull()
  expect(mapTrack(undefined)).toBeNull()
  expect(mapTrack('x')).toBeNull()
  expect(mapTrack([])).toBeNull()
  expect(mapTrack({ id: 123 })).toBeNull()
  expect(mapAlbum({})).toBeNull()
  expect(mapArtist({ id: '' })).toBeNull()
  expect(mapPlaylist(42)).toBeNull()
  expect(mapTracks('bad')).toEqual([])
  expect(mapTracks([{ id: 't1' }, null, {}, 'x', { id: 't2' }]).map((t) => t.id)).toEqual(['t1', 't2'])
  expect(mapAlbums([{ id: 'a1' }, null]).map((a) => a.id)).toEqual(['a1'])
  expect(mapArtists([{ id: 'ar1' }, null]).map((a) => a.id)).toEqual(['ar1'])
  expect(mapPlaylists([{ id: 'p1' }, null]).map((p) => p.id)).toEqual(['p1'])
})

it('缺失或非法数字字段安全回退', () => {
  expect(mapTrack({ id: 't1', duration: 'NaN', bitRate: Infinity, track: null, year: '2020' })).toMatchObject({
    id: 't1',
    duration: 0,
  })
  expect(mapAlbum({ id: 'a1', songCount: 'x', duration: -1 })).toMatchObject({ songCount: 0, duration: 0 })
  expect(mapArtist({ id: 'ar1', albumCount: null })).toMatchObject({ albumCount: 0 })
  expect(mapPlaylist({ id: 'p1', songCount: NaN, duration: '50' })).toMatchObject({ songCount: 0, duration: 50, public: false })
})

it('sortAlbumTracks 使用缺失默认值、保持稳定且不修改原数组', () => {
  const tracks: TrackDto[] = [
    { id: 'x2', title: '', artist: '', album: '', duration: 1, track: 2, starred: false },
    { id: 'x1', title: '', artist: '', album: '', duration: 1, track: 1, starred: false },
    { id: 'tie-a', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 1, starred: false },
    { id: 'tie-b', title: '', artist: '', album: '', duration: 1, discNumber: 1, track: 1, starred: false },
    { id: 'zero', title: '', artist: '', album: '', duration: 1, starred: false },
  ]
  const snapshot = tracks.map((t) => t.id)
  const sorted = sortAlbumTracks(tracks)
  expect(sorted.map((t) => t.id)).toEqual(['zero', 'x1', 'x2', 'tie-a', 'tie-b'])
  expect(tracks.map((t) => t.id)).toEqual(snapshot)
})

it('mapAlbumDetail 映射 song 数组并排序', () => {
  const detail = mapAlbumDetail({
    id: 'a1',
    name: '专辑',
    artist: '歌手',
    song: [
      { id: 's2', title: '二', artist: '歌手', album: '专辑', duration: 2, discNumber: 1, track: 2 },
      { id: '', title: '无效' },
      { id: 's1', title: '一', artist: '歌手', album: '专辑', duration: 1, discNumber: 1, track: 1 },
    ],
  })
  expect(detail?.album).toMatchObject({ id: 'a1', title: '专辑', songCount: 0, duration: 0, playCount: 0, starred: false })
  expect(detail?.songs.map((s) => s.id)).toEqual(['s1', 's2'])
  expect(mapAlbumDetail({})).toBeNull()
  expect(mapAlbumDetail({ id: 'a1' })?.songs).toEqual([])
})

it('mapArtistDetail 映射 album 数组', () => {
  const detail = mapArtistDetail({
    id: 'ar1',
    name: '歌手',
    albumCount: 2,
    album: [
      { id: 'a1', name: '一', artist: '歌手' },
      null,
      { id: 'a2', name: '二', artist: '歌手' },
    ],
  })
  expect(detail?.artist).toMatchObject({ id: 'ar1', name: '歌手', albumCount: 2, starred: false })
  expect(detail?.albums.map((a) => a.id)).toEqual(['a1', 'a2'])
  expect(mapArtistDetail(null)).toBeNull()
})

it('mapPlaylistDetail 映射 entry 数组', () => {
  const detail = mapPlaylistDetail({
    id: 'p1',
    name: '列表',
    songCount: 2,
    entry: [
      { id: 't1', title: '一', duration: 10 },
      { id: '' },
      { id: 't2', title: '二', duration: 20 },
    ],
  })
  expect(detail?.playlist).toMatchObject({ id: 'p1', title: '列表', public: false, songCount: 2, duration: 0 })
  expect(detail?.tracks.map((t) => t.id)).toEqual(['t1', 't2'])
  expect(mapPlaylistDetail(undefined)).toBeNull()
})

it('parseLyricsBySongId 将毫秒时间轴转换为秒并保留缺失字段', () => {
  const parsed = parseLyricsBySongId({
    lyricsList: {
      structuredLyrics: [
        {
          synced: true,
          line: [
            { start: 500, end: 1750, value: '第一句', translation: 'one' },
            { start: 2000, value: '第二句' },
            { value: '无时间轴' },
            { start: Number.NaN, end: Infinity, value: '非法时间' },
            { start: 3000, value: '双语的原文\n译文' },
            { start: 4000, value: '已有明确译文\n保留换行', translation: 'explicit' },
          ],
        },
      ],
    },
  })
  expect(parsed).toEqual({
    synced: true,
    lines: [
      { start: 0.5, end: 1.75, text: '第一句', translation: 'one' },
      { start: 2, text: '第二句' },
      { text: '无时间轴' },
      { text: '非法时间' },
      { start: 3, text: '双语的原文', translation: '译文' },
      { start: 4, text: '已有明确译文\n保留换行', translation: 'explicit' },
    ],
  })
  expect(parseLyricsBySongId(null)).toBeNull()
})
