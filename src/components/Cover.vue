<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DEFAULT_ART_ID, type ArtId } from '@/lib/art'
import { coverUrl } from '@/lib/musicMedia'
import AlbumArt from './AlbumArt.vue'

const props = withDefaults(
  defineProps<{
    art?: ArtId
    coverArt?: string | null
    src?: string | null
    size?: number | string
    radius?: number | string
    fluid?: boolean
    alt?: string
  }>(),
  { size: 48, radius: 14, fluid: false, alt: '' },
)

function css(v: number | string): string {
  return typeof v === 'number' ? `${v}px` : v
}

const requestedSize = computed(() => {
  if (props.fluid) return 512
  return typeof props.size === 'number' ? Math.min(1024, Math.max(64, Math.round(props.size * 2))) : 512
})

const imageSrc = computed(() =>
  props.src || (props.coverArt ? coverUrl(props.coverArt, requestedSize.value) : ''),
)

const failed = ref(false)
watch(
  () => [props.src, props.coverArt, props.size, props.fluid],
  () => {
    failed.value = false
  },
)

const style = computed(() => (props.fluid ? {} : { '--s': css(props.size), '--r': css(props.radius) }))
</script>

<template>
  <div class="cover" :class="{ 'cover-fluid': fluid }" :style="style">
    <img
      v-if="imageSrc && !failed"
      class="cover-img"
      :src="imageSrc"
      :alt="alt"
      loading="lazy"
      decoding="async"
      @error="failed = true"
    />
    <AlbumArt v-else :art="art ?? DEFAULT_ART_ID" />
    <slot />
  </div>
</template>
