<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import { useDesktop } from '@/composables/useDesktop'
import { authState, logout } from '@/stores/auth'
import { showToast } from '@/stores/ui'

defineOptions({ name: 'AdminLayout' })

const route = useRoute()
const router = useRouter()
const isDesktop = useDesktop()
const loggingOut = ref(false)

const pageTitle = computed(() => (typeof route.meta.title === 'string' ? route.meta.title : '管理后台'))
const displayName = computed(() => authState.user?.displayName || authState.user?.username || '')

async function onLogout(): Promise<void> {
  if (loggingOut.value) return
  loggingOut.value = true
  let failed = false
  try {
    await logout()
  } catch {
    failed = true
  } finally {
    loggingOut.value = false
  }
  showToast(failed ? '退出请求失败，已清除本地登录状态' : '已退出登录')
  await router.replace({ name: 'login' })
}
</script>

<template>
  <div class="admin-shell">
    <aside class="admin-sidebar">
      <div class="admin-brand">
        <span class="admin-logo" aria-hidden="true">
          <svg viewBox="0 0 40 40"><use href="#logo-bars" /></svg>
        </span>
        <span class="admin-brand-text">
          <b>拾音管理后台</b>
          <small>SHIYIN ADMIN</small>
        </span>
      </div>

      <nav class="admin-nav" aria-label="主导航">
        <RouterLink class="admin-nav-item" :to="{ name: 'admin-overview' }">
          <AppIcon name="i-dashboard" :size="16" />
          <span>概览</span>
        </RouterLink>

        <p class="admin-nav-group">账号管理</p>
        <RouterLink class="admin-nav-item" :to="{ name: 'admin-users' }">
          <AppIcon name="i-list" :size="16" />
          <span>家人账号</span>
        </RouterLink>
        <RouterLink class="admin-nav-item" :to="{ name: 'admin-navidrome' }">
          <AppIcon name="i-link" :size="16" />
          <span>Navidrome 绑定</span>
        </RouterLink>
      </nav>

      <p class="admin-sidebar-foot">账号管理功能仅在 PC 端开放</p>
    </aside>

    <div class="admin-main">
      <header class="admin-header">
        <h1 class="admin-page-title">{{ pageTitle }}</h1>
        <div class="admin-header-right">
          <span v-if="authState.user" class="admin-header-user">
            <span class="admin-header-avatar" aria-hidden="true">{{ displayName.slice(0, 1) }}</span>
            <span>{{ displayName }}</span>
          </span>
          <button type="button" class="admin-btn" :disabled="loggingOut" @click="onLogout">
            <AppIcon name="i-logout" :size="14" />
            {{ loggingOut ? '退出中…' : '退出登录' }}
          </button>
        </div>
      </header>

      <RouterView v-if="isDesktop" />
      <div v-else class="admin-desktop-only">
        <AppIcon name="i-headphones" :size="28" />
        <b>账号管理功能请在电脑端使用</b>
        <p>请使用宽度不小于 1024px 的电脑浏览器打开本页面。</p>
      </div>
    </div>
  </div>
</template>
