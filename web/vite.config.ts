import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

// web/ 即 Vite 项目根目录（index.html、public/、src/ 都相对于它）
const webRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: webRoot,
  // 相对路径 + hash 路由：构建产物可放在任意静态目录 / 子路径下直接托管
  base: './',
  plugins: [
    vue(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      // 在 main.ts 里用 virtual:pwa-register 手动注册（见 web/src/main.ts）
      injectRegister: false,
      injectManifest: {
        // 预缓存应用外壳；字体分片与 /api 音频改为运行时缓存，见 web/src/sw.ts
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        globIgnores: ['**/*.woff2', '**/*.mp3'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      manifest: {
        id: './',
        name: '拾音 SHIYIN',
        short_name: '拾音',
        description: '把喜欢的声音，捡回来。移动端优先的音乐播放器。',
        lang: 'zh-CN',
        dir: 'ltr',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        // 静态兜底色：与深色主题「夜幕」一致；运行时会通过 <meta name="theme-color"> 跟随浅色主题
        theme_color: '#0C0C10',
        background_color: '#0C0C10',
        categories: ['music', 'entertainment'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          {
            name: '搜索音乐',
            short_name: '搜索',
            description: '搜索歌曲、专辑、歌单',
            url: './#/search',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: '音乐库',
            short_name: '音乐库',
            description: '全部歌曲、专辑与歌单',
            url: './#/library',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      devOptions: {
        // 开发服务器默认不启用 Service Worker；用 `npm run build && npm run preview` 验证 PWA
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
    // 开发时把 /api 代理到本地 BFF（默认端口 8787，可用 .env 的 PORT 修改 BFF 端口后同步调整这里）
    proxy: { '/api': 'http://localhost:8787' },
  },
  preview: {
    // 预览构建产物时同样代理 /api，登录等接口仍由本地 BFF 提供
    proxy: { '/api': 'http://localhost:8787' },
  },
})
