<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useDesktop } from '@/composables/useDesktop'
import { ApiError } from '@/api/client'
import type { Album, SearchResult } from '@/api/music'
import { loadDiscover, searchLibrary } from '@/stores/catalog'
import { playTracks } from '@/stores/player'
import { addRecentSearch, clearRecentSearches, recentSearches } from '@/stores/search'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import Highlight from '@/components/Highlight.vue'
import TrackRow from '@/components/TrackRow.vue'

defineOptions({ name: 'SearchView' })

const router = useRouter()
const isDesktop = useDesktop()

const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const focused = ref(false)

const visibleAlbums = ref<Album[]>([])
const genres = ref<string[]>([])
const results = ref<SearchResult | null>(null)
const searching = ref(false)
const error = ref('')

const hasQuery = computed(() => query.value.trim().length > 0)

async function getDiscover(): Promise<void> {
  try {
    const discover = await loadDiscover(true)
    genres.value = discover.genres
    const albums = discover.random.length ? discover.random : discover.starred
    visibleAlbums.value = albums.slice(0, 6)
  } catch {
    genres.value = []
    visibleAlbums.value = []
  }
}

let timer: number | undefined
let controller: AbortController | null = null

watch(query, (q) => {
  clearTimeout(timer)
  if (controller) {
    controller.abort()
    controller = null
  }
  const term = q.trim()
  if (!term) {
    results.value = null
    searching.value = false
    error.value = ''
    return
  }
  searching.value = true
  error.value = ''
  timer = window.setTimeout(async () => {
    const c = new AbortController()
    controller = c
    try {
      const res = await searchLibrary(term, 'all', c.signal)
      if (controller !== c) return
      results.value = res
      error.value = ''
    } catch (e) {
      if (controller !== c) return
      if (e instanceof DOMException && e.name === 'AbortError') return
      if (e instanceof ApiError && e.code === 'aborted') return
      error.value = e instanceof ApiError ? e.message : '搜索失败，请稍后重试'
      results.value = null
    } finally {
      if (controller === c) {
        searching.value = false
        controller = null
      }
    }
  }, 250)
})

onBeforeUnmount(() => {
  window.removeEventListener('shiyin:focus-search', onFocusShortcut)
  clearTimeout(timer)
  controller?.abort()
  controller = null
})

function focusSearch(): void {
  void nextTick(() => inputEl.value?.focus())
}

function onFocusShortcut(): void {
  if (isDesktop.value) focusSearch()
}

onMounted(() => {
  void getDiscover()
  if (isDesktop.value) focusSearch()
  window.addEventListener('shiyin:focus-search', onFocusShortcut)
})

function applySearch(term: string): void {
  query.value = term
  addRecentSearch(term)
  inputEl.value?.blur()
}

function onSubmit(): void {
  const q = query.value.trim()
  if (!q) return
  query.value = q
  addRecentSearch(q)
  inputEl.value?.blur()
}

function clearQuery(): void {
  query.value = ''
  inputEl.value?.focus()
}

function onCancel(): void {
  if (query.value) {
    query.value = ''
    inputEl.value?.blur()
  } else {
    void router.push({ name: 'home' })
  }
}

function playTrack(track: { id: string }): void {
  const current = results.value
  if (!current) return
  const index = current.tracks.findIndex((t) => t.id === track.id)
  addRecentSearch(current.query)
  playTracks(current.tracks, Math.max(0, index), `来自搜索 · ${current.query}`)
}

function plainTitle(title: string): string {
  return title.replace(/\n/g, ' ')
}
</script>

