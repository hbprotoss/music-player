<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { currentTrack, hasCurrentTrack, next, playerState, progress, togglePlay } from '@/stores/player'
import AppIcon from './AppIcon.vue'
import Cover from './Cover.vue'

const props = withDefaults(defineProps<{ secondary?: 'next' | 'queue' }>(), { secondary: 'next' })
const router = useRouter()

const width = computed(() => `${(progress.value * 100).toFixed(2)}%`)

function open(): void {
  void router.push({ name: 'now-playing' })
}

function onSecondary(): void {
  if (props.secondary === 'queue') void router.push({ name: 'now-playing', query: { sheet: 'queue' } })
  else next()
}
</script>

<template>
  <div v-if="hasCurrentTrack" class="mini">
    <span class="mini-track" aria-hidden="true"><i :style="{ width }"></i></span>
    <button type="button" class="mini-main" aria-label="打开正在播放" @click="open">
      <Cover :cover-art="currentTrack.coverArt" :art="'night'" :size="46" :radius="13" />
      <span class="mini-text">
        <span class="mini-title">{{ currentTrack.title }}</span>
        <span class="mini-sub">{{ currentTrack.artist }} · {{ currentTrack.album }}</span>
      </span>
    </button>
    <button
      type="button"
      class="iconbtn mini-btn"
      :aria-label="playerState.isPlaying ? '暂停' : '播放'"
      @click="togglePlay"
    >
      <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="20" />
    </button>
    <button
      type="button"
      class="iconbtn mini-btn"
      :aria-label="secondary === 'queue' ? '播放队列' : '下一首'"
      @click="onSecondary"
    >
      <AppIcon :name="secondary === 'queue' ? 'i-queue' : 'i-next'" :size="19" />
    </button>
  </div>
</template>
