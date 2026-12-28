/* ==========================================================================
   拾音 SHIYIN · Media Session（锁屏 / 通知栏 / 耳机线控）
   把当前曲目、播放状态与进度同步给系统媒体面板，并接收系统发来的控制指令
   ========================================================================== */
import type { Track } from '@/api/music'
import { trackArtworkUrl } from '@/lib/musicMedia'

export function mediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined'
}

export type MediaTrack = Pick<Track, 'title' | 'artist' | 'album'> & { coverArt?: Track['coverArt'] }

export function setMediaMetadata(track: MediaTrack): void {
  if (!mediaSessionSupported()) return
  try {
    const art = trackArtworkUrl(track)
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      ...(art ? { artwork: [{ src: art, sizes: '512x512', type: 'image/png' }] } : {}),
    })
  } catch {
    /* 忽略 */
  }
}

export function setMediaPlaybackState(state: 'playing' | 'paused' | 'none'): void {
  if (!mediaSessionSupported()) return
  try {
    navigator.mediaSession.playbackState = state
  } catch {
    /* 忽略 */
  }
}

export function setMediaPosition(position: number, duration: number): void {
  if (!mediaSessionSupported()) return
  if (!Number.isFinite(duration) || duration <= 0) return
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: 1,
      position: Math.min(Math.max(0, position), duration),
    })
  } catch {
    /* 部分浏览器在元数据就绪前会抛错，忽略 */
  }
}

export interface MediaActionHandlers {
  play(): void
  pause(): void
  stop(): void
  previous(): void
  next(): void
  seekTo(time: number): void
  seekBy(offset: number): void
}

export function bindMediaActions(handlers: MediaActionHandlers): void {
  if (!mediaSessionSupported()) return
  const session = navigator.mediaSession
  const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => {
    try {
      session.setActionHandler(action, handler)
    } catch {
      /* 浏览器不支持的动作会抛错，忽略 */
    }
  }

  set('play', () => handlers.play())
  set('pause', () => handlers.pause())
  set('stop', () => handlers.stop())
  set('previoustrack', () => handlers.previous())
  set('nexttrack', () => handlers.next())
  set('seekto', (details) => {
    if (typeof details.seekTime === 'number') handlers.seekTo(details.seekTime)
  })
  set('seekbackward', (details) => handlers.seekBy(-(details.seekOffset ?? 10)))
  set('seekforward', (details) => handlers.seekBy(details.seekOffset ?? 10))
}
