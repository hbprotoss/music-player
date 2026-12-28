<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import type { Album, LibraryStats, Mood } from '@/api/music'
import { useDesktop } from '@/composables/useDesktop'
import { dateLabel, formatTime, formatTotalDuration, greetingFor } from '@/lib/format'
import type { ArtId } from '@/lib/art'
import { isAvatarId } from '@/lib/avatars'
import { authState } from '@/stores/auth'
import { loadAlbumDetail, loadDiscover, loadMood, loadMoods, loadStats } from '@/stores/catalog'
import {
  currentTrack,
  hasCurrentTrack,
  isCollectionLiked,
  playerState,
  playTracks,
  progress,
  remaining,
  toggleCollectionLike,
  togglePlay,
  toggleShuffle,
} from '@/stores/player'
import { showToast } from '@/stores/ui'
import AlbumArt from '@/components/AlbumArt.vue'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'

defineOptions({ name: 'HomeView' })

const router = useRouter()
const isDesktop = useDesktop()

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
const desktopTrend = ref<Album[]>([])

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

const heroAlbum = computed<Album | null>(() => featured.value[0] ?? null)
const heroLiked = computed(() =>
  heroAlbum.value ? isCollectionLiked(`album:${heroAlbum.value.id}`) : false,
)
const trendAlbums = computed<Album[]>(() => {
  const list = desktopTrend.value.length ? desktopTrend.value : featured.value
  return list.slice(4).concat(list.slice(0, 4)).slice(0, 4)
})
const desktopAlbums = computed<Album[]>(() => featured.value.slice(0, 8))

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
    if (isDesktop.value) {
      void loadDiscover(true)
        .then((d) => {
          desktopTrend.value = d.frequent.length ? d.frequent : d.newest
        })
        .catch(() => {})
    }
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

async function playAlbum(album: Album, random = false): Promise<void> {
  try {
    const { songs } = await loadAlbumDetail(album.id)
    if (!songs.length) {
      showToast('这张专辑里还没有歌曲')
      return
    }
    if (random && !playerState.shuffle) toggleShuffle()
    const start = random ? Math.floor(Math.random() * songs.length) : 0
    playTracks(songs, start, `来自专辑《${album.title}》`, { kind: 'album', id: album.id })
  } catch (e) {
    showToast(e instanceof ApiError ? e.message : '无法播放这张专辑')
  }
}

async function toggleHeroLike(): Promise<void> {
  const album = heroAlbum.value
  if (!album) return
  const ok = await toggleCollectionLike(`album:${album.id}`)
  if (ok) showToast(isCollectionLiked(`album:${album.id}`) ? '已收藏' : '已取消收藏')
}

onMounted(() => {
  void loadHome()
})
</script>

