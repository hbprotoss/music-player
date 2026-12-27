<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useOverlay } from '@/composables/useOverlay'
import type { ArtId, Track } from '@/data/catalog'
import { albumById, playlistById, tracksOf } from '@/data/catalog'
import { formatTime, formatTotalDuration } from '@/lib/format'
import { allTracksCached, cacheTracks, removeCachedTracks } from '@/lib/offlineAudio'
import {
  currentTrack,
  isCollectionLiked,
  playQueue,
  playerState,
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
const downloaded = ref(false)
const downloading = ref(false)
const downloadPercent = ref(0)

interface CollectionVM {
  title: string
  eyebrow: string
  pill: string
  art: ArtId
  curator: string
  metaTop: string
  metaBottom: string
  tracks: Track[]
  ids: string[]
  label: string
  likeKey: string
}

const vm = computed<CollectionVM | null>(() => {
  if (props.kind === 'playlist') {
    const p = playlistById(props.id)
    if (!p) return null
    const ts = tracksOf(p.trackIds)
    const total = ts.reduce((sum, t) => sum + t.duration, 0)
    return {
      title: p.title,
      eyebrow: p.eyebrow,
      pill: '歌单',
      art: p.art,
      curator: p.curator,
      metaTop: `${ts.length} 首 · ${formatTotalDuration(total)}`,
      metaBottom: p.saves,
      tracks: ts,
      ids: ts.map((t) => t.id),
      label: `来自歌单 · ${p.title.replace(/\n/g, ' ')}`,
      likeKey: `playlist:${p.id}`,
    }
  }
  const a = albumById(props.id)
  if (!a) return null
  const ts = tracksOf(a.trackIds)
  const total = ts.reduce((sum, t) => sum + t.duration, 0)
  return {
    title: a.title,
    eyebrow: `ALBUM · ${a.year}`,
    pill: '专辑',
    art: a.art,
    curator: a.artist,
    metaTop: `${ts.length} 首 · ${formatTotalDuration(total)}`,
    metaBottom: `${a.year} 年发行`,
    tracks: ts,
    ids: ts.map((t) => t.id),
    label: `来自专辑《${a.title}》`,
    likeKey: `album:${a.id}`,
  }
})

const likedCollection = computed(() => (vm.value ? isCollectionLiked(vm.value.likeKey) : false))

function goNowPlaying(): void {
  void router.push({ name: 'now-playing' })
}

function playAll(): void {
  if (!vm.value || !vm.value.ids.length) return
  playQueue(vm.value.ids, 0, vm.value.label)
  goNowPlaying()
}

function shuffleAll(): void {
  if (!vm.value || !vm.value.ids.length) return
  if (!playerState.shuffle) toggleShuffle()
  const start = Math.floor(Math.random() * vm.value.ids.length)
  playQueue(vm.value.ids, start, vm.value.label)
  goNowPlaying()
}

function playAt(index: number): void {
  if (!vm.value) return
  playQueue(vm.value.ids, index, vm.value.label)
  goNowPlaying()
}

async function toggleDownload(): Promise<void> {
  if (!vm.value || downloading.value) return
  const ids = vm.value.ids

  if (downloaded.value) {
    await removeCachedTracks(ids).catch(() => {})
    downloaded.value = false
    showToast('已取消下载，离线缓存已清除')
    return
  }

  downloading.value = true
  downloadPercent.value = 0
  try {
    await cacheTracks(ids, (done, total) => {
      downloadPercent.value = Math.round((done / total) * 100)
    })
    downloaded.value = true
    showToast(`已下载 ${ids.length} 首，没有网络也能听`)
  } catch {
    downloaded.value = false
    // 已下载的部分保留：下次进来按钮仍显示「未完全下载」，可再次点击续传
    showToast('下载中断，请检查网络后重试')
  } finally {
    downloading.value = false
  }
}

onMounted(async () => {
  if (!vm.value) return
  downloaded.value = await allTracksCached(vm.value.ids).catch(() => false)
})

function toggleLikeCollection(): void {
  if (!vm.value) return
  toggleCollectionLike(vm.value.likeKey)
  showToast(likedCollection.value ? '已收藏' : '已取消收藏')
}
</script>

<template>
  <div class="screen pl-screen">
    <template v-if="vm">
      <div class="ambient ambient-hero" aria-hidden="true">
        <AlbumArt :art="vm.art" />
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
        <Cover :art="vm.art" :size="134" :radius="24">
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
          :key="t.id"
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
          <Cover :art="t.art" :size="44" :radius="12" />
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
