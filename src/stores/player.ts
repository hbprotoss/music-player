/* ==========================================================================
   拾音 SHIYIN · 播放器状态（单例）
   真实 <audio> 播放（占位音源见 src/assets/audio）；队列、喜欢、上次播放位置写入本地存储；
   同时同步 Media Session（锁屏 / 通知栏 / 耳机线控）
   ========================================================================== */
import { computed, reactive, watch } from 'vue'
import type { Track } from '@/data/catalog'
import { playlistById, trackById, tracks } from '@/data/catalog'
import { audioUrl } from '@/data/media'
import { isStringArray, readJSON, writeJSON } from '@/lib/storage'
import {
  bindMediaActions,
  setMediaMetadata,
  setMediaPlaybackState,
  setMediaPosition,
} from '@/lib/mediaSession'
import { showToast } from '@/stores/ui'

export type RepeatMode = 'list' | 'one' | 'off'

const PLAYER_KEY = 'shiyin-player'
const LIKED_KEY = 'shiyin-liked'
const LIKED_COLLECTIONS_KEY = 'shiyin-liked-collections'

const DEFAULT_QUEUE: string[] = playlistById('deepnight')?.trackIds.slice() ?? tracks.map((t) => t.id)
const DEFAULT_SOURCE = '来自歌单 · 深夜电台 Vol.12'

interface PersistedPlayer {
  queue: string[]
  index: number
  position: number
  shuffle: boolean
  repeat: RepeatMode
  sourceLabel: string
}

function readPersisted(): PersistedPlayer | null {
  const data = readJSON<Partial<PersistedPlayer> | null>(PLAYER_KEY, null)
  if (!data || typeof data !== 'object' || !isStringArray(data.queue)) return null
  const queue = data.queue.filter((id) => Boolean(trackById(id)))
  if (!queue.length) return null
  const index = Math.min(Math.max(0, Math.floor(Number(data.index) || 0)), queue.length - 1)
  const track = trackById(queue[index])
  const maxPos = track ? track.duration : 0
  let position = Math.min(Math.max(0, Number(data.position) || 0), maxPos)
  // 上次听到结尾：下次从开头开始，而不是停在一首"已播完"的歌上
  if (maxPos > 1 && position >= maxPos - 1) position = 0
  return {
    queue,
    index,
    position,
    shuffle: Boolean(data.shuffle),
    repeat: data.repeat === 'one' || data.repeat === 'off' ? data.repeat : 'list',
    sourceLabel: typeof data.sourceLabel === 'string' && data.sourceLabel ? data.sourceLabel : DEFAULT_SOURCE,
  }
}

const persisted = readPersisted()

export const playerState = reactive({
  /** 当前播放队列（曲目 id） */
  queue: persisted?.queue ?? DEFAULT_QUEUE,
  /** 队列中当前曲目的下标 */
  index: persisted?.index ?? 0,
  /** 播放进度（秒） */
  position: persisted?.position ?? 0,
  /** 音频实际时长（秒）；元数据加载前为 0，用曲库时长兜底 */
  audioDuration: 0,
  isPlaying: false,
  shuffle: persisted?.shuffle ?? true,
  repeat: (persisted?.repeat ?? 'list') as RepeatMode,
  /** 队列来源，显示在播放页顶部，例如「来自歌单 · 深夜电台 Vol.12」 */
  sourceLabel: persisted?.sourceLabel ?? DEFAULT_SOURCE,
  autoPlaySimilar: true,
  liked: isStringArray(readJSON<unknown>(LIKED_KEY, null)) ? readJSON<string[]>(LIKED_KEY, []) : ['night-sea'],
  likedCollections: isStringArray(readJSON<unknown>(LIKED_COLLECTIONS_KEY, null)) ? readJSON<string[]>(LIKED_COLLECTIONS_KEY, []) : [],
})

/* --------------------------------------------------------------------------
   派生状态
   -------------------------------------------------------------------------- */
export const currentTrack = computed<Track>(() => trackById(playerState.queue[playerState.index]) ?? tracks[0])

export const duration = computed(() => (playerState.audioDuration > 0 ? playerState.audioDuration : currentTrack.value.duration))

export const progress = computed(() => Math.min(1, Math.max(0, playerState.position / duration.value)))

export const remaining = computed(() => Math.max(0, duration.value - playerState.position))

/** 「接下来播放」：当前曲目之后的队列（循环模式下会绕回队首） */
export const upcoming = computed<{ track: Track; index: number }[]>(() => {
  const n = playerState.queue.length
  if (n <= 1) return []
  const wrap = playerState.repeat !== 'off' || playerState.shuffle
  const list: { track: Track; index: number }[] = []
  for (let k = 1; k < n; k++) {
    const raw = playerState.index + k
    if (raw >= n && !wrap) break
    const idx = raw % n
    const track = trackById(playerState.queue[idx])
    if (track) list.push({ track, index: idx })
  }
  return list
})

/* --------------------------------------------------------------------------
   音频元素
   -------------------------------------------------------------------------- */
