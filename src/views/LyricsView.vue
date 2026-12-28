<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import { fetchLyrics, type Lyrics, type LyricsLine } from '@/api/music'
import { useOverlay } from '@/composables/useOverlay'
import { activeLyricIndex, lyricSeekTime } from '@/lib/lyrics'
import {
  currentTrack,
  duration,
  hasCurrentTrack,
  next,
  playerState,
  prev,
  progress,
  seekRatio,
  seekTo,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import WaveBar from '@/components/WaveBar.vue'

const { close } = useOverlay('/now-playing')

const lyrics = ref<Lyrics | null>(null)
const loading = ref(false)
const error = ref('')

const lines = computed<LyricsLine[]>(() => lyrics.value?.lines ?? [])

const hasTranslation = computed(() =>
  lines.value.some((line) => typeof line.translation === 'string' && line.translation.length > 0),
)

let requestId = 0

async function loadLyrics(): Promise<void> {
  const currentRequest = ++requestId
  error.value = ''
  lyrics.value = null

  if (!hasCurrentTrack.value) {
    loading.value = false
    return
  }

  loading.value = true
  try {
    const result = await fetchLyrics(currentTrack.value.id)
    if (currentRequest !== requestId) return
    lyrics.value = result
  } catch (e) {
    if (currentRequest !== requestId) return
    if (e instanceof ApiError && (e.status === 404 || e.code === 'not_found')) {
      lyrics.value = { synced: false, lines: [] }
      return
    }
    error.value = e instanceof ApiError ? e.message : '歌词加载失败'
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

watch(
  () => currentTrack.value.id,
  () => {
    void loadLyrics()
  },
  { immediate: true },
)

const activeIndex = computed(() => activeLyricIndex(lines.value, playerState.position, duration.value))

const stateMessage = computed(() => {
  if (!hasCurrentTrack.value) return '当前没有播放中的歌曲'
  if (loading.value) return '正在加载歌词…'
  if (error.value) return ''
  if (lines.value.length === 0) return '这首歌暂时没有歌词'
  return ''
})

const lyricsEl = ref<HTMLElement | null>(null)

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** 把当前句滚动到歌词区中央 */
function centerActive(smooth = true): void {
  const box = lyricsEl.value
  if (!box) return
  const el = box.querySelector<HTMLElement>('.ly.is-active')
  if (!el) return
  const top = el.offsetTop - (box.clientHeight - el.offsetHeight) / 2
  box.scrollTo({ top: Math.max(0, top), behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' })
}

watch(activeIndex, () => {
  void nextTick(() => centerActive(true))
})

watch(lines, () => {
  void nextTick(() => centerActive(false))
})

watch(
  () => currentTrack.value.id,
  () => {
    void nextTick(() => centerActive(false))
  },
)

onMounted(() => {
  void nextTick(() => centerActive(false))
})

function lineClass(i: number): string {
  if (i < activeIndex.value) return 'is-past'
  if (i === activeIndex.value) return 'is-active'
  return 'is-next'
}

function seekLine(i: number): void {
  seekTo(lyricSeekTime(lines.value, i, duration.value))
}
</script>

<template>
  <div class="screen ly-screen">
    <div class="ambient ambient-art ambient-deep" aria-hidden="true">
      <AlbumArt :cover-art="currentTrack.coverArt" :art="'night'" />
      <i class="ambient-shade"></i>
    </div>

    <div class="np-head">
      <button type="button" class="iconbtn" aria-label="收起歌词" @click="close">
        <AppIcon name="i-chev-down" :size="24" />
      </button>
      <div class="np-head-title">
        <p class="eyebrow">歌词 · LYRICS</p>
        <p>{{ currentTrack.title }}</p>
      </div>
      <button type="button" class="iconbtn" aria-label="分享" @click="showToast('分享文案已复制（示例）')">
        <AppIcon name="i-share" :size="21" />
      </button>
    </div>

    <div class="ly-chip">
      <Cover :cover-art="currentTrack.coverArt" :art="'night'" :size="46" :radius="13" />
      <div class="ly-chip-text">
        <h4>{{ currentTrack.title }}</h4>
        <p>{{ currentTrack.artist }} · {{ currentTrack.album }}</p>
      </div>
      <span v-if="hasTranslation" class="ly-chip-tag" aria-hidden="true">译</span>
    </div>

    <div
      ref="lyricsEl"
      class="lyrics"
      :class="{ 'is-empty': stateMessage !== '' || error !== '' }"
      role="group"
      aria-label="歌词（点击某句可跳转）"
    >
      <template v-if="error">
        <p class="q-empty">歌词加载失败</p>
        <p v-if="error !== '歌词加载失败'" class="ly-error-detail">{{ error }}</p>
        <button type="button" class="ly-retry" @click="loadLyrics">重试</button>
      </template>
      <p v-else-if="stateMessage" class="q-empty">{{ stateMessage }}</p>
      <template v-else>
        <button
          v-for="(line, i) in lines"
          :key="`${currentTrack.id}-${i}`"
          type="button"
          class="ly"
          :class="lineClass(i)"
          :aria-current="i === activeIndex ? 'true' : undefined"
          @click="seekLine(i)"
        >
          <span>{{ line.text }}</span>
          <small v-if="line.translation">{{ line.translation }}</small>
        </button>
      </template>
    </div>

    <div class="ly-bottom">
      <WaveBar class="wave-sm" :progress="progress" :bars="60" :seed="6" label="播放进度" @seek="seekRatio" />
      <div class="ly-controls">
        <button
          type="button"
          class="ctrl sm"
          :class="{ 'is-on': playerState.shuffle }"
          aria-label="随机播放"
          :aria-pressed="playerState.shuffle"
          @click="toggleShuffle"
        >
          <AppIcon name="i-shuffle" :size="18" />
        </button>
        <button type="button" class="ctrl" aria-label="上一首" @click="prev">
          <AppIcon name="i-prev" :size="26" />
        </button>
        <button type="button" class="play-mid" :aria-label="playerState.isPlaying ? '暂停' : '播放'" @click="togglePlay">
          <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="22" />
        </button>
        <button type="button" class="ctrl" aria-label="下一首" @click="next">
          <AppIcon name="i-next" :size="26" />
        </button>
        <button type="button" class="ctrl sm" aria-label="定时关闭" @click="showToast('示例数据：定时关闭暂未开放')">
          <AppIcon name="i-timer" :size="18" />
        </button>
      </div>
    </div>
  </div>
</template>
