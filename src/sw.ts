/* ==========================================================================
   拾音 SHIYIN · Service Worker（vite-plugin-pwa injectManifest）
   - 应用外壳（HTML / JS / CSS / 图标）构建时预缓存 → 离线可打开
   - 中文字体分片、音频：运行时缓存 → 用过一次后离线可用，不拖慢首次安装
   - /api/tracks/:id/audio 首次播放时拉取完整文件缓存；<audio> 的 Range 请求从整首响应里切片返回
   ========================================================================== */
/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { createPartialResponse } from 'workbox-range-requests'
import { registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'

declare let self: ServiceWorkerGlobalScope

// 新版本立刻接管并激活（配合 registerType: 'autoUpdate'，页面会自动刷新到新版本）
self.addEventListener('install', () => {
  void self.skipWaiting()
})
clientsClaim()

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// 思源宋体 / 思源黑体按 unicode-range 拆成了很多分片，只缓存实际用到的那些
registerRoute(
  ({ request, url }) => request.destination === 'font' || url.pathname.endsWith('.woff2'),
  new CacheFirst({
    cacheName: 'shiyin-fonts-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 365, purgeOnQuotaError: true }),
    ],
  }),
)

const MEDIA_CACHE = 'shiyin-media-v1'
const KEEP_CACHES = ['shiyin-fonts-v1', MEDIA_CACHE]

// 音源（/api/tracks/:id/audio）：CacheFirst + Range 支持
registerRoute(
  ({ request, url }) =>
    request.destination === 'audio' ||
    /\/api\/tracks\/[^/]+\/audio$/.test(url.pathname),
  async ({ request }) => {
    const cache = await caches.open(MEDIA_CACHE)
    const key = request.url.split('#')[0]

    let full = await cache.match(key, { ignoreVary: true })
    if (!full) {
      // 不带 Range 拉整首，保证缓存里存的是完整的 200 响应（206 不能直接缓存）
      const res = await fetch(key, { credentials: 'same-origin' })
      if (!res.ok) return res
      try {
        await cache.put(key, res.clone())
      } catch {
        /* 缓存写入失败（如配额已满）不阻断播放 */
      }
      full = res
    }

    if (!request.headers.has('range')) return full
    try {
      return await createPartialResponse(request, full)
    } catch {
      return full
    }
  },
)

// 版本升级后清掉旧的字体 / 音源缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => /^shiyin-(fonts|media)-/.test(name) && !KEEP_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      )
    })(),
  )
})
