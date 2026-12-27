<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Album, Track } from '@/data/catalog'
import { albumById, hotSearches, searchCatalog } from '@/data/catalog'
import { dateLabel } from '@/lib/format'
import { playQueue } from '@/stores/player'
import { addRecentSearch, clearRecentSearches, recentSearches } from '@/stores/search'
import AppDock from '@/components/AppDock.vue'
import AppIcon from '@/components/AppIcon.vue'
import Cover from '@/components/Cover.vue'
import Highlight from '@/components/Highlight.vue'
import TrackRow from '@/components/TrackRow.vue'

defineOptions({ name: 'SearchView' })

const router = useRouter()

const inputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const focused = ref(false)

const results = computed(() => searchCatalog(query.value))
const hasQuery = computed(() => query.value.trim().length > 0)
const updatedText = `${dateLabel(new Date()).split(' · ')[0]} 更新` // 「12月27日 更新」

const guessAlbums = computed<Album[]>(() =>
  ['dusk', 'neon'].map((id) => albumById(id)).filter((a): a is Album => Boolean(a)),
)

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

function playTrack(track: Track): void {
  const ids = results.value.tracks.map((t) => t.id)
  addRecentSearch(results.value.q)
  playQueue(ids, Math.max(0, ids.indexOf(track.id)), `来自搜索 · ${results.value.q}`)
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

      <!-- 输入为空：历史 + 热搜 + 猜你想听 -->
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
          <p v-else class="q-empty">还没有搜索记录，试试上面的热搜吧</p>
        </section>

        <section class="search-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">热搜榜 <em class="it">Trending</em></h3>
            <span class="sec-note">{{ updatedText }}</span>
          </div>
          <ol class="hot-list">
            <li v-for="h in hotSearches" :key="h.rank">
              <button type="button" class="hot-item" @click="applySearch(h.q)">
                <span class="hot-rank" :class="{ 'is-top': h.rank <= 3 }">{{ h.rank }}</span>
                <p>{{ h.text }}</p>
                <span v-if="h.tag" class="hot-tag" :class="'tag-' + h.tone">{{ h.tag }}</span>
                <span class="hot-num">{{ h.count }}</span>
              </button>
            </li>
          </ol>
        </section>

        <section class="search-sec">
          <div class="sec-head">
            <h3 class="sec-title sm">猜你想听 <em class="it">For you</em></h3>
          </div>
          <div class="album-grid">
            <RouterLink
              v-for="a in guessAlbums"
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
      </template>

      <!-- 有输入：搜索结果 -->
      <template v-else>
        <template v-if="results.total">
          <section v-if="results.tracks.length" class="results-sec">
            <div class="sec-head">
              <h3 class="sec-title sm">歌曲 <em class="it">Tracks</em></h3>
              <span class="sec-note">{{ results.tracks.length }} 首</span>
            </div>
            <ul class="track-list">
              <TrackRow v-for="t in results.tracks" :key="t.id" :track="t" :query="results.q" @play="playTrack" />
            </ul>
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
                <Cover :art="a.art" fluid />
                <h4><Highlight :text="a.title" :query="results.q" /></h4>
                <p><Highlight :text="`${a.artist} · ${a.year}`" :query="results.q" /></p>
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
                <Cover :art="p.art" :size="56" :radius="16" />
                <span class="lib-row-text">
                  <span class="lib-row-title"><Highlight :text="plainTitle(p.title)" :query="results.q" /></span>
                  <span class="lib-row-sub">{{ p.trackIds.length }} 首 · {{ p.curator }}</span>
                </span>
                <AppIcon class="lib-row-arrow" name="i-chev-right" :size="16" />
              </RouterLink>
            </div>
          </section>
        </template>

        <div v-else class="search-empty">
          <AppIcon name="i-search" :size="30" />
          <b>没有找到「{{ query.trim() }}」</b>
          <p>换个关键词试试，或者看看大家最近在听什么。</p>
          <div class="chips chips-wrap">
            <button v-for="h in hotSearches.slice(0, 4)" :key="h.rank" type="button" class="chip" @click="applySearch(h.q)">
              {{ h.q }}
            </button>
          </div>
        </div>
      </template>
    </main>

    <AppDock />
  </div>
</template>
