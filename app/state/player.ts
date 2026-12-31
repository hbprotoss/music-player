/* ==========================================================================
   拾音 SHIYIN · 播放器状态（NSH 单例）
   真实 AudioPlayer 播放（/api/tracks/:id/audio，令牌走 ?st= 查询参数）；
   队列、喜欢、上次播放位置写入 NSH Storage；喜欢 / 收藏以服务端 starred
   为准并保留本地缓存；同时同步系统媒体控制（MediaSession）与 Subsonic 播放上报。
   ========================================================================== */
import { AudioPlayer, batch, computed, MediaSession, signal } from "nsh";
import { audioUrl } from "../api/client";
import { fetchStarred, scrobble, setStar } from "../api/music";
import type { ScrobbleSubmission, StarType, Track } from "../api/types";
import { createScrobbleTracker } from "../lib/scrobble";
import { getItem, isRecord, isStringArray, parseJSON, removeItem, writeJSON } from "../lib/storage";
import { queueSheetOpen, showToast } from "./ui";

export type RepeatMode = "list" | "one" | "off";

export interface QueueSource {
  kind: "playlist" | "album";
  id: string;
}

const PLAYER_KEY = "shiyin-player";
const LIKED_KEY = "shiyin-liked";
const LIKED_COLLECTIONS_KEY = "shiyin-liked-collections";
const VOLUME_KEY = "shiyin-volume";

export const EMPTY_TRACK: Track = {
  id: "",
  title: "",
  artist: "",
  album: "",
  duration: 0,
  starred: false,
};

interface PersistedPlayer {
  queue: string[];
  index: number;
  position: number;
  shuffle: boolean;
  /** 随机播放时的实际播放顺序（队列下标序列），非随机时为空 */
  shuffleOrder?: number[];
  repeat: RepeatMode;
  sourceLabel: string;
  sourceKind?: QueueSource["kind"];
  sourceId?: string;
  tracks: Record<string, Track>;
}

/* --------------------------------------------------------------------------
   状态
   -------------------------------------------------------------------------- */
export const queue = signal<Track[]>([]);
export const index = signal(0);
export const position = signal(0);
/** 音频实际时长（秒）；元数据加载前为 0，用曲库时长兜底 */
export const audioDuration = signal(0);
export const isPlaying = signal(false);
export const buffering = signal(false);
export const shuffle = signal(false);
/** 随机播放时的实际播放顺序（队列下标序列） */
export const shuffleOrder = signal<number[]>([]);
export const repeat = signal<RepeatMode>("list");
/** 队列来源，显示在播放页顶部，例如「来自歌单 · 深夜电台 Vol.12」 */
export const sourceLabel = signal("");
export const sourceKind = signal<QueueSource["kind"] | null>(null);
export const sourceId = signal("");
export const autoPlaySimilar = signal(true);
/** 播放音量（0–1），保存在本机 */
export const volume = signal(0.8);
export const liked = signal<string[]>([]);
export const likedCollections = signal<string[]>([]);

export const currentTrack = computed<Track>(() => {
  const list = queue();
  const i = index();
  return list[i] ?? EMPTY_TRACK;
});

export const hasCurrentTrack = computed(() => currentTrack().id !== "");

export const duration = computed(() => {
  if (!hasCurrentTrack()) return 0;
  const actual = audioDuration();
  return actual > 0 ? actual : currentTrack().duration;
});

export const progress = computed(() => {
  const total = duration();
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, position() / total));
});

export const remaining = computed(() =>
  hasCurrentTrack() ? Math.max(0, duration() - position()) : 0,
);

/* --------------------------------------------------------------------------
   播放顺序
   -------------------------------------------------------------------------- */
function identityOrder(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

function shuffledCopy(items: number[]): number[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function isPermutation(value: unknown, length: number): value is number[] {
  if (!Array.isArray(value) || value.length !== length) return false;
  const seen = new Uint8Array(length);
  for (const item of value) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item >= length || seen[item]) {
      return false;
    }
    seen[item] = 1;
  }
  return true;
}

