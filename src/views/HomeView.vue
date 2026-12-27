<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Album, ArtId, MoodId, Track } from '@/data/catalog'
import { albumById, albums, continueItems, moodAlbums, moods, playlistById, trackById } from '@/data/catalog'
import { dateLabel, formatTime, greetingFor } from '@/lib/format'
import { isAvatarId } from '@/lib/avatars'
import { authState } from '@/stores/auth'
import { currentTrack, playQueue, playerState, togglePlay } from '@/stores/player'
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

const mood = ref<MoodId>('foryou')
const featured = computed<Album[]>(() =>
  moodAlbums[mood.value].map((id) => albumById(id)).filter((a): a is Album => Boolean(a)),
)

interface ContinueCard {
  track: Track
  playlistId: string
  playlistTitle: string
  percent: number
  kicker: string
  meta: string
  isCurrent: boolean
}

const continues = computed<ContinueCard[]>(() =>
  continueItems.flatMap((item) => {
    const playlist = playlistById(item.playlistId)
    const track = trackById(item.trackId)
    if (!playlist || !track) return []
    const title = playlist.title.replace(/\n/g, ' ')
    const percent = Math.min(100, Math.max(0, item.percent))
    const left = Math.max(0, track.duration - Math.round((track.duration * percent) / 100))
    const meta = item.meta === 'remaining' ? `已听 ${percent}% · 剩余 ${formatTime(left)}` : `已听 ${percent}% · 共 ${playlist.trackIds.length} 首`
    return [{
      track,
      playlistId: playlist.id,
      playlistTitle: title,
      percent,
      kicker: `歌单 · ${title}`,
      meta,
      isCurrent: currentTrack.value.id === track.id,
    }]
  }),
)

function openProfile(): void {
  void router.push({ name: 'profile' })
}

function openPlaylist(playlistId: string): void {
  void router.push({ name: 'playlist', params: { id: playlistId } })
}

function onCardPlay(card: ContinueCard): void {
  if (card.isCurrent) {
    togglePlay()
    return
  }
  const playlist = playlistById(card.playlistId)
  if (!playlist) return
  playQueue(playlist.trackIds, Math.max(0, playlist.trackIds.indexOf(card.track.id)), `来自歌单 · ${card.playlistTitle}`)
}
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

      <div class="chips chips-scroll no-bar" role="group" aria-label="心情筛选">
        <button
          v-for="m in moods"
          :key="m.id"
          type="button"
          class="chip"
          :class="{ 'is-active': mood === m.id }"
          :aria-pressed="mood === m.id"
          @click="mood = m.id"
        >
          {{ m.label }}
        </button>
      </div>

      <section class="home-sec" aria-labelledby="sec-continue">
        <div class="sec-head">
          <h3 id="sec-continue" class="sec-title">继续聆听 <em class="it">Keep on</em></h3>
          <RouterLink class="sec-more" :to="{ name: 'library' }">全部 <AppIcon name="i-arrow-right" :size="14" /></RouterLink>
        </div>
        <div class="continue-row no-bar">
          <article
            v-for="c in continues"
            :key="c.track.id"
            class="continue-card"
            :class="{ 'is-current': c.isCurrent }"
          >
            <button
              type="button"
              class="continue-open"
              :aria-label="`打开歌单 ${c.playlistTitle}`"
              @click="openPlaylist(c.playlistId)"
            ></button>
            <Cover :art="c.track.art" :size="64" :radius="16" />
            <div class="continue-info">
              <p class="continue-kicker">{{ c.kicker }}</p>
              <h4 class="continue-title">{{ c.track.title }}</h4>
              <div class="continue-bar" aria-hidden="true"><i :style="{ width: c.percent + '%' }"></i></div>
              <p class="continue-meta">{{ c.meta }}</p>
            </div>
            <button
              type="button"
              class="continue-play"
              :aria-label="c.isCurrent && playerState.isPlaying ? `暂停 ${c.track.title}` : `播放 ${c.track.title}`"
              @click="onCardPlay(c)"
            >
              <AppIcon :name="c.isCurrent && playerState.isPlaying ? 'i-pause' : 'i-play'" :size="13" />
            </button>
          </article>
        </div>
      </section>

      <section class="home-sec" aria-labelledby="sec-foryou">
        <div class="sec-head">
          <h3 id="sec-foryou" class="sec-title">为你精选 <em class="it">For you</em></h3>
          <RouterLink class="sec-more" :to="{ name: 'library' }">全部 {{ albums.length }} <AppIcon name="i-arrow-right" :size="14" /></RouterLink>
        </div>
        <div class="album-grid">
          <RouterLink
            v-for="a in featured"
            :key="a.id"
            class="album-card"
            :to="{ name: 'album', params: { id: a.id } }"
          >
            <Cover :art="a.art" fluid />
            <h4>{{ a.title }}</h4>
            <p>{{ a.artist }} · {{ a.year }}</p>
          </RouterLink>
        </div>
      </section>
    </main>

    <AppDock />
  </div>
</template>
