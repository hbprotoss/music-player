<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { formatTime } from '@/lib/format'
import {
  currentTrack,
  cycleRepeat,
  hasCurrentTrack,
  isLiked,
  next,
  playerState,
  prev,
  progress,
  remaining,
  seekRatio,
  setVolume,
  toggleLike,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AppIcon from './AppIcon.vue'
import Cover from './Cover.vue'
import QueueSheet from './QueueSheet.vue'
import WaveBar from './WaveBar.vue'

const router = useRouter()
const queueOpen = ref(false)

const liked = computed(() => hasCurrentTrack.value && isLiked(currentTrack.value.id))
const repeatLabel = computed(() => {
  if (playerState.repeat === 'one') return '单曲循环'
  if (playerState.repeat === 'off') return '不循环'
  return '列表循环'
})

function openLyrics(): void {
  if (!hasCurrentTrack.value) return
  void router.push({ name: 'lyrics' })
}

function openNowPlaying(): void {
  if (hasCurrentTrack.value) void router.push({ name: 'now-playing' })
}

function onLike(): void {
  if (hasCurrentTrack.value) void toggleLike(currentTrack.value.id)
}

function onVolume(e: Event): void {
  const input = e.target as HTMLInputElement
  setVolume(Number(input.value) / 100)
}

function closeQueue(): void {
  queueOpen.value = false
}
</script>

<template>
  <footer class="d-player" aria-label="播放控制">
    <div class="dp-left">
      <template v-if="hasCurrentTrack">
        <button type="button" class="dp-cover-btn" aria-label="打开正在播放" @click="openNowPlaying">
          <Cover :cover-art="currentTrack.coverArt" :art="'night'" :size="52" :radius="14" />
        </button>
        <button type="button" class="dp-text" aria-label="打开正在播放" @click="openNowPlaying">
          <b>{{ currentTrack.title }}</b>
          <small>{{ currentTrack.artist }} · {{ currentTrack.album }}</small>
        </button>
        <button
          type="button"
          class="iconbtn round-36 dp-like"
          :class="{ 'is-liked': liked }"
          :aria-label="liked ? '取消喜欢' : '喜欢'"
          :aria-pressed="liked"
          @click="onLike"
        >
          <AppIcon :name="liked ? 'i-heart-fill' : 'i-heart'" :size="17" />
        </button>
      </template>
      <p v-else class="dp-empty">选一首歌，开始今天的聆听</p>
    </div>

    <div class="dp-center">
      <div class="dp-controls">
        <button
          type="button"
          class="ctrl sm"
          :class="{ 'is-on': playerState.shuffle }"
          aria-label="随机播放"
          :aria-pressed="playerState.shuffle"
          :disabled="!hasCurrentTrack"
          @click="toggleShuffle"
        >
          <AppIcon name="i-shuffle" :size="17" />
        </button>
        <button type="button" class="ctrl sm" aria-label="上一首" :disabled="!hasCurrentTrack" @click="prev">
          <AppIcon name="i-prev" :size="21" />
        </button>
        <button
          type="button"
          class="play-mid dp-play"
          :aria-label="playerState.isPlaying ? '暂停' : '播放'"
          :disabled="!hasCurrentTrack"
          @click="togglePlay"
        >
          <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="20" />
        </button>
        <button type="button" class="ctrl sm" aria-label="下一首" :disabled="!hasCurrentTrack" @click="next">
          <AppIcon name="i-next" :size="21" />
        </button>
        <button
          type="button"
          class="ctrl sm"
          :class="{ 'is-on': playerState.repeat !== 'list' }"
          :aria-label="repeatLabel"
          :title="repeatLabel"
          :disabled="!hasCurrentTrack"
          @click="cycleRepeat"
        >
          <AppIcon name="i-repeat" :size="17" />
        </button>
      </div>
      <div class="dp-wave">
        <span>{{ formatTime(hasCurrentTrack ? playerState.position : 0) }}</span>
        <WaveBar
          :progress="progress"
          :bars="64"
          :seed="5"
          label="播放进度"
          :interactive="hasCurrentTrack"
          @seek="seekRatio"
        />
        <span>{{ formatTime(hasCurrentTrack ? remaining : 0) }}</span>
      </div>
    </div>

    <div class="dp-right">
      <button
        type="button"
        class="iconbtn round-36"
        :class="{ 'is-on': $route.name === 'lyrics' }"
        aria-label="歌词"
        title="歌词"
        :disabled="!hasCurrentTrack"
        @click="openLyrics"
      >
        <AppIcon name="i-lyrics" :size="18" />
      </button>
      <button
        type="button"
        class="iconbtn round-36"
        :class="{ 'is-on': queueOpen }"
        aria-label="播放队列"
        title="播放队列"
        :aria-expanded="queueOpen"
        :disabled="!hasCurrentTrack"
        @click="queueOpen = !queueOpen"
      >
        <AppIcon name="i-queue" :size="18" />
      </button>
      <button
        type="button"
        class="iconbtn round-36"
        aria-label="播放设备"
        title="播放设备"
        @click="showToast('播放设备切换暂未开放')"
      >
        <AppIcon name="i-headphones" :size="18" />
      </button>
      <label class="dp-vol">
        <AppIcon name="i-volume" :size="17" />
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="Math.round(playerState.volume * 100)"
          aria-label="音量"
          :style="{ '--vol': Math.round(playerState.volume * 100) + '%' }"
          @input="onVolume"
        />
      </label>
    </div>

    <QueueSheet :open="queueOpen" @close="closeQueue" />
  </footer>
</template>