/** 随机顺序：当前曲目排在最前，其余曲目打乱 */
function shuffledOrderFrom(length: number, current: number): number[] {
  const n = length;
  if (n <= 0) return [];
  const cur = Math.min(Math.max(0, current), n - 1);
  const rest: number[] = [];
  for (let i = 0; i < n; i++) if (i !== cur) rest.push(i);
  return [cur, ...shuffledCopy(rest)];
}

/** 播放中打开随机：已听过的歌保持在前，保证「上一首」回到真实听过的曲目 */
function shuffledOrderKeepingHistory(length: number, current: number): number[] {
  const n = length;
  if (n <= 0) return [];
  const cur = Math.min(Math.max(0, current), n - 1);
  const prefix: number[] = [];
  for (let i = 0; i < cur; i++) prefix.push(i);
  const rest: number[] = [];
  for (let i = cur + 1; i < n; i++) rest.push(i);
  return [...prefix, cur, ...shuffledCopy(rest)];
}

/** 当前播放顺序：非随机时为队列顺序，随机时为打乱后的下标序列（纯函数） */
function playOrder(list: Track[]): number[] {
  const n = list.length;
  if (!shuffle()) return identityOrder(n);
  const order = shuffleOrder();
  return isPermutation(order, n) ? order : identityOrder(n);
}

/** 按当前播放顺序前进 / 后退一步；到边界且不循环时返回 null */
function stepIndex(from: number, delta: 1 | -1, wrap: boolean): number | null {
  const list = queue();
  const n = list.length;
  if (n <= 0) return null;
  if (n === 1) return wrap ? from : null;
  if (!shuffle()) {
    const raw = from + delta;
    if (raw < 0 || raw >= n) return wrap ? (raw + n) % n : null;
    return raw;
  }
  const order = playOrder(list);
  const pos = order.indexOf(from);
  if (pos < 0) return null;
  const raw = pos + delta;
  if (raw < 0 || raw >= n) return wrap ? (raw + n) % n : null;
  return order[raw];
}

/** 「接下来播放」：按实际播放顺序列出当前曲目之后的队列（循环模式下会绕回队首） */
export const upcoming = computed<{ track: Track; index: number }[]>(() => {
  const list = queue();
  const n = list.length;
  if (n <= 1) return [];
  const order = playOrder(list);
  const pos = order.indexOf(index());
  if (pos < 0) return [];
  const wrap = repeat() !== "off";
  const items: { track: Track; index: number }[] = [];
  for (let k = 1; k < n; k++) {
    const raw = pos + k;
    if (raw >= n && !wrap) break;
    const idx = order[raw % n];
    const track = list[idx];
    if (track) items.push({ track, index: idx });
  }
  return items;
});

/* --------------------------------------------------------------------------
   音频播放器
   -------------------------------------------------------------------------- */
let audio: AudioPlayer | null = null;
/** 当前 AudioPlayer 对应的曲目 id，用于判断是否需要换歌 */
let audioTrackId = "";
/** 尚未执行的跳转位置（秒）：等到真正开始播放（首个 progress）后再 seek */
let pendingSeek: number | null = null;
let playSeq = 0;
let lastSaveAt = 0;

const scrobbleTracker = createScrobbleTracker({
  send: (submissions: ScrobbleSubmission[]) => scrobble(submissions),
});

function clampPosition(seconds: number, max = duration()): number {
  const s = Number.isFinite(seconds) ? seconds : 0;
  if (!(max > 0)) return Math.max(0, s);
  return Math.min(Math.max(0, s), max);
}

function syncMediaMetadata(track: Track): void {
  try {
    MediaSession.metadata = track.id
      ? { title: track.title, artist: track.artist, album: track.album }
      : null;
  } catch {
    /* 平台不支持媒体控制 */
  }
}

function syncMediaPlayback(): void {
  try {
    MediaSession.playbackState = hasCurrentTrack() ? (isPlaying() ? "playing" : "paused") : "none";
  } catch {
    /* 平台不支持媒体控制 */
  }
}

