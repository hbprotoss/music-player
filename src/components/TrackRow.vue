<script setup lang="ts">
import { computed } from 'vue'
import type { Track } from '@/api/music'
import { formatTime } from '@/lib/format'
import { currentTrack, isLiked, playerState, toggleLike } from '@/stores/player'
import AppIcon from './AppIcon.vue'
import Cover from './Cover.vue'
import EqBars from './EqBars.vue'
import Highlight from './Highlight.vue'

const props = withDefaults(defineProps<{ track: Track; query?: string; likeButton?: boolean }>(), { query: '', likeButton: false })

const emit = defineEmits<{ (e: 'play', track: Track): void }>()

const current = computed(() => currentTrack.value.id === props.track.id)
const playing = computed(() => current.value && playerState.isPlaying)
const liked = computed(() => isLiked(props.track.id))

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    emit('play', props.track)
  }
}

function onToggleLike(): void {
  void toggleLike(props.track.id)
}
</script>

<template>
  <li
    class="track"
    :class="{ 'is-playing': current }"
    role="button"
    tabindex="0"
    :aria-label="`播放 ${track.title} - ${track.artist}`"
    @click="emit('play', track)"
    @keydown="onKey"
  >
    <Cover :cover-art="track.coverArt" :art="'night'" :size="46" :radius="13" />
    <div class="track-text">
      <h4>
        <span class="track-title"><Highlight :text="track.title" :query="query" /></span>
        <EqBars v-if="playing" size="xs" />
      </h4>
      <p><Highlight :text="`${track.artist} · ${track.album}`" :query="query" /></p>
    </div>
    <div class="track-end">
      <span>{{ formatTime(track.duration) }}</span>
      <button
        v-if="likeButton"
        type="button"
        :aria-label="liked ? '取消喜欢' : '喜欢'"
        :aria-pressed="liked"
        :class="{ 'is-liked': liked }"
        @click.stop="onToggleLike"
      >
        <AppIcon :name="liked ? 'i-heart-fill' : 'i-heart'" :size="17" />
      </button>
      <button v-else type="button" aria-label="更多操作" @click.stop>
        <AppIcon name="i-more" :size="17" />
      </button>
    </div>
  </li>
</template>
