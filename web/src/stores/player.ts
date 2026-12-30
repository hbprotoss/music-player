/* ==========================================================================
   拾音 SHIYIN · 播放器状态（单例）
   真实 <audio> 播放（/api/tracks/:id/audio）；队列、喜欢、上次播放位置写入本地存储；
   喜欢 / 收藏以服务端 starred 为准并保留本地缓存；同时同步 Media Session（锁屏 / 通知栏 / 耳机线控）
   与 Subsonic 播放上报
   ========================================================================== */
import { computed, reactive, watch } from 'vue'
import type { StarType, Track } from '@/api/music'
import { fetchStarred, scrobble, setStar } from '@/api/music'
import {
  bindMediaActions,
  setMediaMetadata,
  setMediaPlaybackState,
  setMediaPosition,
} from '@/lib/mediaSession'
import { audioUrl } from '@/lib/musicMedia'
import { createScrobbleTracker } from '@/lib/scrobble'
import { isStringArray, readJSON, writeJSON } from '@/lib/storage'
import { cacheTracks, trackById } from '@/stores/catalog'
import { authState } from '@/stores/auth'
import { showToast } from '@/stores/ui'

export type RepeatMode = 'list' | 'one' | 'off'

export interface QueueSource {
  kind: 'playlist' | 'album'
  id: string
}

const PLAYER_KEY = 'shiyin-player'
const LIKED_KEY = 'shiyin-liked'
const LIKED_COLLECTIONS_KEY = 'shiyin-liked-collections'
const VOLUME_KEY = 'shiyin-volume'

export const EMPTY_TRACK: Track = {
  id: '',
  title: '',
  artist: '',
  album: '',
  duration: 0,
  starred: false,
}

interface PersistedPlayer {
  queue: string[]
  index: number
  position: number
  shuffle: boolean
  /** 随机播放时的实际播放顺序（队列下标序列），非随机时为空 */
  shuffleOrder?: number[]
  repeat: RepeatMode
  sourceLabel: string
  sourceKind?: QueueSource['kind']
  sourceId?: string
  tracks: Record<string, Track>
}

function isTrackSnapshot(value: unknown): value is Track {
  return Boolean(value) && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string'
}

function isPermutation(value: unknown, length: number): value is number[] {
  if (!Array.isArray(value) || value.length !== length) return false
  const seen = new Uint8Array(length)
  for (const item of value) {
    if (!Number.isInteger(item) || item < 0 || item >= length || seen[item]) return false
    seen[item] = 1
  }
  return true
}

function readPersisted(): PersistedPlayer | null {
  const data = readJSON<Partial<PersistedPlayer> | null>(PLAYER_KEY, null)
  if (!data || typeof data !== 'object' || !isStringArray(data.queue)) return null

  const rawTracks = data.tracks && typeof data.tracks === 'object' ? data.tracks : {}
  const snapshot: Record<string, Track> = {}
  for (const [id, track] of Object.entries(rawTracks)) {
    if (isTrackSnapshot(track)) snapshot[id] = track
  }
  const known = Object.values(snapshot)
  if (known.length) cacheTracks(known)

  const queue = data.queue.filter((id) => Boolean(snapshot[id]))
  if (!queue.length) return null
  const index = Math.min(Math.max(0, Math.floor(Number(data.index) || 0)), queue.length - 1)
  const track = snapshot[queue[index]]
  const maxPos = track ? track.duration : 0
  let position = Math.min(Math.max(0, Number(data.position) || 0), maxPos)
  // 上次听到结尾：下次从开头开始，而不是停在一首"已播完"的歌上
  if (maxPos > 1 && position >= maxPos - 1) position = 0

  const tracks: Record<string, Track> = {}
  for (const id of queue) tracks[id] = snapshot[id]

  return {
    queue,
    index,
    position,
    shuffle: Boolean(data.shuffle),
    shuffleOrder: isPermutation(data.shuffleOrder, queue.length) ? data.shuffleOrder.slice() : [],
    repeat: data.repeat === 'one' || data.repeat === 'off' ? data.repeat : 'list',
    sourceLabel: typeof data.sourceLabel === 'string' ? data.sourceLabel : '',
    sourceKind: data.sourceKind === 'playlist' || data.sourceKind === 'album' ? data.sourceKind : undefined,
    sourceId: typeof data.sourceId === 'string' ? data.sourceId : undefined,
    tracks,
  }
}

