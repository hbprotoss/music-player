import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// web/ 即 Vite 项目根目录（index.html、public/、src/ 都相对于它）
const webRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root: webRoot,
  // 相对路径 + hash 路由：构建产物可放在任意静态目录 / 子路径下直接托管
  base: './',
  plugins: [vue()],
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