function disposeAudio(): void {
  const current = audio;
  audio = null;
  audioTrackId = "";
  pendingSeek = null;
  if (current) {
    try {
      current.dispose();
    } catch {
      /* 已释放 */
    }
  }
}

function clearAudioSource(): void {
  playSeq++;
  disposeAudio();
  audioDuration.set(0);
  buffering.set(false);
  isPlaying.set(false);
}

/** 创建（或复用）当前曲目的 AudioPlayer，并接上事件 */
function ensureAudio(track: Track): AudioPlayer | null {
  if (audio && audioTrackId === track.id) return audio;
  if (audio) disposeAudio();
  if (!track.id) return null;
  let player: AudioPlayer;
  try {
    player = new AudioPlayer(audioUrl(track.id), { volume: volume() });
  } catch {
    showToast("音频加载失败，请稍后重试");
    return null;
  }
  audio = player;
  audioTrackId = track.id;
  const isCurrent = (): boolean => audio === player;

  player.on("load", (e) => {
    if (!isCurrent()) return;
    if (Number.isFinite(e.duration) && e.duration > 0) audioDuration.set(e.duration);
  });

  player.on("progress", (e) => {
    if (!isCurrent()) return;
    if (Number.isFinite(e.duration) && e.duration > 0) audioDuration.set(e.duration);
    // 挂起的跳转等到真正开始播放（首个 progress）后再执行：
    // Windows Media Foundation 在刚加载完元数据时 SetCurrentTime 会中止初始解码，
    // 报「The audio cannot be decoded (0x80004004)」。
    if (pendingSeek != null) {
      const target = pendingSeek;
      pendingSeek = null;
      if (target > 0.05) {
        const pos = clampPosition(target, e.duration > 0 ? e.duration : duration());
        position.set(pos);
        try {
          player.seek(pos);
        } catch {
          /* 忽略非法 seek */
        }
        return;
      }
    }
    if (Number.isFinite(e.currentTime)) {
      const pos = clampPosition(e.currentTime, e.duration > 0 ? e.duration : duration());
      position.set(pos);
      scrobbleTracker.update(pos);
    }
    const now = Date.now();
    if (now - lastSaveAt >= 3000) {
      lastSaveAt = now;
      persist();
    }
  });

  player.on("buffer", (e) => {
    if (isCurrent()) buffering.set(e.buffering);
  });

  player.on("end", () => {
    if (isCurrent()) handleTrackEnd();
  });

  player.on("error", (e) => {
    if (!isCurrent()) return;
    isPlaying.set(false);
    buffering.set(false);
    syncMediaPlayback();
    // 被浏览器自动播放策略拦下时由 play() 的 catch 给出更具体的提示，播放器保留可重试
    if (e.code === "not-allowed") return;
    showToast("音频加载失败，请稍后重试");
    // 释放失败的播放器，下次点击播放会按当前位置重建并重新挂起跳转
    disposeAudio();
  });

  return player;
}

/**
 * 把当前曲目同步到 AudioPlayer。
 * @param startAt 需要跳到的位置（秒）；不换歌时也可单独传，用来做 seek
 */
function applySource(startAt: number | null): void {
  const track = currentTrack();
  if (!track.id) {
    clearAudioSource();
    syncMediaPlayback();
    return;
  }
  if (!audio || audioTrackId !== track.id) {
    disposeAudio();
    audioDuration.set(0);
    pendingSeek = startAt;
    ensureAudio(track);
  } else if (startAt != null) {
    seekAudio(startAt);
  }
  syncMediaMetadata(track);
  syncMediaPlayback();
}

/** 跳到某个时间点（秒）；播放器尚未就绪时先记下来，就绪后再跳 */
function seekAudio(seconds: number): void {
  if (!hasCurrentTrack()) return;
  const pos = clampPosition(seconds);
  position.set(pos);
  if (!audio || audioTrackId !== currentTrack().id || audio.state === "idle" || audio.state === "loading") {
    pendingSeek = pos;
    return;
  }
  try {
    audio.seek(pos);
    pendingSeek = null;
  } catch {
    pendingSeek = pos;
  }
  persist();
}

