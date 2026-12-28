<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Artist, Track } from '@/api/music'
import { catalogState, loadLibrary } from '@/stores/catalog'
import { playTracks } from '@/stores/player'
import { showToast, theme, toggleTheme } from '@/stores/ui'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import TrackRow from '@/components/TrackRow.vue'

defineOptions({ name: 'LibraryView' })

type LibTab = 'all' | 'songs' | 'albums' | 'artists' | 'playlists'
type SortMode = 'recent' | 'title' | 'duration'

const tabs: { id: LibTab; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'songs', label: '歌曲' },
  { id: 'albums', label: '专辑' },
  { id: 'artists', label: '歌手' },
  { id: 'playlists', label: '歌单' },
]

const sortModes: { id: SortMode; label: string }[] = [
  { id: 'recent', label: '按最近添加' },
  { id: 'title', label: '按歌名' },
  { id: 'duration', label: '按时长' },
]

const tab = ref<LibTab>('all')
const sortMode = ref<SortMode>('recent')
const artistFilter = ref<{ id: string; name: string } | null>(null)
const contentEl = ref<HTMLElement | null>(null)

const songs = computed(() => catalogState.library.songs)
const albums = computed(() => catalogState.library.albums)
const artists = computed(() => catalogState.library.artists)
const playlists = computed(() => catalogState.library.playlists)
const stats = computed(() => catalogState.library.stats)

const sortLabel = computed(() => sortModes.find((m) => m.id === sortMode.value)?.label ?? '')

const visibleTracks = computed<Track[]>(() => {
  const filter = artistFilter.value
  const base = filter
    ? songs.value.filter((t) => (t.artistId ? t.artistId === filter.id : t.artist === filter.name))
    : songs.value.slice()
  if (sortMode.value === 'title') return base.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
  if (sortMode.value === 'duration') return base.sort((a, b) => a.duration - b.duration)
  return base
})

const listTitle = computed(() => (artistFilter.value ? `${artistFilter.value.name} 的歌曲` : '全部歌曲'))

// 过渡：TrackRow 当前仍使用旧占位类型，补齐其必填字段以保持类型兼容
const rowTracks = computed(() =>
  visibleTracks.value.map((t) => ({
    ...t,
    albumId: t.albumId ?? '',
    art: t.art ?? ('night' as const),
    tags: t.tags ?? [],
  })),
)

function statValue(value: number | undefined): number | string {
  if (catalogState.library.loading && value === undefined) return '…'
  return value ?? 0
}

function artistSongCount(artist: Artist): number {
  return songs.value.filter((t) => t.artistId === artist.id || t.artist === artist.name).length
}

function retry(): void {
  void loadLibrary(true).catch(() => {})
}

function cycleSort(): void {
  const i = sortModes.findIndex((m) => m.id === sortMode.value)
  sortMode.value = sortModes[(i + 1) % sortModes.length].id
}

function onPlay(track: { id: string }): void {
  const index = visibleTracks.value.findIndex((t) => t.id === track.id)
  const label = artistFilter.value ? `来自音乐库 · ${artistFilter.value.name}` : '来自音乐库'
  playTracks(visibleTracks.value, Math.max(0, index), label)
}

function pickArtist(artist: Artist): void {
  artistFilter.value = { id: artist.id, name: artist.name }
  tab.value = 'songs'
}

function plainTitle(title: string): string {
  return title.replace(/\n/g, ' ')
}

watch(tab, (next, prev) => {
  if (next !== 'songs') artistFilter.value = null
  if (next !== prev) contentEl.value?.scrollTo({ top: 0 })
})

onMounted(async () => {
  if (!catalogState.library.loaded) await loadLibrary().catch(() => {})
})
</script>

