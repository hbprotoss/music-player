<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import type { ArtId } from '@/lib/art'
import { isAvatarId } from '@/lib/avatars'
import { authState, isAdmin } from '@/stores/auth'
import { catalogState, loadLibrary } from '@/stores/catalog'
import { playerState } from '@/stores/player'
import { theme, toggleTheme } from '@/stores/ui'
import AppIcon from './AppIcon.vue'
import Cover from './Cover.vue'
import EqBars from './EqBars.vue'

const route = useRoute()

const navItems = computed(() => {
  const items = [
    { name: 'home', to: '/', label: '首页', icon: 'i-home' },
    { name: 'library', to: '/library', label: '音乐库', icon: 'i-disc' },
    { name: 'search', to: '/search', label: '搜索', icon: 'i-search' },
  ]
  if (isAdmin.value) {
    items.push({ name: 'admin-users', to: '/admin/users', label: '账号管理', icon: 'i-headphones' })
  }
  return items
})

const playlists = computed(() => catalogState.library.playlists.slice(0, 8))

const avatarArt = computed<ArtId>(() => {
  const art = authState.user?.avatar
  return isAvatarId(art) ? art : 'night'
})

const userLabel = computed(() => authState.user?.displayName || authState.user?.username || '')
const roleLabel = computed(() => (authState.user?.role === 'admin' ? '管理员' : '家庭成员'))

function isActive(name: string): boolean {
  if (name === 'home') return route.name === 'home'
  if (name === 'library') {
    return route.name === 'library' || route.name === 'playlist' || route.name === 'album'
  }
  if (name === 'search') return route.name === 'search'
  return route.name === name
}

function isPlayingPlaylist(id: string): boolean {
  return (
    playerState.sourceKind === 'playlist' &&
    playerState.sourceId === id &&
    Boolean(playerState.queue[playerState.index])
  )
}

onMounted(() => {
  if (!catalogState.library.loaded && !catalogState.library.loading) {
    void loadLibrary().catch(() => {})
  }
})
</script>

<template>
  <aside class="d-side" aria-label="侧栏">
    <RouterLink class="d-logo" to="/" aria-label="拾音首页">
      <span class="logo-tile lg">
        <svg viewBox="0 0 40 40" aria-hidden="true"><use href="#logo-bars" /></svg>
      </span>
      <div>
        <b>拾音</b>
        <small>SHIYIN</small>
      </div>
    </RouterLink>

    <nav class="d-nav" aria-label="主导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.name"
        :to="item.to"
        class="d-nav-item"
        :class="{ 'is-active': isActive(item.name) }"
        :aria-current="isActive(item.name) ? 'page' : undefined"
      >
        <AppIcon :name="item.icon" :size="20" />
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>

    <div class="d-side-label">
      <span>我的歌单</span>
      <RouterLink to="/library" aria-label="查看全部歌单">
        <AppIcon name="i-arrow-right" :size="15" />
      </RouterLink>
    </div>

    <ul class="d-plist">
      <li v-if="catalogState.library.loading && playlists.length === 0" class="d-plist-empty">正在加载歌单…</li>
      <li v-else-if="playlists.length === 0" class="d-plist-empty">还没有歌单</li>
      <li
        v-for="p in playlists"
        :key="p.id"
        :class="{ 'is-playing': isPlayingPlaylist(p.id) }"
      >
        <RouterLink
          class="d-plist-link"
          :to="{ name: 'playlist', params: { id: p.id } }"
          :aria-current="route.name === 'playlist' && route.params.id === p.id ? 'page' : undefined"
        >
          <Cover :cover-art="p.coverArt" :size="40" :radius="10" />
          <div>
            <b>{{ p.title.replace(/\n/g, ' ') }}</b>
            <small>
              <EqBars v-if="isPlayingPlaylist(p.id)" size="xs" />
              {{ p.songCount }} 首
            </small>
          </div>
        </RouterLink>
      </li>
    </ul>

    <div class="d-user">
      <RouterLink class="d-user-main" to="/profile" aria-label="账号资料">
        <Cover :art="avatarArt" :size="36" :radius="18" />
        <div>
          <b>{{ userLabel }}</b>
          <small>{{ roleLabel }}</small>
        </div>
      </RouterLink>
      <button
        type="button"
        class="d-user-theme"
        :aria-label="theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'"
        :title="theme === 'dark' ? '切换到浅色主题 · 晨雾' : '切换到深色主题 · 夜幕'"
        @click="toggleTheme"
      >
        <AppIcon :name="theme === 'dark' ? 'i-sun' : 'i-moon'" :size="17" />
      </button>
    </div>
  </aside>
</template>