function startPlayback(): void {
  if (!hasCurrentTrack()) {
    isPlaying.set(false);
    syncMediaPlayback();
    return;
  }
  const track = currentTrack();
  const player = ensureAudio(track);
  if (!player) {
    isPlaying.set(false);
    syncMediaPlayback();
    return;
  }
  scrobbleTracker.start(track.id, track.duration);
  isPlaying.set(true);
  buffering.set(false);
  syncMediaPlayback();
  const seq = ++playSeq;
  player.play().catch((err: unknown) => {
    // 换歌 / 暂停打断上一次 play()：属于正常流程，交给后续动作决定状态
    if (audio !== player || seq !== playSeq) return;
    isPlaying.set(false);
    buffering.set(false);
    syncMediaPlayback();
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code ?? "")
        : "";
    if (code === "not-allowed") showToast("请点一下播放键开始播放");
    else showToast("音频加载失败，请稍后重试");
  });
}

function pausePlayback(): void {
  playSeq++;
  isPlaying.set(false);
  buffering.set(false);
  try {
    audio?.pause();
  } catch {
    /* 忽略 */
  }
  syncMediaPlayback();
  persist();
}

/** 从暂停恢复；若已播到结尾则从头开始 */
function resumePlayback(): void {
  if (isPlaying() || !hasCurrentTrack()) return;
  const track = currentTrack();
  if (duration() > 0 && duration() - position() < 0.05) seekAudio(0);
  if (!audio || audioTrackId !== track.id) applySource(position());
  startPlayback();
}

/* --------------------------------------------------------------------------
   动作
   -------------------------------------------------------------------------- */
/** 用一份真实曲目开始播放；source 用于持久化队列来源，random 为 true 时按随机顺序播放 */
export function playTracks(
  tracks: Track[],
  startIndex: number,
  label: string,
  source?: QueueSource,
  random = false,
): void {
  const valid = tracks.filter((track) => Boolean(track && track.id));
  if (!valid.length) return;
  const i = Math.min(Math.max(0, Math.floor(Number(startIndex) || 0)), valid.length - 1);
  scrobbleTracker.finish();
  batch(() => {
    queue.set(valid);
    index.set(i);
    sourceLabel.set(label);
    sourceKind.set(source ? source.kind : null);
    sourceId.set(source ? source.id : "");
    shuffle.set(random);
    shuffleOrder.set(random ? shuffledOrderFrom(valid.length, i) : []);
    position.set(0);
    audioDuration.set(0);
  });
  applySource(0);
  startPlayback();
  persist();
}

export function togglePlay(): void {
  if (isPlaying()) pausePlayback();
  else resumePlayback();
}

export function next(): void {
  if (!queue().length) return;
  const target = stepIndex(index(), 1, repeat() !== "off");
  if (target == null) return;
  scrobbleTracker.finish();
  batch(() => {
    index.set(target);
    position.set(0);
    audioDuration.set(0);
  });
  applySource(0);
  startPlayback();
  persist();
}

export function prev(): void {
  if (!queue().length) return;
  if (queue().length <= 1) {
    seekAudio(0);
    return;
  }
  const target = stepIndex(index(), -1, repeat() !== "off");
  if (target == null) {
    seekAudio(0);
    return;
  }
  scrobbleTracker.finish();
  const wasPlaying = isPlaying();
  batch(() => {
    index.set(target);
    position.set(0);
    audioDuration.set(0);
  });
  applySource(0);
  if (wasPlaying) startPlayback();
  persist();
}

export function seekRatio(ratio: number): void {
  const r = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  seekAudio(r * duration());
}

/** 跳到指定时间点（秒） */
export function seekTo(seconds: number): void {
  seekAudio(seconds);
}