let audio: HTMLAudioElement | null = null
/** 已经设置到 <audio> 上的资源地址，用于判断是否需要换歌 */
let loadedUrl = ''
/** 元数据尚未就绪时挂起的跳转位置（秒） */
let pendingSeek: number | null = null
let saveTick = 0
let posTick = 0

function clampPosition(seconds: number, max = duration.value): number {
  return Math.min(Math.max(0, seconds), Math.max(0, max))
}

function syncPlaybackState(): void {
  setMediaPlaybackState(playerState.isPlaying ? 'playing' : 'paused')
}

function syncPositionState(): void {
  setMediaPosition(playerState.position, duration.value)
}

function ensureAudio(): HTMLAudioElement {
  if (audio) return audio
  const el = new Audio()
  el.preload = 'metadata'

  el.addEventListener('loadedmetadata', () => {
    playerState.audioDuration = Number.isFinite(el.duration) ? el.duration : 0
    if (pendingSeek != null) {
      el.currentTime = clampPosition(pendingSeek)
      pendingSeek = null
    }
    playerState.position = clampPosition(el.currentTime)
    syncPositionState()
  })

  el.addEventListener('timeupdate', () => {
    if (!el.seeking) playerState.position = clampPosition(el.currentTime)
  })

  el.addEventListener('play', () => {
    playerState.isPlaying = true
    syncPlaybackState()
  })

  el.addEventListener('ended', handleTrackEnd)

  el.addEventListener('error', () => {
    if (!loadedUrl) return
    playerState.isPlaying = false
    syncPlaybackState()
    showToast('音频加载失败，请稍后重试')
  })

  audio = el
  return el
}

/**
 * 把当前曲目同步到 <audio>。
 * @param startAt 需要跳到的位置（秒）；不换歌时也可单独传，用来做 seek
 */
function syncSource(startAt: number | null): void {
  const el = ensureAudio()
  const track = currentTrack.value
  const url = audioUrl(track.id)
  if (!url) {
    playerState.isPlaying = false
    showToast('这首示例歌曲没有音源')
    return
  }
  if (url !== loadedUrl) {
    loadedUrl = url
    pendingSeek = startAt
    playerState.audioDuration = 0
    el.src = url
    el.load()
  } else if (startAt != null) {
    seekAudio(startAt)
  }
  setMediaMetadata(track)
  syncPositionState()
}

/** 跳到某个时间点（秒）；元数据未就绪时先记下来，就绪后再跳 */
function seekAudio(seconds: number): void {
  const el = ensureAudio()
  const pos = clampPosition(seconds)
  playerState.position = pos
  if (el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 0) {
    try {
      el.currentTime = pos
      pendingSeek = null
    } catch {
      pendingSeek = pos
    }
  } else {
    pendingSeek = pos
  }
  syncPositionState()
}

function startPlayback(): void {
  const el = ensureAudio()
  if (!loadedUrl) syncSource(playerState.position)
  playerState.isPlaying = true
  syncPlaybackState()
  const p = el.play()
  if (p) {
    p.catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : ''
      // 换歌 / 暂停打断上一次 play()：属于正常流程，交给后续动作决定状态
      if (name === 'AbortError') return
      playerState.isPlaying = false
      syncPlaybackState()
      if (name === 'NotAllowedError') showToast('浏览器阻止了自动播放，点一下播放键开始')
      else showToast('音频加载失败，请稍后重试')
    })
  }
}

function pausePlayback(): void {
  playerState.isPlaying = false
  audio?.pause()
  syncPlaybackState()
  persist()
}

/** 从暂停恢复；若已播到结尾则从头开始 */
function resumePlayback(): void {
  if (playerState.isPlaying) return
  if (duration.value - playerState.position < 0.05) seekAudio(0)
  if (!loadedUrl) syncSource(playerState.position)
  startPlayback()
}

/* --------------------------------------------------------------------------
   动作
   -------------------------------------------------------------------------- */
function nextIndex(from: number): number {
  const n = playerState.queue.length
  if (n <= 1) return 0
  if (playerState.shuffle) {
    let i = from
    while (i === from) i = Math.floor(Math.random() * n)
    return i
  }
  return (from + 1) % n
}

/** 用一份曲目列表开始播放 */
export function playQueue(ids: string[], startIndex: number, label: string): void {
  const valid = ids.filter((id) => Boolean(trackById(id)))
  if (!valid.length) return
  const i = Math.min(Math.max(0, startIndex), valid.length - 1)
  playerState.queue = valid
  playerState.index = i
  playerState.sourceLabel = label
  playerState.position = 0
  playerState.isPlaying = true
  syncSource(0)
  startPlayback()
  persist()
}

export function togglePlay(): void {
  if (playerState.isPlaying) pausePlayback()
  else resumePlayback()
}

export function next(): void {
  playerState.index = nextIndex(playerState.index)
  playerState.position = 0
  playerState.isPlaying = true
  syncSource(0)
  startPlayback()
  persist()
}

export function prev(): void {
  // 播放超过 3 秒：回到本曲开头；否则上一首
  if (playerState.position > 3) {
    seekAudio(0)
    return
  }
  const n = playerState.queue.length
  if (n <= 1) {
    seekAudio(0)
    return
  }
  const wasPlaying = playerState.isPlaying
  playerState.index = (playerState.index - 1 + n) % n
  playerState.position = 0
  syncSource(0)
  if (wasPlaying) startPlayback()
  persist()
}

