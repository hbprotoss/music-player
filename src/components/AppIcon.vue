<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number | string }>(), { size: 20 })
</script>

<template>
  <svg class="ic" :width="size" :height="size" aria-hidden="true" focusable="false"><use :href="'#' + name" /></svg>
</template>