/** 跳到队列中的某一首（队列抽屉 / 接下来播放） */
export function jumpTo(target: number): void {
  const n = queue().length;
  if (target < 0 || target >= n) return;
  if (target === index()) {
    seekAudio(0);
    return;
  }
  scrobbleTracker.finish();
  batch(() => {
    index.set(target);
    position.set(0);
    audioDuration.set(0);
  });
  applySource(0);
  startPlayback();
  persist();
}

/** 从队列中移除某一首（不能移除正在播放的） */
export function removeAt(target: number): void {
  const list = queue();
  const cur = index();
  if (target === cur || target < 0 || target >= list.length) return;
  const oldLength = list.length;
  const nextQueue = list.filter((_, i) => i !== target);
  const nextIndex = target < cur ? cur - 1 : cur;
  let nextOrder: number[] = [];
  if (shuffle()) {
    const order = shuffleOrder();
    nextOrder = isPermutation(order, oldLength)
      ? order.filter((i) => i !== target).map((i) => (i > target ? i - 1 : i))
      : shuffledOrderKeepingHistory(nextQueue.length, nextIndex);
  }
  batch(() => {
    queue.set(nextQueue);
    index.set(nextIndex);
    shuffleOrder.set(nextOrder);
  });
  persist();
}

export function toggleShuffle(): void {
  const nextShuffle = !shuffle();
  batch(() => {
    shuffle.set(nextShuffle);
    shuffleOrder.set(nextShuffle ? shuffledOrderKeepingHistory(queue().length, index()) : []);
  });
  persist();
}

export function setVolume(value: number): void {
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  volume.set(v);
  if (audio) {
    try {
      audio.volume = v;
    } catch {
      /* 忽略 */
    }
  }
  writeJSON(VOLUME_KEY, v);
}

export function cycleRepeat(): void {
  const current = repeat();
  repeat.set(current === "list" ? "one" : current === "one" ? "off" : "list");
  persist();
}

/* --------------------------------------------------------------------------
   喜欢 / 收藏同步
   -------------------------------------------------------------------------- */
function setLocalLiked(trackId: string, nextLiked: boolean): void {
  const list = liked();
  const next = nextLiked ? (list.includes(trackId) ? list : [...list, trackId]) : list.filter((id) => id !== trackId);
  liked.set(next);
  writeJSON(LIKED_KEY, next);
}

function setLocalCollectionLiked(key: string, nextLiked: boolean): void {
  const list = likedCollections();
  const next = nextLiked ? (list.includes(key) ? list : [...list, key]) : list.filter((k) => k !== key);
  likedCollections.set(next);
  writeJSON(LIKED_COLLECTIONS_KEY, next);
}

let starredGeneration = 0;

/** 从服务端拉取收藏列表并覆盖本地缓存；失败时保留本地缓存 */
export async function loadStarred(): Promise<void> {
  const generation = ++starredGeneration;
  try {
    const res = await fetchStarred();
    if (generation !== starredGeneration) return;
    const nextLiked = res.tracks.map((track) => track.id);
    const nextCollections = [
      ...res.albums.map((album) => `album:${album.id}`),
      ...res.playlists.map((playlist) => `playlist:${playlist.id}`),
      ...res.artists.map((artist) => `artist:${artist.id}`),
    ];
    batch(() => {
      liked.set(nextLiked);
      likedCollections.set(nextCollections);
    });
    writeJSON(LIKED_KEY, nextLiked);
    writeJSON(LIKED_COLLECTIONS_KEY, nextCollections);
  } catch {
    /* 失败忽略，保留本地缓存 */
  }
}

/** 退出登录时清空本地喜欢缓存 */
export function clearLikes(): void {
  starredGeneration += 1;
  liked.set([]);
  likedCollections.set([]);
  writeJSON(LIKED_KEY, []);
  writeJSON(LIKED_COLLECTIONS_KEY, []);
}

