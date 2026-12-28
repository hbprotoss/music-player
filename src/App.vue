<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { router } from '@/router'
import { useDesktop } from '@/composables/useDesktop'
import { showToast, toast } from '@/stores/ui'
import DesktopPlayer from '@/components/DesktopPlayer.vue'
import DesktopSidebar from '@/components/DesktopSidebar.vue'

/** 页面切换过渡：按「叠加层深度」决定方向（up 升起 / down 退场 / fade 普通切换） */
const transitionName = ref('view-none')
const isDesktop = useDesktop()

router.afterEach((to, from) => {
  if (!from.name || to.name === 'splash' || from.name === 'splash') {
    transitionName.value = 'view-none'
    return
  }
  // 正在播放 ⇄ 歌词：由共享元素 FLIP 动画接管，页面本身不再整页滑动
  if (
    (from.name === 'now-playing' && to.name === 'lyrics') ||
    (from.name === 'lyrics' && to.name === 'now-playing')
  ) {
    transitionName.value = 'view-morph'
    return
  }
  const fromDepth = from.meta.overlayDepth ?? 0
  const toDepth = to.meta.overlayDepth ?? 0
  transitionName.value = toDepth > fromDepth ? 'view-up' : toDepth < fromDepth ? 'view-down' : 'view-fade'
})

function viewKey(r: { name?: unknown; fullPath: string }): string {
  return r.name === 'playlist' || r.name === 'album' ? r.fullPath : String(r.name ?? 'view')
}

const currentRoute = computed(() => router.currentRoute.value)

watch(isDesktop, (desktop) => {
  if (!desktop && router.currentRoute.value.meta.requiresAdmin) {
    showToast('账号管理功能请在电脑端使用')
    void router.replace({ name: 'home' })
  }
})

function onGlobalKey(e: KeyboardEvent): void {
  if (!isDesktop.value) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    const focus = (): void => {
      window.dispatchEvent(new CustomEvent('shiyin:focus-search'))
    }
    if (router.currentRoute.value.name !== 'search') {
      void router.push({ name: 'search' }).then(focus)
    } else {
      focus()
    }
  }
}

onMounted(() => window.addEventListener('keydown', onGlobalKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey))
const immersive = computed(() => (currentRoute.value.meta.overlayDepth ?? 0) > 0)
const standalone = computed(() => currentRoute.value.name === 'login' || currentRoute.value.name === 'splash')
// PC 端叠加层也保留侧栏 / 播放条（仅设为 inert），避免进出沉浸页时整页网格重排
const showChrome = computed(() => isDesktop.value && !standalone.value)
const stageClass = computed(() => ({
  'is-desktop': isDesktop.value,
  'is-immersive': isDesktop.value && immersive.value,
  'is-standalone': isDesktop.value && standalone.value,
}))
</script>

<template>
  <div class="app-stage" :class="stageClass">
    <DesktopSidebar v-if="showChrome" :inert="immersive || undefined" :aria-hidden="immersive || undefined" />

    <div class="app-frame">
      <div class="app-shell">
        <RouterView v-slot="{ Component, route: r }">
          <Transition :name="transitionName">
            <KeepAlive :include="['HomeView', 'LibraryView', 'SearchView']">
              <component :is="Component" :key="viewKey(r)" />
            </KeepAlive>
          </Transition>
        </RouterView>

        <Transition name="toast">
          <div v-if="toast" class="toast" role="status" aria-live="polite">{{ toast }}</div>
        </Transition>
      </div>
    </div>

    <DesktopPlayer v-if="showChrome" :inert="immersive || undefined" :aria-hidden="immersive || undefined" />
  </div>
</template>
