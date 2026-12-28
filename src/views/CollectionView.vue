<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import type { Track } from '@/api/music'
import { useOverlay } from '@/composables/useOverlay'
import { formatTime, formatTotalDuration } from '@/lib/format'
import { allTracksCached, cacheTracks, removeCachedTracks } from '@/lib/offlineAudio'
import { loadAlbumDetail, loadPlaylistDetail } from '@/stores/catalog'
import {
  currentTrack,
  isCollectionLiked,
  playerState,
  playTracks,
  toggleCollectionLike,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import EqBars from '@/components/EqBars.vue'
import MiniPlayer from '@/components/MiniPlayer.vue'

const props = defineProps<{ kind: 'playlist' | 'album'; id: string }>()

const router = useRouter()
const { close } = useOverlay('/')
const loading = ref(true)
const error = ref('')
const downloaded = ref(false)
const downloading = ref(false)
const downloadPercent = ref(0)

interface CollectionVM {
  title: string
  eyebrow: string
  pill: string
  coverArt?: string
  curator: string
  metaTop: string
  metaBottom: string
  tracks: Track[]
  ids: string[]
  label: string
  likeKey: string
}

const vm = ref<CollectionVM | null>(null)
let requestId = 0

async function loadDetail(): Promise<void> {
  const currentRequest = ++requestId
  loading.value = true
  error.value = ''
  vm.value = null
  downloaded.value = false
  downloading.value = false
  downloadPercent.value = 0

  try {
    let next: CollectionVM
    if (props.kind === 'playlist') {
      const { playlist, tracks } = await loadPlaylistDetail(props.id)
      const total = tracks.reduce((sum, t) => sum + t.duration, 0)
      const title = playlist.title
      next = {
        title,
        eyebrow: playlist.comment?.trim() || 'PLAYLIST · 歌单',
        pill: '歌单',
        coverArt: playlist.coverArt || tracks[0]?.coverArt,
        curator: playlist.owner || 'Navidrome',
        metaTop: `${tracks.length} 首 · ${formatTotalDuration(total)}`,
        metaBottom: playlist.public ? '公开歌单' : '私人歌单',
        tracks,
        ids: tracks.map((t) => t.id),
        label: `来自歌单 · ${title.replace(/\n/g, ' ')}`,
        likeKey: `playlist:${props.id}`,
      }
    } else {
      const { album, songs } = await loadAlbumDetail(props.id)
      const total = songs.reduce((sum, t) => sum + t.duration, 0)
      const title = album.title
      next = {
        title,
        eyebrow: 'ALBUM' + (album.year ? ` · ${album.year}` : ''),
        pill: '专辑',
        coverArt: album.coverArt || songs[0]?.coverArt,
        curator: album.artist,
        metaTop: `${songs.length} 首 · ${formatTotalDuration(total)}`,
        metaBottom: album.year ? `${album.year} 年发行` : album.genre || '专辑',
        tracks: songs,
        ids: songs.map((t) => t.id),
        label: `来自专辑《${title}》`,
        likeKey: `album:${props.id}`,
      }
    }

    if (currentRequest !== requestId) return
    vm.value = next
    const cached = await allTracksCached(next.ids).catch(() => false)
    if (currentRequest !== requestId) return
    downloaded.value = cached
  } catch (e) {
    if (currentRequest !== requestId) return
    error.value = e instanceof ApiError ? e.message : `无法加载${props.kind === 'playlist' ? '歌单' : '专辑'}`
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

watch(
  () => [props.kind, props.id],
  () => {
    void loadDetail()
  },
)

onMounted(() => {
  void loadDetail()
})

const likedCollection = computed(() => (vm.value ? isCollectionLiked(vm.value.likeKey) : false))

function goNowPlaying(): void {
  void router.push({ name: 'now-playing' })
}

function playAll(): void {
  if (!vm.value || !vm.value.tracks.length) return
  playTracks(vm.value.tracks, 0, vm.value.label, { kind: props.kind, id: props.id })
  goNowPlaying()
}

function shuffleAll(): void {
  if (!vm.value || !vm.value.tracks.length) return
  if (!playerState.shuffle) toggleShuffle()
  const start = Math.floor(Math.random() * vm.value.tracks.length)
  playTracks(vm.value.tracks, start, vm.value.label, { kind: props.kind, id: props.id })
  goNowPlaying()
}

function playAt(index: number): void {
  if (!vm.value) return
  playTracks(vm.value.tracks, index, vm.value.label, { kind: props.kind, id: props.id })
  goNowPlaying()
}

async function toggleDownload(): Promise<void> {
  if (!vm.value || downloading.value) return
  const request = requestId
  const ids = vm.value.ids
  if (!ids.length) return

  if (downloaded.value) {
    await removeCachedTracks(ids).catch(() => {})
    if (request !== requestId) return
    downloaded.value = false
    showToast('已取消下载，离线缓存已清除')
    return
  }

  downloading.value = true
  downloadPercent.value = 0
  try {
    await cacheTracks(ids, (done, total) => {
      if (request !== requestId) return
      downloadPercent.value = Math.round((done / total) * 100)
    })
    if (request !== requestId) return
    downloaded.value = true
    showToast(`已下载 ${ids.length} 首，没有网络也能听`)
  } catch {
    if (request !== requestId) return
    downloaded.value = false
    // 已下载的部分保留：下次进来按钮仍显示「未完全下载」，可再次点击续传
    showToast('下载中断，请检查网络后重试')
  } finally {
    if (request === requestId) downloading.value = false
  }
}

async function toggleLikeCollection(): Promise<void> {
  if (!vm.value || !vm.value.likeKey) return
  const key = vm.value.likeKey
  const ok = await toggleCollectionLike(key)
  if (!ok) return // 失败提示由 toggleCollectionLike 内部统一处理
  if (vm.value?.likeKey !== key) return
  showToast(isCollectionLiked(key) ? '已收藏' : '已取消收藏')
}
</script>

<template>
  <div class="screen pl-screen">
    <template v-if="loading">
      <div class="empty-state">
        <b>正在加载…</b>
      </div>
    </template>

    <div v-else-if="error" class="empty-state">
      <b>加载失败</b>
      <p>{{ error }}</p>
      <button type="button" class="btn-primary" @click="loadDetail">重试</button>
    </div>

    <template v-else-if="vm">
      <div class="ambient ambient-hero" aria-hidden="true">
        <AlbumArt :cover-art="vm.coverArt" :art="'night'" />
        <i class="ambient-shade"></i>
      </div>

      <div class="pl-scroll">
      <div class="subbar">
        <button type="button" class="iconbtn" aria-label="返回" @click="close">
          <AppIcon name="i-chev-left" :size="24" />
        </button>
        <div class="subbar-actions">
          <button type="button" class="iconbtn" aria-label="分享" @click="showToast('分享文案已复制（示例）')">
            <AppIcon name="i-share" :size="20" />
          </button>
          <button type="button" class="iconbtn" aria-label="更多" @click="showToast('示例数据：更多操作暂未开放')">
            <AppIcon name="i-more" :size="21" />
          </button>
        </div>
      </div>

      <div class="pl-hero">
        <Cover :cover-art="vm.coverArt" :art="'night'" :size="134" :radius="24">
          <span class="cover-pill">{{ vm.pill }}</span>
        </Cover>
        <div class="pl-info">
          <p class="eyebrow accent">{{ vm.eyebrow }}</p>
          <h2>{{ vm.title }}</h2>
          <div class="pl-creator">
            <span class="avatar xs">{{ vm.curator.slice(0, 1) }}</span>
            <b>{{ vm.curator }}</b>
          </div>
          <p class="pl-meta">{{ vm.metaTop }}<br />{{ vm.metaBottom }}</p>
        </div>
      </div>

      <div class="pl-actions">
        <button type="button" class="btn-primary lg" @click="playAll">
          <AppIcon name="i-play" :size="18" />播放全部
        </button>
        <button type="button" class="iconbtn round-50" aria-label="随机播放" @click="shuffleAll">
          <AppIcon name="i-shuffle" :size="20" />
        </button>
        <button
          type="button"
          class="iconbtn round-50"
          :class="{ 'is-on': downloaded }"
          :disabled="downloading"
          :aria-label="downloading ? `正在下载 ${downloadPercent}%` : downloaded ? '已下载，点击取消' : '下载（离线缓存）'"
          :aria-pressed="downloaded"
          :title="downloading ? `正在下载 ${downloadPercent}%` : downloaded ? '已下载，可离线播放' : '下载，离线也能听'"
          @click="toggleDownload"
        >
          <AppIcon :name="downloaded ? 'i-check' : 'i-download'" :size="20" />
        </button>
        <button
          type="button"
          class="iconbtn round-50"
          :class="{ 'is-on': likedCollection }"
          :aria-label="likedCollection ? '取消收藏' : '收藏'"
          :aria-pressed="likedCollection"
          @click="toggleLikeCollection"
        >
          <AppIcon :name="likedCollection ? 'i-heart-fill' : 'i-heart'" :size="20" />
        </button>
      </div>

      <ul class="pl-tracks">
        <li
          v-for="(t, i) in vm.tracks"
          :key="`${i}-${t.id}`"
          :class="{ 'is-playing': currentTrack.id === t.id }"
          role="button"
          tabindex="0"
          :aria-label="`播放 ${t.title} - ${t.artist}`"
          @click="playAt(i)"
          @keydown.enter.prevent="playAt(i)"
          @keydown.space.prevent="playAt(i)"
        >
          <span class="pl-idx">
            <EqBars v-if="currentTrack.id === t.id && playerState.isPlaying" size="sm" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          <Cover :cover-art="t.coverArt" :art="'night'" :size="44" :radius="12" />
          <div class="pl-text">
            <h4>{{ t.title }}</h4>
            <p>{{ t.artist }} · {{ t.album }}</p>
          </div>
          <span class="pl-dur">{{ formatTime(t.duration) }}</span>
        </li>
      </ul>
    </div>

      <div class="dock dock-sub">
        <MiniPlayer secondary="queue" />
      </div>
    </template>

    <div v-else class="empty-state">
      <b>没有找到这个{{ kind === 'playlist' ? '歌单' : '专辑' }}</b>
      <p>它可能已经被移除了，去音乐库看看别的吧。</p>
      <RouterLink class="btn-primary" to="/library">去音乐库</RouterLink>
    </div>
  </div>
</template>
