<script setup lang="ts">
withDefaults(defineProps<{ size?: 'xs' | 'sm' | '' }>(), { size: '' })
</script>

<template>
  <span class="eq" :class="size ? 'eq-' + size : ''" aria-hidden="true"><i></i><i></i><i></i></span>
</template>
