<script setup lang="ts">
import { ref } from 'vue'
import { router } from '@/router'
import { toast } from '@/stores/ui'

/** 页面切换过渡：按「叠加层深度」决定方向（up 升起 / down 退场 / fade 普通切换） */
const transitionName = ref('view-none')

router.afterEach((to, from) => {
  if (!from.name || to.name === 'splash' || from.name === 'splash') {
    transitionName.value = 'view-none'
    return
  }
  const fromDepth = from.meta.overlayDepth ?? 0
  const toDepth = to.meta.overlayDepth ?? 0
  transitionName.value = toDepth > fromDepth ? 'view-up' : toDepth < fromDepth ? 'view-down' : 'view-fade'
})

function viewKey(r: { name?: unknown; fullPath: string }): string {
  return r.name === 'playlist' || r.name === 'album' ? r.fullPath : String(r.name ?? 'view')
}
</script>

<template>
  <div class="app-stage">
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
  </div>
</template>