<template>
  <div class="screen lib-screen" style="--a1: #2FB8A6; --a2: #FF6B3D">
    <div class="ambient" aria-hidden="true"></div>

    <main ref="contentEl" class="content lib-content">
      <div class="page-head">
        <div>
          <p class="eyebrow">LIBRARY</p>
          <h1 class="page-title">音乐库</h1>
        </div>
        <div class="page-actions">
          <button type="button" class="iconbtn round-40" :aria-label="`排序：${sortLabel}`" @click="cycleSort">
            <AppIcon name="i-sort" :size="19" />
          </button>
          <button type="button" class="iconbtn round-40" aria-label="添加" @click="showToast('暂不支持新建歌单')">
            <AppIcon name="i-plus" :size="19" />
          </button>
          <button
            type="button"
            class="iconbtn round-40"
            :aria-label="theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
            :title="theme === 'dark' ? '切换到浅色主题 · 晨雾' : '切换到深色主题 · 夜幕'"
            @click="toggleTheme"
          >
            <AppIcon :name="theme === 'dark' ? 'i-sun' : 'i-moon'" :size="19" />
          </button>
        </div>
      </div>
      <p class="lib-stats">
        {{ statValue(stats?.songs) }} 首歌曲 <i>·</i> {{ statValue(stats?.albums) }} 张专辑 <i>·</i>
        {{ statValue(stats?.playlists) }} 个歌单
      </p>

      <div v-if="catalogState.library.error" class="empty-state">
        <b>加载失败</b>
        <p>{{ catalogState.library.error }}</p>
        <button type="button" class="btn-primary" @click="retry">重试</button>
      </div>
      <p v-else-if="catalogState.library.loading && songs.length === 0" class="q-empty">正在加载音乐库…</p>

      <template v-else>
        <div class="chips lib-chips no-bar" role="group" aria-label="音乐库分类">
          <button
            v-for="t in tabs"
            :key="t.id"
            type="button"
            class="chip chip-solid"
            :class="{ 'is-active': tab === t.id }"
            :aria-pressed="tab === t.id"
            @click="tab = t.id"
          >
            {{ t.label }}
          </button>
        </div>

        <!-- 歌曲 -->
        <template v-if="tab === 'all' || tab === 'songs'">
          <div class="list-head">
            <p><b>{{ listTitle }}</b><span>{{ visibleTracks.length }}</span></p>
            <button v-if="artistFilter" type="button" class="list-clear" @click="artistFilter = null">清除筛选</button>
            <button v-else type="button" :aria-label="`排序方式：${sortLabel}`" @click="cycleSort">
              {{ sortLabel }} <AppIcon name="i-chev-down" :size="13" />
            </button>
          </div>
          <ul v-if="visibleTracks.length" class="track-list">
            <TrackRow v-for="t in rowTracks" :key="t.id" :track="t" @play="onPlay" />
          </ul>
          <p v-else class="q-empty">这里还没有歌曲</p>
        </template>

        <!-- 专辑 -->
        <div v-else-if="tab === 'albums'" class="lib-grid">
          <RouterLink
            v-for="a in albums"
            :key="a.id"
            class="album-card"
            :to="{ name: 'album', params: { id: a.id } }"
          >
            <Cover :cover-art="a.coverArt" fluid />
            <h4>{{ a.title }}</h4>
            <p>{{ a.artist }}<template v-if="a.year"> · {{ a.year }}</template></p>
          </RouterLink>
        </div>

        <!-- 歌手 -->
        <div v-else-if="tab === 'artists'" class="lib-list">
          <button v-for="ar in artists" :key="ar.id" type="button" class="lib-row artist-row" @click="pickArtist(ar)">
            <Cover :src="ar.imageUrl" :cover-art="ar.coverArt" :size="48" radius="50%" />
            <span class="lib-row-text">
              <span class="lib-row-title">{{ ar.name }}</span>
              <span class="lib-row-sub">{{ artistSongCount(ar) }} 首歌 · {{ ar.albumCount }} 张专辑</span>
            </span>
            <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
          </button>
        </div>

        <!-- 歌单 -->
        <div v-else class="lib-list">
          <RouterLink
            v-for="p in playlists"
            :key="p.id"
            class="lib-row"
            :to="{ name: 'playlist', params: { id: p.id } }"
          >
            <Cover :cover-art="p.coverArt" :size="56" :radius="16" />
            <span class="lib-row-text">
              <span class="lib-row-title">{{ plainTitle(p.title) }}</span>
              <span class="lib-row-sub">{{ p.songCount }} 首 · {{ p.owner || 'Navidrome' }}</span>
            </span>
            <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
          </RouterLink>
        </div>
      </template>
    </main>

    <AppDock />
  </div>
</template>
