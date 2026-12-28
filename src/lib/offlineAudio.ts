/* ==========================================================================
   拾音 SHIYIN · 离线音频缓存
   与 Service Worker 共用同一个 Cache Storage（shiyin-media-v1）：
   歌单 / 专辑页的「下载」把整张列表的音源预先拉取进来，离线也能播放
   ========================================================================== */
import { audioUrl } from '@/lib/musicMedia'

const CACHE_NAME = 'shiyin-media-v1'

function cachesAvailable(): boolean {
  return typeof caches !== 'undefined'
}

function absoluteAudioUrl(trackId: string): string {
  const url = audioUrl(trackId)
  return url ? new URL(url, document.baseURI).href : ''
}

async function openMediaCache(): Promise<Cache> {
  return caches.open(CACHE_NAME)
}

/** 整张列表是否都已缓存 */
export async function allTracksCached(ids: string[]): Promise<boolean> {
  if (!ids.length || !cachesAvailable()) return false
  const cache = await openMediaCache()
  for (const id of ids) {
    const url = absoluteAudioUrl(id)
    if (!url || !(await cache.match(url))) return false
  }
  return true
}

/** 逐首拉取完整音频并写入缓存；任一首失败会抛错（已完成的保留） */
export async function cacheTracks(ids: string[], onProgress?: (done: number, total: number) => void): Promise<void> {
  if (!cachesAvailable()) throw new Error('当前浏览器不支持离线缓存')
  const cache = await openMediaCache()
  for (let i = 0; i < ids.length; i++) {
    const url = absoluteAudioUrl(ids[i])
    if (url && !(await cache.match(url))) {
      const res = await fetch(url, { credentials: 'same-origin' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await cache.put(url, res)
    }
    onProgress?.(i + 1, ids.length)
  }
}

/** 清除这些曲目的离线缓存 */
export async function removeCachedTracks(ids: string[]): Promise<void> {
  if (!cachesAvailable()) return
  const cache = await openMediaCache()
  await Promise.all(
    ids.map((id) => {
      const url = absoluteAudioUrl(id)
      return url ? cache.delete(url) : Promise.resolve(false)
    }),
  )
}
