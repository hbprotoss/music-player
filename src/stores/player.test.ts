// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Track } from '@/api/music'

const catalog = vi.hoisted(() => ({ tracks: new Map<string, Track>() }))

vi.mock('@/api/music', () => ({
  fetchStarred: vi.fn(async () => ({ tracks: [], albums: [], playlists: [], artists: [] })),
  scrobble: vi.fn(async () => {}),
  setStar: vi.fn(async () => {}),
}))

vi.mock('@/lib/mediaSession', () => ({
  bindMediaActions: vi.fn(),
  setMediaMetadata: vi.fn(),
  setMediaPlaybackState: vi.fn(),
  setMediaPosition: vi.fn(),
}))

vi.mock('@/lib/musicMedia', () => ({
  audioUrl: (id: string) => (id ? `/api/tracks/${id}/audio` : ''),
}))

vi.mock('@/stores/catalog', () => ({
  cacheTracks: (tracks: Track[]) => {
    for (const track of tracks) catalog.tracks.set(track.id, track)
  },
  trackById: (id: string) => catalog.tracks.get(id),
}))

vi.mock('@/stores/auth', () => ({ authState: { user: null } }))
vi.mock('@/stores/ui', () => ({ showToast: vi.fn() }))

class FakeAudio {
  volume = 1
  src = ''
  duration = Number.NaN
  currentTime = 0
  readyState = 0
  paused = true
  seeking = false
  ended = false
  preload = ''
  addEventListener(): void {}
  removeAttribute(): void {}
  load(): void {}
  pause(): void {
    this.paused = true
  }
  play(): Promise<void> {
    this.paused = false
    return Promise.resolve()
  }
}

const tracks: Track[] = ['a', 'b', 'c'].map((id) => ({
  id,
  title: `曲目 ${id}`,
  artist: '歌手',
  album: '专辑',
  duration: 180,
  starred: false,
}))

async function loadPlayer() {
  return import('./player')
}

beforeEach(() => {
  catalog.tracks.clear()
  localStorage.clear()
  vi.resetModules()
  vi.stubGlobal('Audio', FakeAudio)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('player 上一首 / 下一首', () => {
  it('默认顺序播放，上一首 / 下一首跟随歌单顺序', async () => {
    const p = await loadPlayer()
    p.playTracks(tracks, 1, '来自歌单')
    expect(p.playerState.shuffle).toBe(false)
    expect(p.currentTrack.value.id).toBe('b')

    p.next()
    expect(p.currentTrack.value.id).toBe('c')

    p.next()
    expect(p.currentTrack.value.id).toBe('a')

    p.prev()
    expect(p.currentTrack.value.id).toBe('c')
  })

  it('播放超过 3 秒后点上一首仍切到上一条，而不是重播当前曲目', async () => {
    const p = await loadPlayer()
    p.playTracks(tracks, 2, '来自歌单')
    p.playerState.position = 30
    p.prev()
    expect(p.currentTrack.value.id).toBe('b')
    expect(p.playerState.position).toBe(0)
  })

  it('之前开着随机，点击歌单里的歌开始播放后回到顺序播放', async () => {
    const p = await loadPlayer()
    p.playTracks(tracks, 0, '来自歌单', undefined, true)
    expect(p.playerState.shuffle).toBe(true)

    p.playTracks(tracks, 0, '来自歌单')
    expect(p.playerState.shuffle).toBe(false)
    p.next()
    expect(p.currentTrack.value.id).toBe('b')
  })

  it('随机播放时下一首 / 上一首沿同一条随机顺序，不重复播放完全部曲目', async () => {
    const p = await loadPlayer()
    p.playerState.repeat = 'off'
    p.playTracks(tracks, 0, '来自歌单', undefined, true)
    expect(p.playerState.shuffle).toBe(true)

    const visited = [p.currentTrack.value.id]
    for (let i = 1; i < tracks.length; i++) {
      p.next()
      visited.push(p.currentTrack.value.id)
    }
    expect(new Set(visited).size).toBe(tracks.length)

    // 播完最后一首后不循环时停住
    p.next()
    expect(p.currentTrack.value.id).toBe(visited[visited.length - 1])

    // 上一首按同一随机顺序倒回
    for (let i = visited.length - 1; i > 0; i--) {
      p.prev()
      expect(p.currentTrack.value.id).toBe(visited[i - 1])
    }
  })

  it('随机播放时「接下来播放」与随机顺序一致', async () => {
    const p = await loadPlayer()
    p.playTracks(tracks, 0, '来自歌单', undefined, true)
    const expected = p.playerState.shuffleOrder.map((i) => p.playerState.queue[i])
    expect(p.upcoming.value.map((item) => item.track.id)).toEqual(expected.slice(1))
  })
})