export function seekRatio(ratio: number): void {
  const r = Math.min(1, Math.max(0, ratio))
  seekAudio(r * duration.value)
}

/** 跳到队列中的某一首（队列抽屉 / 接下来播放） */
export function jumpTo(index: number): void {
  if (index < 0 || index >= playerState.queue.length) return
  if (index === playerState.index) {
    seekAudio(0)
    return
  }
  playerState.index = index
  playerState.position = 0
  playerState.isPlaying = true
  syncSource(0)
  startPlayback()
  persist()
}

/** 从队列中移除某一首（不能移除正在播放的） */
export function removeAt(index: number): void {
  if (index === playerState.index || index < 0 || index >= playerState.queue.length) return
  playerState.queue.splice(index, 1)
  if (index < playerState.index) playerState.index -= 1
}

export function toggleShuffle(): void {
  playerState.shuffle = !playerState.shuffle
}

export function cycleRepeat(): void {
  playerState.repeat = playerState.repeat === 'list' ? 'one' : playerState.repeat === 'one' ? 'off' : 'list'
}

export function toggleLike(trackId: string): void {
  const i = playerState.liked.indexOf(trackId)
  if (i >= 0) playerState.liked.splice(i, 1)
  else playerState.liked.push(trackId)
}

export function isLiked(trackId: string): boolean {
  return playerState.liked.includes(trackId)
}

export function toggleCollectionLike(key: string): void {
  const i = playerState.likedCollections.indexOf(key)
  if (i >= 0) playerState.likedCollections.splice(i, 1)
  else playerState.likedCollections.push(key)
}

export function isCollectionLiked(key: string): boolean {
  return playerState.likedCollections.includes(key)
}

/* --------------------------------------------------------------------------
   曲终处理
   -------------------------------------------------------------------------- */
function handleTrackEnd(): void {
  const n = playerState.queue.length
  if (playerState.repeat === 'one') {
    seekAudio(0)
    startPlayback()
    return
  }
  if (playerState.shuffle || playerState.repeat === 'list') {
    playerState.index = nextIndex(playerState.index)
    playerState.position = 0
    playerState.isPlaying = true
    syncSource(0)
    startPlayback()
    persist()
    return
  }
  // 不循环：按顺序走到队尾后停下
  if (playerState.index < n - 1) {
    playerState.index += 1
    playerState.position = 0
    playerState.isPlaying = true
    syncSource(0)
    startPlayback()
    persist()
    return
  }
  playerState.position = duration.value
  playerState.isPlaying = false
  syncPlaybackState()
  syncPositionState()
  persist()
}

/* --------------------------------------------------------------------------
   持久化
   -------------------------------------------------------------------------- */
function persist(): void {
  writeJSON(PLAYER_KEY, {
    queue: playerState.queue,
    index: playerState.index,
    position: Math.round(playerState.position * 10) / 10,
    shuffle: playerState.shuffle,
    repeat: playerState.repeat,
    sourceLabel: playerState.sourceLabel,
  } satisfies PersistedPlayer)
}

watch(
  () => [playerState.queue, playerState.index, playerState.sourceLabel, playerState.shuffle, playerState.repeat],
  () => persist(),
  { deep: true },
)
watch(() => playerState.liked, () => writeJSON(LIKED_KEY, playerState.liked), { deep: true })
watch(() => playerState.likedCollections, () => writeJSON(LIKED_COLLECTIONS_KEY, playerState.likedCollections), { deep: true })

/* --------------------------------------------------------------------------
   启动：预加载当前曲目的元数据（跳到上次的位置，保持暂停），接上系统媒体控制
   -------------------------------------------------------------------------- */
function tick(): void {
  const el = audio
  if (!el || !playerState.isPlaying) return

  // 被系统打断（来电、拔耳机等）时 <audio> 会被暂停：让界面跟着停
  if (el.paused && !el.ended && el.readyState >= 2) {
    playerState.isPlaying = false
    syncPlaybackState()
    persist()
    return
  }
  if (!el.seeking && !el.paused) playerState.position = clampPosition(el.currentTime)

  // 每 3 秒落一次进度，关闭页面后可从原处继续
  saveTick += 0.25
  if (saveTick >= 3) {
    saveTick = 0
    persist()
  }
  // 系统媒体面板的进度条每秒刷新一次就够了
  posTick += 0.25
  if (posTick >= 1) {
    posTick = 0
    syncPositionState()
  }
}

export function initPlayer(): void {
  bindMediaActions({
    play: () => resumePlayback(),
    pause: () => pausePlayback(),
    stop: () => {
      pausePlayback()
      seekAudio(0)
    },
    previous: () => prev(),
    next: () => next(),
    seekTo: (time) => seekAudio(time),
    seekBy: (offset) => seekAudio(playerState.position + offset),
  })

  syncSource(playerState.position)
  syncPlaybackState()

  window.setInterval(tick, 250)
  window.addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persist()
  })
}
