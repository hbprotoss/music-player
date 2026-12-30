<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { formatTime } from '@/lib/format'
import {
  currentTrack,
  hasCurrentTrack,
  jumpTo,
  playerState,
  removeAt,
  togglePlay,
  toggleShuffle,
  upcoming,
} from '@/stores/player'
import AppIcon from './AppIcon.vue'
import Cover from './Cover.vue'
import EqBars from './EqBars.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const editing = ref(false)
const visible = computed(() => props.open && hasCurrentTrack.value)

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') emit('close')
}

let keyListening = false

watch(
  visible,
  (open) => {
    if (!open) {
      editing.value = false
      if (keyListening) {
        window.removeEventListener('keydown', onKey)
        keyListening = false
      }
    } else if (!keyListening) {
      window.addEventListener('keydown', onKey)
      keyListening = true
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (keyListening) {
    window.removeEventListener('keydown', onKey)
    keyListening = false
  }
})

function pick(index: number): void {
  jumpTo(index)
  emit('close')
}
</script>

<template>
  <Transition name="veil">
    <div v-if="visible" class="queue-veil" aria-hidden="true" @click="emit('close')"></div>
  </Transition>
  <Transition name="sheet">
    <section v-if="visible" class="sheet" role="dialog" aria-modal="true" aria-label="播放队列">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-head">
        <div>
          <h3>播放队列</h3>
          <p>{{ playerState.sourceLabel }}</p>
        </div>
        <div class="sheet-head-actions">
          <button type="button" class="text-btn" @click="editing = !editing">{{ editing ? '完成' : '编辑' }}</button>
          <button type="button" class="iconbtn sheet-close" aria-label="关闭播放队列" @click="emit('close')">
            <AppIcon name="i-close" :size="18" />
          </button>
        </div>
      </div>

      <div class="q-now">
        <Cover :cover-art="currentTrack.coverArt" :art="'night'" :size="46" :radius="13" />
        <div class="q-now-text">
          <h4>{{ currentTrack.title }}</h4>
          <p>
            <EqBars size="xs" />
            {{ playerState.isPlaying ? '正在播放' : '已暂停' }} · {{ currentTrack.artist }}
          </p>
        </div>
        <button type="button" class="q-pause" :aria-label="playerState.isPlaying ? '暂停' : '播放'" @click="togglePlay">
          <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="14" />
        </button>
      </div>

      <div class="q-label">
        <span>接下来播放 <i>{{ upcoming.length }} 首</i></span>
        <button type="button" :class="{ 'is-off': !playerState.shuffle }" :aria-pressed="playerState.shuffle" @click="toggleShuffle">
          <AppIcon name="i-shuffle" :size="14" />随机
        </button>
      </div>

      <ul v-if="upcoming.length" class="q-list">
        <li v-for="item in upcoming" :key="`${item.index}-${item.track.id}`" @click="pick(item.index)">
          <AppIcon class="q-drag" name="i-drag" :size="18" />
          <Cover :cover-art="item.track.coverArt" :art="'night'" :size="40" :radius="11" />
          <div class="q-text">
            <h4>{{ item.track.title }}</h4>
            <p>{{ item.track.artist }} · {{ item.track.album }}</p>
          </div>
          <button
            v-if="editing"
            type="button"
            class="q-remove"
            :aria-label="`从队列移除 ${item.track.title}`"
            @click.stop="removeAt(item.index)"
          >
            <AppIcon name="i-close" :size="14" />
          </button>
          <span v-else class="q-dur">{{ formatTime(item.track.duration) }}</span>
        </li>
      </ul>
      <p v-else class="q-empty">队列里暂时没有别的歌了</p>

      <div class="q-foot">
        <div>
          <b>自动播放相似歌曲</b>
          <small>队列结束后，继续推荐同风格曲目</small>
        </div>
        <button
          type="button"
          class="switch"
          :class="{ 'is-on': playerState.autoPlaySimilar }"
          role="switch"
          :aria-checked="playerState.autoPlaySimilar"
          aria-label="自动播放相似歌曲"
          @click="playerState.autoPlaySimilar = !playerState.autoPlaySimilar"
        >
          <i></i>
        </button>
      </div>
    </section>
  </Transition>
</template>
