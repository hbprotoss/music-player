<script setup lang="ts">
import { computed, ref } from 'vue'

const props = withDefaults(
  defineProps<{ progress: number; bars?: number; seed?: number; interactive?: boolean; label?: string }>(),
  { bars: 48, seed: 1, interactive: true, label: '播放进度' },
)

const emit = defineEmits<{ (e: 'seek', ratio: number): void }>()

/** 由 seed 决定的伪随机波形高度（与设计稿生成算法一致，同一首歌始终同一条波形） */
const heights = computed<number[]>(() => {
  const n = props.bars
  const seed = props.seed
  const list: number[] = []
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0
    const env = 0.62 + 0.38 * Math.sin(t * Math.PI)
    const r1 = Math.abs(Math.sin((i + 1) * 12.9898 * seed + seed * 1.7) * 43758.5453) % 1
    const r2 = Math.abs(Math.sin((i + 1) * 4.1414 + seed * 3.3) * 15731.743) % 1
    const h = Math.round(16 + env * (18 + r1 * 46 + r2 * 22))
    list.push(Math.min(96, h))
  }
  return list
})

const clamped = computed(() => Math.min(1, Math.max(0, props.progress)))
const curIndex = computed(() => Math.min(props.bars - 1, Math.floor(clamped.value * props.bars)))
const percent = computed(() => Math.round(clamped.value * 100))

const el = ref<HTMLDivElement | null>(null)
let dragging = false

function ratioFrom(e: PointerEvent): number {
  const box = el.value?.getBoundingClientRect()
  if (!box || !box.width) return 0
  return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
}

function onPointerDown(e: PointerEvent): void {
  if (!props.interactive || !el.value) return
  dragging = true
  try {
    el.value.setPointerCapture(e.pointerId)
  } catch {
    /* 忽略 */
  }
  emit('seek', ratioFrom(e))
}

function onPointerMove(e: PointerEvent): void {
  if (!dragging) return
  emit('seek', ratioFrom(e))
}

function onPointerUp(e: PointerEvent): void {
  if (!dragging) return
  dragging = false
  try {
    el.value?.releasePointerCapture(e.pointerId)
  } catch {
    /* 忽略 */
  }
}

function onKey(e: KeyboardEvent): void {
  if (!props.interactive) return
  const step = e.shiftKey ? 0.1 : 0.03
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
    emit('seek', Math.min(1, clamped.value + step))
    e.preventDefault()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
    emit('seek', Math.max(0, clamped.value - step))
    e.preventDefault()
  } else if (e.key === 'Home') {
    emit('seek', 0)
    e.preventDefault()
  } else if (e.key === 'End') {
    emit('seek', 1)
    e.preventDefault()
  }
}
</script>

<template>
  <div
    ref="el"
    class="wave"
    :class="{ 'is-interactive': interactive }"
    role="slider"
    :tabindex="interactive ? 0 : undefined"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="percent"
    :aria-valuetext="`${percent}%`"
    :aria-disabled="interactive ? undefined : 'true'"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @keydown="onKey"
  >
    <i
      v-for="(h, i) in heights"
      :key="i"
      :class="i < curIndex ? 'on' : i === curIndex ? 'cur' : ''"
      :style="{ height: h + '%' }"
    ></i>
  </div>
</template>
