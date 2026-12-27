<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Track } from '@/data/catalog'
import { albums, getArtists, playlists, tracks } from '@/data/catalog'
import { playQueue } from '@/stores/player'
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
const artistFilter = ref<string | null>(null)
const contentEl = ref<HTMLElement | null>(null)

const artists = getArtists()
const sortLabel = computed(() => sortModes.find((m) => m.id === sortMode.value)?.label ?? '')

const visibleTracks = computed<Track[]>(() => {
  const base = artistFilter.value ? tracks.filter((t) => t.artist === artistFilter.value) : tracks.slice()
  if (sortMode.value === 'title') return base.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
  if (sortMode.value === 'duration') return base.sort((a, b) => a.duration - b.duration)
  return base
})

const listTitle = computed(() => (artistFilter.value ? `${artistFilter.value} 的歌曲` : '全部歌曲'))

function cycleSort(): void {
  const i = sortModes.findIndex((m) => m.id === sortMode.value)
  sortMode.value = sortModes[(i + 1) % sortModes.length].id
}

function onPlay(track: Track): void {
  const ids = visibleTracks.value.map((t) => t.id)
  const label = artistFilter.value ? `来自音乐库 · ${artistFilter.value}` : '来自音乐库'
  playQueue(ids, Math.max(0, ids.indexOf(track.id)), label)
}

function pickArtist(name: string): void {
  artistFilter.value = name
  tab.value = 'songs'
}

function plainTitle(title: string): string {
  return title.replace(/\n/g, ' ')
}

watch(tab, (next, prev) => {
  if (next !== 'songs') artistFilter.value = null
  if (next !== prev) contentEl.value?.scrollTo({ top: 0 })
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
          <button type="button" class="iconbtn round-40" aria-label="添加" @click="showToast('示例数据：暂不支持新建歌单')">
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
      <p class="lib-stats">{{ tracks.length }} 首歌曲 <i>·</i> {{ albums.length }} 张专辑 <i>·</i> {{ playlists.length }} 个歌单</p>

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
          <TrackRow v-for="t in visibleTracks" :key="t.id" :track="t" @play="onPlay" />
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
          <Cover :art="a.art" fluid />
          <h4>{{ a.title }}</h4>
          <p>{{ a.artist }} · {{ a.year }}</p>
        </RouterLink>
      </div>

      <!-- 歌手 -->
      <div v-else-if="tab === 'artists'" class="lib-list">
        <button v-for="ar in artists" :key="ar.name" type="button" class="lib-row artist-row" @click="pickArtist(ar.name)">
          <Cover :art="ar.art" :size="48" radius="50%" />
          <span class="lib-row-text">
            <span class="lib-row-title">{{ ar.name }}</span>
            <span class="lib-row-sub">{{ ar.trackCount }} 首歌 · {{ ar.albumCount }} 张专辑</span>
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
          <Cover :art="p.art" :size="56" :radius="16" />
          <span class="lib-row-text">
            <span class="lib-row-title">{{ plainTitle(p.title) }}</span>
            <span class="lib-row-sub">{{ p.trackIds.length }} 首 · {{ p.curator }}</span>
          </span>
          <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
        </RouterLink>
      </div>
    </main>

    <AppDock />
  </div>
</template>
