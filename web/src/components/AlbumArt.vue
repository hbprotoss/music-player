<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DEFAULT_ART_ID, type ArtId } from '@/lib/art'
import { coverUrl } from '@/lib/musicMedia'

const props = withDefaults(
  defineProps<{
    art?: ArtId
    coverArt?: string | null
    src?: string | null
  }>(),
  { art: undefined, coverArt: null, src: null },
)

const imageSrc = computed(() => props.src || (props.coverArt ? coverUrl(props.coverArt, 512) : ''))
const failed = ref(false)
watch(
  () => [props.src, props.coverArt],
  () => {
    failed.value = false
  },
)
</script>

<template>
  <img
    v-if="imageSrc && !failed"
    class="art-img"
    :src="imageSrc"
    alt=""
    @error="failed = true"
  />
  <svg v-else viewBox="0 0 300 300" aria-hidden="true" focusable="false">
    <use :href="'#art-' + (art ?? DEFAULT_ART_ID)" />
  </svg>
</template>
