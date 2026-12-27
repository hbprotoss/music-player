<script setup lang="ts">
import { useRoute } from 'vue-router'
import AppIcon from './AppIcon.vue'

const route = useRoute()

const tabs = [
  { name: 'home', to: '/', label: '首页', icon: 'i-home' },
  { name: 'library', to: '/library', label: '音乐库', icon: 'i-disc' },
  { name: 'search', to: '/search', label: '搜索', icon: 'i-search' },
] as const

function isActive(name: string): boolean {
  return route.name === name || (name === 'library' && (route.name === 'playlist' || route.name === 'album'))
}
</script>

<template>
  <nav class="tabbar" aria-label="主导航">
    <RouterLink
      v-for="t in tabs"
      :key="t.name"
      :to="t.to"
      class="tab"
      :class="{ 'is-active': isActive(t.name) }"
      :aria-current="route.name === t.name ? 'page' : undefined"
    >
      <span class="tab-ic"><AppIcon :name="t.icon" :size="21" /></span>
      <span>{{ t.label }}</span>
    </RouterLink>
  </nav>
</template>