export async function toggleLike(trackId: string): Promise<boolean> {
  if (!trackId) return false;
  const next = !liked().includes(trackId);
  setLocalLiked(trackId, next);
  try {
    await setStar("song", trackId, next);
    return true;
  } catch {
    setLocalLiked(trackId, !next);
    showToast("操作失败，请稍后重试");
    return false;
  }
}

export function isLiked(trackId: string): boolean {
  return liked().includes(trackId);
}

const STAR_KINDS: readonly StarType[] = ["song", "album", "artist", "playlist"];

function parseCollectionKey(key: string): { kind: StarType; id: string } | null {
  const sep = key.indexOf(":");
  if (sep <= 0) return null;
  const kind = key.slice(0, sep) as StarType;
  const id = key.slice(sep + 1);
  if (!id || !STAR_KINDS.includes(kind)) return null;
  return { kind, id };
}

export async function toggleCollectionLike(key: string): Promise<boolean> {
  const parsed = parseCollectionKey(key);
  if (!parsed) return false;
  const next = !likedCollections().includes(key);
  setLocalCollectionLiked(key, next);
  try {
    await setStar(parsed.kind, parsed.id, next);
    return true;
  } catch {
    setLocalCollectionLiked(key, !next);
    showToast("操作失败，请稍后重试");
    return false;
  }
}

export function isCollectionLiked(key: string): boolean {
  return likedCollections().includes(key);
}

/* --------------------------------------------------------------------------
   曲终处理
   -------------------------------------------------------------------------- */
function handleTrackEnd(): void {
  const n = queue().length;
  if (!n || !hasCurrentTrack()) {
    scrobbleTracker.finish();
    isPlaying.set(false);
    syncMediaPlayback();
    persist();
    return;
  }
  if (repeat() === "one") {
    scrobbleTracker.finish();
    seekAudio(0);
    startPlayback();
    return;
  }
  const target = stepIndex(index(), 1, repeat() === "list");
  if (target != null) {
    scrobbleTracker.finish();
    batch(() => {
      index.set(target);
      position.set(0);
      audioDuration.set(0);
    });
    applySource(0);
    startPlayback();
    persist();
    return;
  }
  // 不循环：按顺序走到队尾后停下
  scrobbleTracker.finish();
  position.set(duration());
  isPlaying.set(false);
  syncMediaPlayback();
  persist();
}

/* --------------------------------------------------------------------------
   持久化
   -------------------------------------------------------------------------- */
/** 把播放队列与进度写入存储（供暂停、换歌、定时与退后台时调用） */
export function persist(): void {
  const list = queue();
  const tracks: Record<string, Track> = {};
  for (const track of list) tracks[track.id] = track;
  const data: PersistedPlayer = {
    queue: list.map((track) => track.id),
    index: index(),
    position: Math.round(position() * 10) / 10,
    shuffle: shuffle(),
    shuffleOrder: shuffle() ? shuffleOrder() : undefined,
    repeat: repeat(),
    sourceLabel: sourceLabel(),
    sourceKind: sourceKind() ?? undefined,
    sourceId: sourceId() || undefined,
    tracks,
  };
  writeJSON(PLAYER_KEY, data);
}

export function persistForBackground(): void {
  if (hasCurrentTrack()) persist();
}

function isTrackSnapshot(value: unknown): value is Track {
  return Boolean(value) && typeof value === "object" && typeof (value as { id?: unknown }).id === "string";
}

