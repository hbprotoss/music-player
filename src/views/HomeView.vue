<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import type { Album, LibraryStats, Mood } from '@/api/music'
import { dateLabel, formatTime, greetingFor } from '@/lib/format'
import type { ArtId } from '@/lib/art'
import { isAvatarId } from '@/lib/avatars'
import { authState } from '@/stores/auth'
import { loadMood, loadMoods, loadStats } from '@/stores/catalog'
import {
  currentTrack,
  hasCurrentTrack,
  playerState,
  progress,
  remaining,
  togglePlay,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'

defineOptions({ name: 'HomeView' })

const router = useRouter()

const now = new Date()
const dateText = dateLabel(now)
const hello = computed(() => `${greetingFor(now)}，${authState.user?.displayName ?? ''}`)
const avatarArt = computed<ArtId>(() => {
  const art = authState.user?.avatar
  return isAvatarId(art) ? art : 'night'
})

const moods = ref<Mood[]>([])
const mood = ref('foryou')
const featured = ref<Album[]>([])
const stats = ref<LibraryStats | null>(null)
const loading = ref(false)
const error = ref('')

interface ContinueCard {
  track: typeof currentTrack.value
  percent: number
  meta: string
  kicker: string
  canOpenSource: boolean
}

const continueCard = computed<ContinueCard | null>(() => {
  if (!hasCurrentTrack.value) return null
  const track = currentTrack.value
  const percent = Math.round(progress.value * 100)
  return {
    track,
    percent,
    meta: `已听 ${percent}% · 剩余 ${formatTime(remaining.value)}`,
    kicker: playerState.sourceLabel,
    canOpenSource: Boolean(playerState.sourceKind && playerState.sourceId),
  }
})

async function selectMood(id: string): Promise<void> {
  mood.value = id
  error.value = ''
  try {
    const albums = await loadMood(id)
    if (mood.value !== id) return
    featured.value = albums
  } catch (e) {
    if (mood.value !== id) return
    featured.value = []
    const message = e instanceof ApiError ? e.message : '无法加载精选专辑'
    error.value = message
    showToast(message)
  }
}

async function loadHome(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [ms, s] = await Promise.all([loadMoods(true), loadStats(true)])
    moods.value = ms
    stats.value = s
    if (!ms.some((m) => m.id === mood.value)) mood.value = ms[0]?.id ?? 'foryou'
    await selectMood(mood.value)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '无法加载首页'
  } finally {
    loading.value = false
  }
}

function openProfile(): void {
  void router.push({ name: 'profile' })
}

function openSource(): void {
  const card = continueCard.value
  if (!card) return
  if (card.canOpenSource && playerState.sourceKind && playerState.sourceId) {
    void router.push({ name: playerState.sourceKind, params: { id: playerState.sourceId } })
    return
  }
  togglePlay()
}

onMounted(() => {
  void loadHome()
})
</script>

<template>
  <div class="screen home-screen" style="--a1: #FF7A45; --a2: #7C5CFC">
    <div class="ambient" aria-hidden="true"></div>

    <main class="content home-content">
      <div class="home-head">
        <div>
          <p class="eyebrow">{{ dateText }}</p>
          <h1 class="home-hello">{{ hello }}</h1>
        </div>
        <button
          type="button"
          class="avatar avatar-art"
          aria-label="个人资料"
          @click="openProfile"
        >
          <Cover :art="avatarArt" :size="42" :radius="21" />
        </button>
      </div>

      <template v-if="loading">
        <p class="q-empty">正在加载…</p>
      </template>

      <div v-else-if="error" class="empty-state">
        <b>加载失败</b>
        <p>{{ error }}</p>
        <button type="button" class="btn-primary" @click="loadHome">重试</button>
      </div>

      <template v-else>
        <div v-if="moods.length" class="chips chips-scroll no-bar" role="group" aria-label="心情筛选">
          <button
            v-for="m in moods"
            :key="m.id"
            type="button"
            class="chip"
            :class="{ 'is-active': mood === m.id }"
            :aria-pressed="mood === m.id"
            @click="selectMood(m.id)"
          >
            {{ m.label }}
          </button>
        </div>

        <section v-if="continueCard" class="home-sec" aria-labelledby="sec-continue">
          <div class="sec-head">
            <h3 id="sec-continue" class="sec-title">继续聆听 <em class="it">Keep on</em></h3>
            <RouterLink class="sec-more" :to="{ name: 'library' }">全部 <AppIcon name="i-arrow-right" :size="14" /></RouterLink>
          </div>
          <div class="continue-row no-bar">
            <article class="continue-card is-current">
              <button
                type="button"
                class="continue-open"
                :aria-label="`打开 ${continueCard.track.title}`"
                @click="openSource"
              ></button>
              <Cover :cover-art="continueCard.track.coverArt" :art="continueCard.track.art" :size="64" :radius="16" />
              <div class="continue-info">
                <p v-if="continueCard.kicker" class="continue-kicker">{{ continueCard.kicker }}</p>
                <h4 class="continue-title">{{ continueCard.track.title }}</h4>
                <div class="continue-bar" aria-hidden="true"><i :style="{ width: continueCard.percent + '%' }"></i></div>
                <p class="continue-meta">{{ continueCard.meta }}</p>
              </div>
              <button
                type="button"
                class="continue-play"
                :aria-label="playerState.isPlaying ? `暂停 ${continueCard.track.title}` : `播放 ${continueCard.track.title}`"
                @click="togglePlay"
              >
                <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="13" />
              </button>
            </article>
          </div>
        </section>

        <section class="home-sec" aria-labelledby="sec-foryou">
          <div class="sec-head">
            <h3 id="sec-foryou" class="sec-title">为你精选 <em class="it">For you</em></h3>
            <RouterLink class="sec-more" :to="{ name: 'library' }">全部 {{ stats?.albums ?? 0 }} <AppIcon name="i-arrow-right" :size="14" /></RouterLink>
          </div>
          <div v-if="featured.length" class="album-grid">
            <RouterLink
              v-for="a in featured"
              :key="a.id"
              class="album-card"
              :to="{ name: 'album', params: { id: a.id } }"
            >
              <Cover :cover-art="a.coverArt" fluid />
              <h4>{{ a.title }}</h4>
              <p>{{ a.artist }}<span v-if="a.year"> · {{ a.year }}</span></p>
            </RouterLink>
          </div>
          <p v-else class="q-empty">这个心情下还没有专辑</p>
        </section>
      </template>
    </main>

    <AppDock />
  </div>
</template>
