<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ApiError } from '@/api/client'
import { fetchLyrics, type Lyrics, type LyricsLine } from '@/api/music'
import { useDesktop } from '@/composables/useDesktop'
import { useOverlay } from '@/composables/useOverlay'
import { captureLyricsReturnMorph, consumeLyricsMorph } from '@/lib/morph'
import { activeLyricIndex, lyricSeekTime } from '@/lib/lyrics'
import { formatTime } from '@/lib/format'
import {
  currentTrack,
  duration,
  hasCurrentTrack,
  isLiked,
  next,
  playerState,
  prev,
  progress,
  remaining,
  seekRatio,
  seekTo,
  toggleLike,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import WaveBar from '@/components/WaveBar.vue'

const isDesktop = useDesktop()
const { close } = useOverlay('/now-playing')
const rootEl = ref<HTMLElement | null>(null)

const lyrics = ref<Lyrics | null>(null)
const loading = ref(false)
const error = ref('')
const showTranslation = ref(true)

const lines = computed<LyricsLine[]>(() => lyrics.value?.lines ?? [])

const hasTranslation = computed(() =>
  lines.value.some((line) => typeof line.translation === 'string' && line.translation.length > 0),
)

const liked = computed(() => hasCurrentTrack.value && isLiked(currentTrack.value.id))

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
  if (rootEl.value) consumeLyricsMorph(rootEl.value)
  void nextTick(() => centerActive(false))
})

onBeforeRouteLeave((to) => {
  if (to.name === 'now-playing' && rootEl.value) {
    captureLyricsReturnMorph(rootEl.value, isDesktop.value)
  }
})

function lineClass(i: number): string {
  if (i < activeIndex.value) return 'is-past'
  if (i === activeIndex.value) return 'is-active'
  return 'is-next'
}

function seekLine(i: number): void {
  seekTo(lyricSeekTime(lines.value, i, duration.value))
}

function onToggleLike(): void {
  if (hasCurrentTrack.value) void toggleLike(currentTrack.value.id)
}
</script>

<template>
  <!-- PC 端沉浸歌词：左侧完整播放控制与黑胶封面，右侧毛玻璃歌词面板 -->
  <div v-if="isDesktop" ref="rootEl" class="screen ly-screen d-ly-screen ly-screen-desktop">
    <div class="ambient ambient-art ambient-deep" aria-hidden="true">
      <AlbumArt :cover-art="currentTrack.coverArt" :art="'night'" />
      <i class="ambient-shade"></i>
    </div>

    <header class="di-top">
      <button type="button" class="btn-ghost" @click="close">
        <AppIcon name="i-chev-left" :size="18" />
        <span>返回</span>
      </button>
      <div class="di-top-mid">
        <p class="eyebrow">正在播放 · LYRICS</p>
        <p>{{ hasCurrentTrack ? playerState.sourceLabel || currentTrack.album : '暂无歌曲' }}</p>
      </div>
      <div class="di-top-right">
        <button type="button" class="iconbtn round-40" aria-label="分享" @click="showToast('分享文案已复制（示例）')">
          <AppIcon name="i-share" :size="18" />
        </button>
      </div>
    </header>

    <div class="di-body">
      <section class="di-left" aria-label="当前歌曲">
        <div class="di-cover">
          <div class="disc" :class="{ 'is-paused': !playerState.isPlaying }" aria-hidden="true"><i></i></div>
          <Cover :cover-art="currentTrack.coverArt" :art="'night'" size="340" :radius="30" />
        </div>

        <div class="di-info">
          <h2>{{ hasCurrentTrack ? currentTrack.title : '还没有播放中的歌曲' }}</h2>
          <p v-if="hasCurrentTrack">
            {{ currentTrack.artist }} <span>·</span> 专辑《{{ currentTrack.album }}》
          </p>
          <p v-else>去音乐库挑一首喜欢的歌，或从首页心情歌单开始播放。</p>
        </div>

        <div class="di-wave">
          <WaveBar
            :progress="progress"
            :bars="56"
            :seed="3"
            label="播放进度"
            :interactive="hasCurrentTrack"
            @seek="seekRatio"
          />
          <div class="wave-times">
            <span class="is-cur">{{ formatTime(hasCurrentTrack ? playerState.position : 0) }}</span>
            <span>-{{ formatTime(hasCurrentTrack ? remaining : 0) }}</span>
          </div>
        </div>

        <div class="di-controls">
          <button
            type="button"
            class="ctrl"
            :class="{ 'is-on': playerState.shuffle }"
            aria-label="随机播放"
            :aria-pressed="playerState.shuffle"
            :disabled="!hasCurrentTrack"
            @click="toggleShuffle"
          >
            <AppIcon name="i-shuffle" :size="20" />
          </button>
          <button type="button" class="ctrl" aria-label="上一首" :disabled="!hasCurrentTrack" @click="prev">
            <AppIcon name="i-prev" :size="28" />
          </button>
          <button
            type="button"
            class="play-big di-play"
            :aria-label="playerState.isPlaying ? '暂停' : '播放'"
            :disabled="!hasCurrentTrack"
            @click="togglePlay"
          >
            <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="26" />
          </button>
          <button type="button" class="ctrl" aria-label="下一首" :disabled="!hasCurrentTrack" @click="next">
            <AppIcon name="i-next" :size="28" />
          </button>
          <button type="button" class="ctrl" aria-label="分享" @click="showToast('分享文案已复制（示例）')">
            <AppIcon name="i-share" :size="20" />
          </button>
        </div>

        <div class="di-utils">
          <button
            type="button"
            :class="{ 'is-liked': liked }"
            :aria-label="liked ? '取消喜欢' : '喜欢'"
            :aria-pressed="liked"
            :disabled="!hasCurrentTrack"
            @click="onToggleLike"
          >
            <AppIcon :name="liked ? 'i-heart-fill' : 'i-heart'" :size="16" />
            <span>{{ liked ? '已喜欢' : '喜欢' }}</span>
          </button>
          <button type="button" @click="showToast('定时关闭暂未开放')">
            <AppIcon name="i-timer" :size="16" /><span>定时</span>
          </button>
          <button type="button" @click="showToast('分享文案已复制（示例）')">
            <AppIcon name="i-share" :size="16" /><span>分享</span>
          </button>
        </div>
      </section>

      <section class="di-lyrics" aria-label="歌词">
        <div class="di-lyrics-head">
          <div>
            <p class="eyebrow accent">LYRICS</p>
            <h3>歌词</h3>
          </div>
          <div class="di-lyrics-tools">
            <button
              v-if="hasTranslation"
              type="button"
              class="pill-toggle"
              :class="{ 'is-on': showTranslation }"
              :aria-pressed="showTranslation"
              title="显示 / 隐藏翻译"
              @click="showTranslation = !showTranslation"
            >
              译<sup>文</sup>
            </button>
          </div>
        </div>

        <div
          ref="lyricsEl"
          class="lyrics lyrics-desktop"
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
              <small v-if="showTranslation && line.translation">{{ line.translation }}</small>
            </button>
          </template>
        </div>

        <div class="di-lyrics-foot">
          <span>{{ hasCurrentTrack ? `${currentTrack.artist} · ${currentTrack.album}` : 'SHIYIN' }}</span>
          <span>点击任意一句跳转到该句</span>
        </div>
      </section>
    </div>
  </div>

  <!-- 移动端歌词 -->
  <div v-else ref="rootEl" class="screen ly-screen">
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