function readVolume(): number {
  const raw = readJSON<unknown>(VOLUME_KEY, null)
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.8
}

const storedLiked = readJSON<unknown>(LIKED_KEY, null)
const storedLikedCollections = readJSON<unknown>(LIKED_COLLECTIONS_KEY, null)
const persisted = readPersisted()

export const playerState = reactive({
  /** 当前播放队列（曲目 id） */
  queue: persisted?.queue ?? ([] as string[]),
  /** 队列中当前曲目的下标 */
  index: persisted?.index ?? 0,
  /** 播放进度（秒） */
  position: persisted?.position ?? 0,
  /** 音频实际时长（秒）；元数据加载前为 0，用曲库时长兜底 */
  audioDuration: 0,
  isPlaying: false,
  shuffle: persisted?.shuffle ?? false,
  /** 随机播放时的实际播放顺序（队列下标序列） */
  shuffleOrder: persisted?.shuffleOrder ?? ([] as number[]),
  repeat: (persisted?.repeat ?? 'list') as RepeatMode,
  /** 队列来源，显示在播放页顶部，例如「来自歌单 · 深夜电台 Vol.12」 */
  sourceLabel: persisted?.sourceLabel ?? '',
  sourceKind: (persisted?.sourceKind ?? null) as QueueSource['kind'] | null,
  sourceId: persisted?.sourceId ?? '',
  autoPlaySimilar: true,
  /** 播放音量（0–1），桌面播放条可调，保存在本机 */
  volume: readVolume(),
  liked: isStringArray(storedLiked) ? storedLiked : [],
  likedCollections: isStringArray(storedLikedCollections) ? storedLikedCollections : [],
})

function resolveTrack(id: string | undefined): Track | undefined {
  if (!id) return undefined
  return trackById(id)
}

/* --------------------------------------------------------------------------
   派生状态
   -------------------------------------------------------------------------- */
export const currentTrack = computed<Track>(
  () => resolveTrack(playerState.queue[playerState.index]) ?? EMPTY_TRACK,
)

export const hasCurrentTrack = computed(() => currentTrack.value.id !== '')

export const duration = computed(() => {
  if (!hasCurrentTrack.value) return 0
  return playerState.audioDuration > 0 ? playerState.audioDuration : currentTrack.value.duration
})

export const progress = computed(() => {
  const total = duration.value
  if (!(total > 0)) return 0
  return Math.min(1, Math.max(0, playerState.position / total))
})

export const remaining = computed(() =>
  hasCurrentTrack.value ? Math.max(0, duration.value - playerState.position) : 0,
)

function identityOrder(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i)
}

