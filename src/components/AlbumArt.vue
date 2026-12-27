<script setup lang="ts">
import type { ArtId } from '@/data/catalog'

defineProps<{ art: ArtId }>()
</script>

<template>
  <svg viewBox="0 0 300 300" aria-hidden="true" focusable="false"><use :href="'#art-' + art" /></svg>
</template>
