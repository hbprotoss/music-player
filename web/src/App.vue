<script setup lang="ts">
import { computed } from 'vue'
import { useDesktop } from '@/composables/useDesktop'
import { toast } from '@/stores/ui'

const isDesktop = useDesktop()
const stageClass = computed(() => ({ 'is-desktop': isDesktop.value }))
</script>

<template>
  <div class="app-stage" :class="stageClass">
    <div class="app-frame">
      <div class="app-shell">
        <RouterView v-slot="{ Component }">
          <Transition name="view-fade">
            <component :is="Component" />
          </Transition>
        </RouterView>

        <Transition name="toast">
          <div v-if="toast" class="toast" role="status" aria-live="polite">{{ toast }}</div>
        </Transition>
      </div>
    </div>
  </div>
</template>