/** 从存储里读出的数据恢复队列（校验失败时保持为空队列） */
export function hydratePlayer(raw: unknown): void {
  if (!isRecord(raw) || !isStringArray(raw.queue)) return;
  const rawTracks = isRecord(raw.tracks) ? raw.tracks : {};
  const snapshot: Record<string, Track> = {};
  for (const [id, track] of Object.entries(rawTracks)) {
    if (isTrackSnapshot(track)) snapshot[id] = track;
  }
  const restored: Track[] = [];
  for (const id of raw.queue) {
    const track = snapshot[id];
    if (track) restored.push(track);
  }
  if (!restored.length) return;

  const restoredIndex = Math.min(Math.max(0, Math.floor(Number(raw.index) || 0)), restored.length - 1);
  const track = restored[restoredIndex];
  const rawPos = Number(raw.position) || 0;
  const maxPos = track && track.duration > 0 ? track.duration : Math.max(0, rawPos);
  let restoredPos = Math.min(Math.max(0, rawPos), maxPos);
  // 上次听到结尾：下次从开头开始，而不是停在一首"已播完"的歌上
  if (track && track.duration > 1 && restoredPos >= track.duration - 1) restoredPos = 0;

  const restoredShuffle = Boolean(raw.shuffle);
  const order = isPermutation(raw.shuffleOrder, restored.length) ? (raw.shuffleOrder as number[]).slice() : [];
  batch(() => {
    queue.set(restored);
    index.set(restoredIndex);
    position.set(restoredPos);
    audioDuration.set(0);
    isPlaying.set(false);
    shuffle.set(restoredShuffle);
    shuffleOrder.set(restoredShuffle ? order : []);
    repeat.set(raw.repeat === "one" || raw.repeat === "off" ? raw.repeat : "list");
    sourceLabel.set(typeof raw.sourceLabel === "string" ? raw.sourceLabel : "");
    sourceKind.set(raw.sourceKind === "playlist" || raw.sourceKind === "album" ? raw.sourceKind : null);
    sourceId.set(typeof raw.sourceId === "string" ? raw.sourceId : "");
  });
}

/** 启动时从 Storage 读取队列、进度、音量与喜欢缓存 */
export async function initPlayerFromStorage(): Promise<void> {
  const [playerRaw, volumeRaw, likedRaw, collectionsRaw] = await Promise.all([
    getItem(PLAYER_KEY),
    getItem(VOLUME_KEY),
    getItem(LIKED_KEY),
    getItem(LIKED_COLLECTIONS_KEY),
  ]);
  const volParsed = parseJSON(volumeRaw);
  const volNumber = typeof volParsed === "number" ? volParsed : NaN;
  if (Number.isFinite(volNumber)) volume.set(Math.min(1, Math.max(0, volNumber)));

  const parsedLiked = parseJSON(likedRaw);
  if (isStringArray(parsedLiked)) liked.set(parsedLiked);
  const parsedCollections = parseJSON(collectionsRaw);
  if (isStringArray(parsedCollections)) likedCollections.set(parsedCollections);

  hydratePlayer(parseJSON(playerRaw));
}

/** 接入系统媒体控制（播放 / 暂停 / 停止） */
export function initPlayerActions(): void {
  try {
    MediaSession.setActionHandler("play", () => resumePlayback());
    MediaSession.setActionHandler("pause", () => pausePlayback());
    MediaSession.setActionHandler("stop", () => {
      scrobbleTracker.finish();
      pausePlayback();
      seekAudio(0);
    });
  } catch {
    /* 平台不支持媒体控制 */
  }
  if (hasCurrentTrack()) {
    syncMediaMetadata(currentTrack());
    syncMediaPlayback();
  }
}

/** 退出登录：停止播放并清空队列、喜欢缓存与持久化数据 */
export function resetPlayerOnLogout(): void {
  playSeq++;
  scrobbleTracker.finish();
  clearAudioSource();
  batch(() => {
    queue.set([]);
    index.set(0);
    position.set(0);
    shuffle.set(false);
    shuffleOrder.set([]);
    repeat.set("list");
    sourceLabel.set("");
    sourceKind.set(null);
    sourceId.set("");
  });
  clearLikes();
  removeItem(PLAYER_KEY);
  try {
    MediaSession.metadata = null;
    MediaSession.playbackState = "none";
  } catch {
    /* 忽略 */
  }
  queueSheetOpen.set(false);
}

/** 单元测试用：重置模块内音频引用（不触碰存储） */
export function __resetPlaybackForTest(): void {
  playSeq++;
  disposeAudio();
  lastSaveAt = 0;
}