<template>
  <div class="screen search-screen" style="--a1: #FF6B3D; --a2: #F4C56A">
    <div class="ambient" aria-hidden="true"></div>

    <main class="content search-content">
      <div class="page-head">
        <div>
          <p class="eyebrow">SEARCH</p>
          <h1 class="page-title">找点好听的</h1>
        </div>
      </div>

      <form class="search-row" role="search" @submit.prevent="onSubmit">
        <label class="search-field" :class="{ 'is-focus': focused }">
          <AppIcon name="i-search" :size="20" />
          <input
            ref="inputEl"
            v-model="query"
            class="search-input"
            type="search"
            enterkeyhint="search"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            placeholder="搜歌曲、歌手、专辑或歌单"
            aria-label="搜索音乐"
            @focus="focused = true"
            @blur="focused = false"
          />
          <button v-if="query" type="button" class="search-clear" aria-label="清空搜索内容" @click="clearQuery">
            <AppIcon name="i-close" :size="12" />
          </button>
        </label>
        <button type="button" class="search-cancel" @click="onCancel">取消</button>
      </form>

      <!-- 输入为空：历史 + 曲风 + 猜你想听 -->
      <template v-if="!hasQuery">
        <section class="search-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">历史搜索 <em class="it">Recent</em></h3>
            <button
              v-if="recentSearches.length"
              type="button"
              class="sec-more"
              aria-label="清空历史搜索"
              @click="clearRecentSearches"
            >
              <AppIcon name="i-trash" :size="16" />
            </button>
          </div>
          <div v-if="recentSearches.length" class="chips chips-wrap">
            <button v-for="r in recentSearches" :key="r" type="button" class="chip" @click="applySearch(r)">{{ r }}</button>
          </div>
          <p v-else class="q-empty">还没有搜索记录，试试下面的曲风吧</p>
        </section>

        <section class="search-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">曲风 <em class="it">Genres</em></h3>
          </div>
          <div v-if="genres.length" class="chips chips-wrap">
            <button v-for="g in genres" :key="g" type="button" class="chip" @click="applySearch(g)">{{ g }}</button>
          </div>
          <p v-else class="q-empty">暂无曲风</p>
        </section>

        <section class="search-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">猜你想听 <em class="it">For you</em></h3>
          </div>
          <div v-if="visibleAlbums.length" class="album-grid">
            <RouterLink
              v-for="a in visibleAlbums"
              :key="a.id"
              class="album-card"
              :to="{ name: 'album', params: { id: a.id } }"
            >
              <Cover :cover-art="a.coverArt" fluid />
              <h4>{{ a.title }}</h4>
              <p>{{ a.artist }}{{ a.year ? ` · ${a.year}` : '' }}</p>
            </RouterLink>
          </div>
          <p v-else class="q-empty">暂无推荐专辑</p>
        </section>
      </template>

      <!-- 有输入：搜索结果 -->
      <template v-else>
        <div v-if="searching" class="search-empty">
          <b>正在搜索…</b>
        </div>

        <div v-else-if="error" class="search-empty">
          <AppIcon name="i-search" :size="30" />
          <b>{{ error }}</b>
        </div>

        <template v-else-if="results">
          <template v-if="results.total">
            <section v-if="results.tracks.length" class="results-sec">
              <div class="sec-head">
                <h3 class="sec-title sm">歌曲 <em class="it">Tracks</em></h3>
                <span class="sec-note">{{ results.tracks.length }} 首</span>
              </div>
              <ul class="track-list">
                <TrackRow v-for="t in results.tracks" :key="t.id" :track="t" :query="results.query" @play="playTrack" />
              </ul>
            </section>

            <section v-if="results.artists.length" class="results-sec">
              <div class="sec-head">
                <h3 class="sec-title sm">歌手 <em class="it">Artists</em></h3>
                <span class="sec-note">{{ results.artists.length }} 位</span>
              </div>
              <div class="lib-list">
                <RouterLink
                  v-for="ar in results.artists"
                  :key="ar.id"
                  class="lib-row artist-row"
                  :to="{ name: 'artist', params: { id: ar.id } }"
                >
                  <Cover :src="ar.imageUrl" :cover-art="ar.coverArt" :art="'night'" :size="48" radius="50%" />
                  <span class="lib-row-text">
                    <span class="lib-row-title"><Highlight :text="ar.name" :query="results.query" /></span>
                    <span class="lib-row-sub">{{ ar.albumCount }} 张专辑</span>
                  </span>
                  <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
                </RouterLink>
              </div>
            </section>

            <section v-if="results.albums.length" class="results-sec">
              <div class="sec-head">
                <h3 class="sec-title sm">专辑 <em class="it">Albums</em></h3>
                <span class="sec-note">{{ results.albums.length }} 张</span>
              </div>
              <div class="album-grid">
                <RouterLink
                  v-for="a in results.albums"
                  :key="a.id"
                  class="album-card"
                  :to="{ name: 'album', params: { id: a.id } }"
                >
                  <Cover :cover-art="a.coverArt" fluid />
                  <h4><Highlight :text="a.title" :query="results.query" /></h4>
                  <p>
                    <Highlight
                      :text="`${a.artist}${a.year ? ` · ${a.year}` : ''}`"
                      :query="results.query"
                    />
                  </p>
                </RouterLink>
              </div>
            </section>

            <section v-if="results.playlists.length" class="results-sec">
              <div class="sec-head">
                <h3 class="sec-title sm">歌单 <em class="it">Playlists</em></h3>
                <span class="sec-note">{{ results.playlists.length }} 个</span>
              </div>
              <div class="lib-list">
                <RouterLink
                  v-for="p in results.playlists"
                  :key="p.id"
                  class="lib-row"
                  :to="{ name: 'playlist', params: { id: p.id } }"
                >
                  <Cover :cover-art="p.coverArt" :size="56" :radius="16" />
                  <span class="lib-row-text">
                    <span class="lib-row-title"><Highlight :text="plainTitle(p.title)" :query="results.query" /></span>
                    <span class="lib-row-sub">{{ p.songCount }} 首 · {{ p.owner || 'Navidrome' }}</span>
                  </span>
                  <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
                </RouterLink>
              </div>
            </section>
          </template>

          <div v-else class="search-empty">
            <AppIcon name="i-search" :size="30" />
            <b>没有找到「{{ results.query }}」</b>
            <p>换个关键词试试，或者从下面的曲风开始探索。</p>
            <div v-if="genres.length" class="chips chips-wrap">
              <button v-for="g in genres.slice(0, 4)" :key="g" type="button" class="chip" @click="applySearch(g)">
                {{ g }}
              </button>
            </div>
          </div>
        </template>
      </template>
    </main>

    <AppDock />
  </div>
</template>