<template>
  <!-- PC 端首页：侧栏 + 编辑精选大卡 + 流行榜 + 四列专辑网格（播放条由外层桌面外壳提供） -->
  <div v-if="isDesktop" class="screen home-screen d-home-screen">
    <div class="ambient" aria-hidden="true"></div>

    <main class="content d-home-content">
      <header class="d-top">
        <div>
          <p class="eyebrow">{{ dateText }}</p>
          <h1>{{ hello }}</h1>
        </div>
        <div class="d-top-right">
          <RouterLink class="d-search" :to="{ name: 'search' }">
            <AppIcon name="i-search" :size="18" />
            <span>搜索歌曲、歌手、歌单</span>
            <kbd>Ctrl K</kbd>
          </RouterLink>
          <button type="button" class="avatar avatar-art d-top-avatar" aria-label="个人资料" @click="openProfile">
            <Cover :art="avatarArt" :size="38" :radius="19" />
          </button>
        </div>
      </header>

      <template v-if="loading">
        <p class="q-empty">正在加载…</p>
      </template>

      <div v-else-if="error" class="empty-state d-empty">
        <b>加载失败</b>
        <p>{{ error }}</p>
        <button type="button" class="btn-primary" @click="loadHome">重试</button>
      </div>

      <template v-else>
        <div v-if="moods.length" class="chips d-mood-chips" role="group" aria-label="心情筛选">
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

        <div v-if="continueCard" class="d-continue">
          <button type="button" class="d-continue-open" :aria-label="`打开 ${continueCard.track.title}`" @click="openSource"></button>
          <Cover :cover-art="continueCard.track.coverArt" :art="'night'" :size="56" :radius="14" />
          <div class="d-continue-info">
            <p class="eyebrow">继续聆听</p>
            <b>{{ continueCard.track.title }}</b>
            <span>{{ continueCard.kicker || continueCard.track.artist }}</span>
          </div>
          <div class="d-continue-bar" aria-hidden="true">
            <i :style="{ width: continueCard.percent + '%' }"></i>
          </div>
          <span class="d-continue-meta">{{ continueCard.meta }}</span>
          <button
            type="button"
            class="continue-play"
            :aria-label="playerState.isPlaying ? `暂停 ${continueCard.track.title}` : `播放 ${continueCard.track.title}`"
            @click="togglePlay"
          >
            <AppIcon :name="playerState.isPlaying ? 'i-pause' : 'i-play'" :size="14" />
          </button>
        </div>

        <div v-if="heroAlbum" class="d-hero-row">
          <article class="d-hero" :style="{ '--a1': '#FF7A45', '--a2': '#7C5CFC' }">
            <div class="d-hero-art" aria-hidden="true">
              <AlbumArt :cover-art="heroAlbum.coverArt" :art="'dusk'" />
            </div>
            <i class="d-hero-shade" aria-hidden="true"></i>
            <div class="d-hero-copy">
              <p class="eyebrow">本周编辑精选 · EDITOR'S PICK</p>
              <h2>{{ heroAlbum.title }}</h2>
              <p>
                {{ heroAlbum.artist }}<template v-if="heroAlbum.year"> · {{ heroAlbum.year }}</template>
                <template v-if="heroAlbum.genre"> · {{ heroAlbum.genre }}</template>
              </p>
              <div class="d-hero-actions">
                <button type="button" class="btn-primary" @click="playAlbum(heroAlbum)">
                  <AppIcon name="i-play" :size="16" />立即播放
                </button>
                <button
                  type="button"
                  class="iconbtn round-44 glass"
                  aria-label="随机播放"
                  title="随机播放"
                  @click="playAlbum(heroAlbum, true)"
                >
                  <AppIcon name="i-shuffle" :size="18" />
                </button>
                <button
                  type="button"
                  class="iconbtn round-44 glass"
                  :class="{ 'is-liked': heroLiked }"
                  :aria-label="heroLiked ? '取消收藏' : '收藏'"
                  :aria-pressed="heroLiked"
                  @click="toggleHeroLike"
                >
                  <AppIcon :name="heroLiked ? 'i-heart-fill' : 'i-heart'" :size="18" />
                </button>
              </div>
            </div>
            <span class="d-hero-meta">
              {{ heroAlbum.songCount }} 首 · {{ formatTotalDuration(heroAlbum.duration) }}
            </span>
          </article>

          <article class="d-trend">
            <div class="d-trend-head">
              <h3>正在流行 <em class="it">Trending</em></h3>
              <RouterLink class="sec-more" :to="{ name: 'library' }">
                查看全部 <AppIcon name="i-arrow-right" :size="14" />
              </RouterLink>
            </div>
            <ul v-if="trendAlbums.length">
              <li v-for="(a, i) in trendAlbums" :key="a.id">
                <RouterLink class="d-trend-item" :to="{ name: 'album', params: { id: a.id } }">
                  <span class="d-rank">{{ String(i + 1).padStart(2, '0') }}</span>
                  <Cover :cover-art="a.coverArt" :art="'night'" :size="42" :radius="11" />
                  <span class="d-trend-text">
                    <b>{{ a.title }}</b>
                    <small>{{ a.artist }}<template v-if="a.year"> · {{ a.year }}</template></small>
                  </span>
                  <span class="d-trend-up">{{ a.songCount }} 首</span>
                </RouterLink>
              </li>
            </ul>
            <p v-else class="q-empty">还没有可推荐的专辑</p>
          </article>
        </div>

        <section class="d-sec" aria-labelledby="d-sec-foryou">
          <div class="sec-head">
            <h3 id="d-sec-foryou" class="sec-title">为你精选 <em class="it">For you</em></h3>
            <RouterLink class="sec-more" :to="{ name: 'library' }">
              全部 {{ stats?.albums ?? 0 }} <AppIcon name="i-arrow-right" :size="14" />
            </RouterLink>
          </div>
          <div v-if="desktopAlbums.length" class="d-grid">
            <RouterLink
              v-for="a in desktopAlbums"
              :key="a.id"
              class="album-card"
              :to="{ name: 'album', params: { id: a.id } }"
            >
              <Cover :cover-art="a.coverArt" :art="'night'" fluid />
              <h4>{{ a.title }}</h4>
              <p>{{ a.artist }}<template v-if="a.year"> · {{ a.year }}</template></p>
            </RouterLink>
          </div>
          <p v-else class="q-empty">这个心情下还没有专辑</p>
        </section>
      </template>
    </main>
  </div>

  <!-- 移动端首页 -->
  <div v-else class="screen home-screen" style="--a1: #FF7A45; --a2: #7C5CFC">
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
              <Cover :cover-art="continueCard.track.coverArt" :art="'night'" :size="64" :radius="16" />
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
