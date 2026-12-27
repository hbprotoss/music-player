<script setup lang="ts">
import { computed } from 'vue'
import type { ArtId } from '@/data/catalog'
import AlbumArt from './AlbumArt.vue'

const props = withDefaults(
  defineProps<{ art: ArtId; size?: number | string; radius?: number | string; fluid?: boolean }>(),
  { size: 48, radius: 14, fluid: false },
)

function css(v: number | string): string {
  return typeof v === 'number' ? `${v}px` : v
}

const style = computed(() => (props.fluid ? {} : { '--s': css(props.size), '--r': css(props.radius) }))
</script>

<template>
  <div class="cover" :class="{ 'cover-fluid': fluid }" :style="style">
    <AlbumArt :art="art" />
    <slot />
  </div>
</template>
