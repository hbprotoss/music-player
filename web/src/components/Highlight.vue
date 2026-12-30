<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{ text: string; query?: string }>(), { query: '' })

const parts = computed<{ text: string; hit: boolean }[]>(() => {
  const text = props.text
  const q = props.query.trim().toLowerCase()
  if (!q) return [{ text, hit: false }]
  const lower = text.toLowerCase()
  const out: { text: string; hit: boolean }[] = []
  let i = 0
  while (i < text.length) {
    const j = lower.indexOf(q, i)
    if (j === -1) {
      out.push({ text: text.slice(i), hit: false })
      break
    }
    if (j > i) out.push({ text: text.slice(i, j), hit: false })
    out.push({ text: text.slice(j, j + q.length), hit: true })
    i = j + q.length
  }
  return out
})
</script>

<template>
  <span
    ><template v-for="(p, i) in parts" :key="i"
      ><mark v-if="p.hit" class="hl">{{ p.text }}</mark
      ><template v-else>{{ p.text }}</template></template
    ></span
  >
</template>
