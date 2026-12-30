<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDesktop } from '@/composables/useDesktop'
import { useOverlay } from '@/composables/useOverlay'
import { captureLyricsMorph, consumeNowPlayingMorph } from '@/lib/morph'
import { formatTime } from '@/lib/format'
import { formatLabel } from '@/lib/musicMedia'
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
  toggleLike,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import QueueSheet from '@/components/QueueSheet.vue'
import WaveBar from '@/components/WaveBar.vue'

const route = useRoute()
const router = useRouter()
const isDesktop = useDesktop()
const rootEl = ref<HTMLElement | null>(null)
const { close } = useOverlay('/')

const sheetOpen = ref(route.query.sheet === 'queue')

watch(
  () => route.query.sheet,
  (v) => {
    sheetOpen.value = v === 'queue'
  },
)

const formatBadge = computed(() => (hasCurrentTrack.value ? formatLabel(currentTrack.value) : ''))
const liked = computed(() => hasCurrentTrack.value && isLiked(currentTrack.value.id))

function onToggleLike(): void {
  if (hasCurrentTrack.value) void toggleLike(currentTrack.value.id)
}

const repeatLabel = computed(() => {
  if (playerState.repeat === 'one') return '单曲循环'
  if (playerState.repeat === 'off') return '不循环'
  return '列表循环'
})

function openQueue(): void {
  sheetOpen.value = true
}

function closeQueue(): void {
  sheetOpen.value = false
  if (route.query.sheet) void router.replace({ name: 'now-playing' })
}

function gotoLyrics(): void {
  if (rootEl.value) captureLyricsMorph(rootEl.value, isDesktop.value)
  void router.push({ name: 'lyrics' })
}

onMounted(() => {
  if (rootEl.value) consumeNowPlayingMorph(rootEl.value)
})
</script>

<template>
  <div ref="rootEl" class="screen np-screen">
    <div class="ambient ambient-art" aria-hidden="true">
      <AlbumArt :cover-art="hasCurrentTrack ? currentTrack.coverArt : null" :art="'night'" />
      <i class="ambient-shade"></i>
    </div>

    <div class="np-scroll">
      <div class="np-head">
        <button type="button" class="iconbtn" aria-label="收起播放页" @click="close">
          <AppIcon name="i-chev-down" :size="24" />
        </button>
        <div class="np-head-title">
          <p class="eyebrow">正在播放</p>
          <p>{{ hasCurrentTrack ? playerState.sourceLabel : '暂无歌曲' }}</p>
        </div>
        <button type="button" class="iconbtn" aria-label="更多" @click="showToast('示例数据：更多操作暂未开放')">
          <AppIcon name="i-more" :size="22" />
        </button>
      </div>

      <template v-if="hasCurrentTrack">
        <div class="np-cover">
          <div class="disc" :class="{ 'is-paused': !playerState.isPlaying }" aria-hidden="true"><i></i></div>
          <Cover :cover-art="currentTrack.coverArt" :art="'night'" size="var(--np)" :radius="28">
            <span class="cover-badge">{{ formatBadge }}</span>
          </Cover>
        </div>

        <div class="np-info">
          <div>
            <h2>{{ currentTrack.title }}</h2>
            <p>{{ currentTrack.artist }} <span>·</span> 专辑《{{ currentTrack.album }}》</p>
          </div>
          <button
            type="button"
            class="iconbtn round-44"
            :class="{ 'is-liked': liked }"
            :aria-label="liked ? '取消喜欢' : '喜欢'"
            :aria-pressed="liked"
            @click="onToggleLike"
          >
            <AppIcon :name="liked ? 'i-heart-fill' : 'i-heart'" :size="20" />
          </button>
        </div>

        <div class="np-wave">
          <WaveBar :progress="progress" :bars="54" :seed="3" label="播放进度" @seek="seekRatio" />
          <div class="wave-times">
            <span class="is-cur">{{ formatTime(playerState.position) }}</span>
            <span>-{{ formatTime(remaining) }}</span>
          </div>
        </div>

        <div class="np-controls">
          <button
            type="button"
            class="ctrl"
            :class="{ 'is-on': playerState.shuffle }"
            aria-label="随机播放"
            :aria-pressed="playerState.shuffle"
            @click="toggleShuffle"
          >
            <AppIcon name="i-shuffle" :size="21" />
          </button>
          <button type="button" class="ctrl" aria-label="上一首" @click="prev">
            <AppIcon name="i-prev" :size="30" />
          </button>
          <button
            type="button"
            class="play-big"
            :aria-label="playerState.isPlaying ? '暂停' : '播放'"
            @click="togglePlay"
          >
            <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="28" />
          </button>
          <button type="button" class="ctrl" aria-label="下一首" @click="next">
            <AppIcon name="i-next" :size="30" />
          </button>
          <button
            type="button"
            class="ctrl"
            :class="{ 'is-on': playerState.repeat === 'one' }"
            :aria-label="repeatLabel"
            :title="repeatLabel"
            @click="cycleRepeat"
          >
            <AppIcon name="i-repeat" :size="21" />
          </button>
        </div>

        <div class="np-utils">
          <button type="button" class="util" @click="gotoLyrics">
            <AppIcon name="i-lyrics" :size="21" /><span>歌词</span>
          </button>
          <button type="button" class="util" @click="showToast('示例数据：定时关闭暂未开放')">
            <AppIcon name="i-timer" :size="21" /><span>定时</span>
          </button>
          <button type="button" class="util" @click="showToast('分享文案已复制（示例）')">
            <AppIcon name="i-share" :size="21" /><span>分享</span>
          </button>
          <button type="button" class="util" :class="{ 'is-on': sheetOpen }" aria-haspopup="dialog" @click="openQueue">
            <AppIcon name="i-queue" :size="21" /><span>队列</span>
          </button>
        </div>
      </template>

      <div v-else class="empty-state">
        <AppIcon name="i-disc" :size="36" />
        <b>还没有播放中的歌曲</b>
        <p>去音乐库挑一首喜欢的歌，或从首页心情歌单开始播放。</p>
        <RouterLink class="btn-primary" to="/">返回首页</RouterLink>
      </div>
    </div>

    <QueueSheet v-if="hasCurrentTrack" :open="sheetOpen" @close="closeQueue" />
  </div>
</template>
