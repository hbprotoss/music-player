<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useOverlay } from '@/composables/useOverlay'
import { lyricsFor } from '@/data/catalog'
import {
  currentTrack,
  next,
  playerState,
  prev,
  progress,
  seekRatio,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import WaveBar from '@/components/WaveBar.vue'

const { close } = useOverlay('/now-playing')

const lines = computed(() => lyricsFor(currentTrack.value))

/** 按播放进度把歌词均分：进度 43% 落在第 5 句（与设计稿一致） */
const activeIndex = computed(() => {
  const n = lines.value.length
  return Math.min(n - 1, Math.max(0, Math.floor(progress.value * n)))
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
  seekRatio((i + 0.5) / lines.value.length)
}
</script>

<template>
  <div class="screen ly-screen">
    <div class="ambient ambient-art ambient-deep" aria-hidden="true">
      <AlbumArt :art="currentTrack.art" />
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
      <Cover :art="currentTrack.art" :size="46" :radius="13" />
      <div class="ly-chip-text">
        <h4>{{ currentTrack.title }}</h4>
        <p>{{ currentTrack.artist }} · {{ currentTrack.album }}</p>
      </div>
      <span class="ly-chip-tag" aria-hidden="true">译</span>
    </div>

    <div ref="lyricsEl" class="lyrics" role="group" aria-label="歌词（点击某句可跳转）">
      <button
        v-for="(line, i) in lines"
        :key="`${currentTrack.id}-${i}`"
        type="button"
        class="ly"
        :class="lineClass(i)"
        :aria-current="i === activeIndex ? 'true' : undefined"
        @click="seekLine(i)"
      >
        {{ line }}
      </button>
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
