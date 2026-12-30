import { createApp } from 'vue'

// 字体：思源宋体 / 思源黑体（可变字体，按 unicode-range 分片按需加载）+ 内置拉丁子集
import '@fontsource-variable/noto-serif-sc'
import '@fontsource-variable/noto-sans-sc'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/light.css'
import './styles/app.css'
import './styles/auth.css'
import './styles/desktop.css'

import App from './App.vue'
import { router } from './router'
import { watchSystemTheme } from './stores/ui'

createApp(App).use(router).mount('#app')

watchSystemTheme()
