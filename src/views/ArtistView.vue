<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ApiError } from '@/api/client'
import type { Album, Artist, Track } from '@/api/music'
import { useOverlay } from '@/composables/useOverlay'
import { loadArtistDetail } from '@/stores/catalog'
import { playTracks } from '@/stores/player'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import TrackRow from '@/components/TrackRow.vue'

defineOptions({ name: 'ArtistView' })

const route = useRoute()
const { close } = useOverlay('/')

const loading = ref(true)
const error = ref('')
const artist = ref<Artist | null>(null)
const albums = ref<Album[]>([])
const songs = ref<Track[]>([])

let requestId = 0

async function load(): Promise<void> {
  const currentRequest = ++requestId
  const id = String(route.params.id ?? '')
  loading.value = true
  error.value = ''
  artist.value = null
  albums.value = []
  songs.value = []

  if (!id) {
    error.value = '缺少歌手信息'
    loading.value = false
    return
  }

  try {
    const detail = await loadArtistDetail(id)
    if (currentRequest !== requestId) return
    artist.value = detail.artist
    albums.value = detail.albums
    songs.value = detail.songs
  } catch (e) {
    if (currentRequest !== requestId) return
    if (e instanceof ApiError && (e.status === 404 || e.code === 'not_found')) {
      artist.value = null
      return
    }
    error.value = e instanceof ApiError ? e.message : '无法加载歌手详情'
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

function playAt(index: number): void {
  const current = artist.value
  if (!current || !songs.value.length) return
  playTracks(songs.value, index, `来自歌手 · ${current.name}`)
}

function onPlay(track: Track): void {
  const index = songs.value.findIndex((t) => t.id === track.id)
  playAt(Math.max(0, index))
}

watch(
  () => route.params.id,
  () => {
    void load()
  },
)

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="screen artist-screen" style="--a1: #FF6B3D; --a2: #F4C56A">
    <div class="ambient" aria-hidden="true"></div>

    <template v-if="loading">
      <div class="empty-state">
        <b>正在加载…</b>
      </div>
    </template>

    <div v-else-if="error" class="empty-state">
      <b>加载失败</b>
      <p>{{ error }}</p>
      <button type="button" class="btn-primary" @click="load">重试</button>
    </div>

    <template v-else-if="artist">
      <main class="content artist-content">
        <div class="subbar">
          <button type="button" class="iconbtn" aria-label="返回" @click="close">
            <AppIcon name="i-chev-left" :size="24" />
          </button>
          <span class="eyebrow">ARTIST</span>
        </div>

        <div class="pl-hero">
          <Cover :src="artist.imageUrl" :cover-art="artist.coverArt" :art="'night'" :size="96" radius="50%" />
          <div class="pl-info">
            <p class="eyebrow accent">歌手</p>
            <h2>{{ artist.name }}</h2>
            <p class="pl-meta">{{ artist.albumCount }} 张专辑 · {{ songs.length }} 首歌</p>
          </div>
        </div>

        <section class="results-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">专辑 <em class="it">Albums</em></h3>
            <span class="sec-note">{{ albums.length }} 张</span>
          </div>
          <div v-if="albums.length" class="album-grid">
            <RouterLink
              v-for="a in albums"
              :key="a.id"
              class="album-card"
              :to="{ name: 'album', params: { id: a.id } }"
            >
              <Cover :cover-art="a.coverArt" :art="'night'" fluid />
              <h4>{{ a.title }}</h4>
              <p>{{ a.artist }}<template v-if="a.year"> · {{ a.year }}</template></p>
            </RouterLink>
          </div>
          <p v-else class="q-empty">这位歌手暂时没有专辑</p>
        </section>

        <section class="results-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">歌曲 <em class="it">Tracks</em></h3>
            <span class="sec-note">{{ songs.length }} 首</span>
          </div>
          <ul v-if="songs.length" class="track-list">
            <TrackRow v-for="t in songs" :key="t.id" :track="t" @play="onPlay" />
          </ul>
          <p v-else class="q-empty">这位歌手暂时没有歌曲</p>
        </section>
      </main>

      <AppDock />
    </template>

    <div v-else class="empty-state">
      <b>没有找到这位歌手</b>
      <p>这位歌手可能已经被移除了，去搜索其他音乐吧。</p>
      <RouterLink class="btn-primary" :to="{ name: 'search' }">去搜索</RouterLink>
    </div>
  </div>
</template>
