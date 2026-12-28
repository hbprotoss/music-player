import { createApp, watch } from 'vue'
import { registerSW } from 'virtual:pwa-register'

// 字体：思源宋体 / 思源黑体（可变字体，按 unicode-range 分片按需加载）+ 内置拉丁子集
import '@fontsource-variable/noto-serif-sc'
import '@fontsource-variable/noto-sans-sc'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/screens.css'
import './styles/light.css'
import './styles/app.css'
import './styles/auth.css'
import './styles/desktop.css'

import App from './App.vue'
import { router } from './router'
import { authState } from './stores/auth'
import { clearLikes, initPlayer, loadStarred } from './stores/player'
import { watchSystemTheme } from './stores/ui'

createApp(App).use(router).mount('#app')

initPlayer()
watchSystemTheme()

watch(
  () => authState.user?.id,
  (id, prev) => {
    if (id) void loadStarred()
    else if (prev) clearLikes()
  },
  { immediate: true },
)

// Service Worker：预缓存应用外壳，离线可打开；有新版本时自动更新（失败时静默，不影响在线使用）
registerSW({ immediate: true })
