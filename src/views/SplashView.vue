<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const timers: number[] = []

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    timers.push(window.setTimeout(resolve, ms))
  })
}

onMounted(async () => {
  // 至少停 1.45 秒，并等关键字体就绪（最多再等 2.2 秒）
  const minShow = wait(1450)
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve()
  await Promise.all([minShow, Promise.race([fonts, wait(2200)])])
  try {
    sessionStorage.setItem('shiyin-session-started', '1')
  } catch {
    /* 忽略 */
  }
  void router.replace({ name: 'home' })
})

onBeforeUnmount(() => {
  timers.forEach((t) => window.clearTimeout(t))
})
</script>

<template>
  <div class="screen splash-screen" style="--a1: #FF6B3D; --a2: #7C5CFC">
    <div class="ambient" aria-hidden="true"></div>
    <div class="splash-glow" aria-hidden="true"></div>

    <div class="splash-body">
      <span class="logo-tile xl">
        <svg viewBox="0 0 40 40" aria-hidden="true"><use href="#logo-bars" /></svg>
      </span>
      <h1>拾音</h1>
      <p class="splash-en">S H I Y I N</p>
      <p class="splash-tag">把喜欢的声音，捡回来。</p>
      <div class="splash-load" role="progressbar" aria-label="正在启动"><i></i></div>
    </div>

    <div class="splash-foot">
      <p>SHIYIN · PWA MUSIC PLAYER</p>
      <p>离线可用 · 本地优先</p>
    </div>
  </div>
</template>