function shuffledCopy(items: number[]): number[] {
  const arr = items.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** 随机顺序：当前曲目排在最前，其余曲目打乱 */
function shuffledOrderFrom(current: number): number[] {
  const n = playerState.queue.length
  if (n <= 0) return []
  const cur = Math.min(Math.max(0, current), n - 1)
  const rest: number[] = []
  for (let i = 0; i < n; i++) if (i !== cur) rest.push(i)
  return [cur, ...shuffledCopy(rest)]
}

/** 播放中打开随机：已听过的歌保持在前，保证「上一首」回到真实听过的曲目 */
function shuffledOrderKeepingHistory(current: number): number[] {
  const n = playerState.queue.length
  if (n <= 0) return []
  const cur = Math.min(Math.max(0, current), n - 1)
  const prefix: number[] = []
  for (let i = 0; i < cur; i++) prefix.push(i)
  const rest: number[] = []
  for (let i = cur + 1; i < n; i++) rest.push(i)
  return [...prefix, cur, ...shuffledCopy(rest)]
}

/** 当前播放顺序：非随机时为曲库顺序，随机时为打乱后的下标序列 */
function playOrder(): number[] {
  const n = playerState.queue.length
  if (!playerState.shuffle) return identityOrder(n)
  if (!isPermutation(playerState.shuffleOrder, n)) {
    playerState.shuffleOrder = shuffledOrderKeepingHistory(playerState.index)
  }
  return playerState.shuffleOrder
}

/** 按当前播放顺序前进 / 后退一步；到边界且不循环时返回 null */
function stepIndex(from: number, delta: 1 | -1, wrap: boolean): number | null {
  const n = playerState.queue.length
  if (n <= 0) return null
  if (n === 1) return wrap ? from : null
  if (!playerState.shuffle) {
    const raw = from + delta
    if (raw < 0 || raw >= n) return wrap ? (raw + n) % n : null
    return raw
  }
  const order = playOrder()
  const pos = order.indexOf(from)
  if (pos < 0) return null
  const raw = pos + delta
  if (raw < 0 || raw >= n) return wrap ? (raw + n) % n : null
  return order[raw]
}

/** 「接下来播放」：按实际播放顺序列出当前曲目之后的队列（循环模式下会绕回队首） */
export const upcoming = computed<{ track: Track; index: number }[]>(() => {
  const n = playerState.queue.length
  if (n <= 1) return []
  const order = playOrder()
  const pos = order.indexOf(playerState.index)
  if (pos < 0) return []
  const wrap = playerState.repeat !== 'off'
  const list: { track: Track; index: number }[] = []
  for (let k = 1; k < n; k++) {
    const raw = pos + k
    if (raw >= n && !wrap) break
    const idx = order[raw % n]
    const track = resolveTrack(playerState.queue[idx])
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

const scrobbleTracker = createScrobbleTracker({
  send: (submissions) => scrobble(submissions),
})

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
  el.volume = playerState.volume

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
    if (!el.seeking) {
      playerState.position = clampPosition(el.currentTime)
      scrobbleTracker.update(playerState.position)
    }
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

function clearAudioSource(): void {
  if (audio) {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  }
  loadedUrl = ''
  pendingSeek = null
  playerState.audioDuration = 0
  playerState.isPlaying = false
}

/**
 * 把当前曲目同步到 <audio>。
 * @param startAt 需要跳到的位置（秒）；不换歌时也可单独传，用来做 seek
 */
function syncSource(startAt: number | null): void {
  if (!hasCurrentTrack.value) {
    clearAudioSource()
    return
  }
  const track = currentTrack.value
  const url = audioUrl(track.id)
  if (!url) {
    playerState.isPlaying = false
    showToast('这首歌没有可播放的音源')
    return
  }
  const el = ensureAudio()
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
  if (!hasCurrentTrack.value) return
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
  if (!hasCurrentTrack.value) {
    playerState.isPlaying = false
    syncPlaybackState()
    return
  }
  const el = ensureAudio()
  if (!loadedUrl) syncSource(playerState.position)
  if (!loadedUrl) return
  const track = currentTrack.value
  scrobbleTracker.start(track.id, track.duration)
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
  if (playerState.isPlaying || !hasCurrentTrack.value) return
  if (duration.value - playerState.position < 0.05) seekAudio(0)
  if (!loadedUrl) syncSource(playerState.position)
  startPlayback()
}

/* --------------------------------------------------------------------------
   动作
   -------------------------------------------------------------------------- */
/** 用一份真实曲目开始播放；source 用于持久化队列来源，shuffle 为 true 时按随机顺序播放 */
export function playTracks(
  tracks: Track[],
  startIndex: number,
  label: string,
  source?: QueueSource,
  shuffle = false,
): void {
  const valid = tracks.filter((track) => Boolean(track && track.id))
  if (!valid.length) return
  cacheTracks(valid)
  const i = Math.min(Math.max(0, Math.floor(Number(startIndex) || 0)), valid.length - 1)
  scrobbleTracker.finish()
  playerState.queue = valid.map((track) => track.id)
  playerState.index = i
  playerState.sourceLabel = label
  playerState.sourceKind = source ? source.kind : null
  playerState.sourceId = source ? source.id : ''
  playerState.shuffle = shuffle
  playerState.shuffleOrder = shuffle ? shuffledOrderFrom(i) : []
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
  if (!playerState.queue.length) return
  const target = stepIndex(playerState.index, 1, playerState.repeat !== 'off')
  if (target == null) return
  scrobbleTracker.finish()
  playerState.index = target
  playerState.position = 0
  playerState.isPlaying = true
  syncSource(0)
  startPlayback()
  persist()
}

export function prev(): void {
  if (!playerState.queue.length) return
  if (playerState.queue.length <= 1) {
    seekAudio(0)
    return
  }
  const target = stepIndex(playerState.index, -1, playerState.repeat !== 'off')
  if (target == null) {
    seekAudio(0)
    return
  }
  scrobbleTracker.finish()
  const wasPlaying = playerState.isPlaying
  playerState.index = target
  playerState.position = 0
  syncSource(0)
  if (wasPlaying) startPlayback()
  persist()
}

export function seekRatio(ratio: number): void {
  const r = Math.min(1, Math.max(0, ratio))
  seekAudio(r * duration.value)
}

/** 跳到指定时间点（秒） */
export function seekTo(seconds: number): void {
  seekAudio(seconds)
}

/** 跳到队列中的某一首（队列抽屉 / 接下来播放） */
export function jumpTo(index: number): void {
  if (index < 0 || index >= playerState.queue.length) return
  if (index === playerState.index) {
    seekAudio(0)
    return
  }
  scrobbleTracker.finish()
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
  const oldLength = playerState.queue.length
  playerState.queue.splice(index, 1)
  if (index < playerState.index) playerState.index -= 1
  const order = playerState.shuffleOrder
  playerState.shuffleOrder = isPermutation(order, oldLength)
    ? order.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i))
    : []
}

export function toggleShuffle(): void {
  playerState.shuffle = !playerState.shuffle
  playerState.shuffleOrder = playerState.shuffle
    ? shuffledOrderKeepingHistory(playerState.index)
    : []
}

export function setVolume(value: number): void {
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
  playerState.volume = v
  if (audio) audio.volume = v
  writeJSON(VOLUME_KEY, v)
}

export function cycleRepeat(): void {
  playerState.repeat = playerState.repeat === 'list' ? 'one' : playerState.repeat === 'one' ? 'off' : 'list'
}

/* --------------------------------------------------------------------------
   喜欢 / 收藏同步
   -------------------------------------------------------------------------- */
function setLocalLiked(trackId: string, liked: boolean): void {
  const i = playerState.liked.indexOf(trackId)
  if (liked) {
    if (i < 0) playerState.liked.push(trackId)
  } else if (i >= 0) {
    playerState.liked.splice(i, 1)
  }
  writeJSON(LIKED_KEY, playerState.liked)
}

function setLocalCollectionLiked(key: string, liked: boolean): void {
  const i = playerState.likedCollections.indexOf(key)
  if (liked) {
    if (i < 0) playerState.likedCollections.push(key)
  } else if (i >= 0) {
    playerState.likedCollections.splice(i, 1)
  }
  writeJSON(LIKED_COLLECTIONS_KEY, playerState.likedCollections)
}

let starredGeneration = 0

/** 从服务端拉取收藏列表并覆盖本地缓存；失败时保留本地缓存 */
export async function loadStarred(): Promise<void> {
  const expectedUser = authState.user?.id ?? null
  const generation = ++starredGeneration
  try {
    const res = await fetchStarred()
    if (generation !== starredGeneration) return
    if ((authState.user?.id ?? null) !== expectedUser) return
    playerState.liked = res.tracks.map((track) => track.id)
    playerState.likedCollections = [
      ...res.albums.map((album) => `album:${album.id}`),
      ...res.playlists.map((playlist) => `playlist:${playlist.id}`),
      ...res.artists.map((artist) => `artist:${artist.id}`),
    ]
    cacheTracks(res.tracks)
    writeJSON(LIKED_KEY, playerState.liked)
    writeJSON(LIKED_COLLECTIONS_KEY, playerState.likedCollections)
  } catch {
    /* 失败忽略，保留本地缓存 */
  }
}

/** 退出登录时清空本地喜欢缓存 */
export function clearLikes(): void {
  starredGeneration += 1
  playerState.liked = []
  playerState.likedCollections = []
  writeJSON(LIKED_KEY, [])
  writeJSON(LIKED_COLLECTIONS_KEY, [])
}

export async function toggleLike(trackId: string): Promise<boolean> {
  if (!trackId) return false
  const next = !playerState.liked.includes(trackId)
  setLocalLiked(trackId, next)
  try {
    await setStar('song', trackId, next)
    return true
  } catch {
    setLocalLiked(trackId, !next)
    showToast('操作失败，请稍后重试')
    return false
  }
}

export function isLiked(trackId: string): boolean {
  return playerState.liked.includes(trackId)
}

const STAR_KINDS: readonly StarType[] = ['song', 'album', 'artist', 'playlist']

function parseCollectionKey(key: string): { kind: StarType; id: string } | null {
  const sep = key.indexOf(':')
  if (sep <= 0) return null
  const kind = key.slice(0, sep) as StarType
  const id = key.slice(sep + 1)
  if (!id || !STAR_KINDS.includes(kind)) return null
  return { kind, id }
}

export async function toggleCollectionLike(key: string): Promise<boolean> {
  const parsed = parseCollectionKey(key)
  if (!parsed) return false
  const next = !playerState.likedCollections.includes(key)
  setLocalCollectionLiked(key, next)
  try {
    await setStar(parsed.kind, parsed.id, next)
    return true
  } catch {
    setLocalCollectionLiked(key, !next)
    showToast('操作失败，请稍后重试')
    return false
  }
}

export function isCollectionLiked(key: string): boolean {
  return playerState.likedCollections.includes(key)
}

/* --------------------------------------------------------------------------
   曲终处理
   -------------------------------------------------------------------------- */
function handleTrackEnd(): void {
  const n = playerState.queue.length
  if (!n || !hasCurrentTrack.value) {
    scrobbleTracker.finish()
    playerState.isPlaying = false
    syncPlaybackState()
    persist()
    return
  }
  if (playerState.repeat === 'one') {
    scrobbleTracker.finish()
    seekAudio(0)
    startPlayback()
    return
  }
  const target = stepIndex(playerState.index, 1, playerState.repeat === 'list')
  if (target != null) {
    scrobbleTracker.finish()
    playerState.index = target
    playerState.position = 0
    playerState.isPlaying = true
    syncSource(0)
    startPlayback()
    persist()
    return
  }
  // 不循环：按顺序走到队尾后停下
  scrobbleTracker.finish()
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
  const tracks: Record<string, Track> = {}
  for (const id of playerState.queue) {
    const track = resolveTrack(id)
    if (track) tracks[id] = track
  }
  writeJSON(PLAYER_KEY, {
    queue: playerState.queue,
    index: playerState.index,
    position: Math.round(playerState.position * 10) / 10,
    shuffle: playerState.shuffle,
    shuffleOrder: playerState.shuffle ? playerState.shuffleOrder : undefined,
    repeat: playerState.repeat,
    sourceLabel: playerState.sourceLabel,
    sourceKind: playerState.sourceKind ?? undefined,
    sourceId: playerState.sourceId || undefined,
    tracks,
  } satisfies PersistedPlayer)
}

watch(
  () => [
    playerState.queue,
    playerState.index,
    playerState.sourceLabel,
    playerState.sourceKind,
    playerState.sourceId,
    playerState.shuffle,
    playerState.shuffleOrder,
    playerState.repeat,
  ],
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
  if (!el.seeking && !el.paused) {
    playerState.position = clampPosition(el.currentTime)
    scrobbleTracker.update(playerState.position)
  }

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
      scrobbleTracker.finish()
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
