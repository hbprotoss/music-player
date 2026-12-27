/* ==========================================================================
   拾音 SHIYIN · 音频与锁屏封面资源
   音频：scripts/make_audio.py 合成的占位音源（每首时长与曲库一致）
   封面：scripts/make-artwork.mjs 从 index.html 的 #art-* 矢量插画导出的 PNG
   ========================================================================== */
import type { ArtId } from '@/data/catalog'

// 构建时由 Vite 生成带哈希的静态资源 URL；开发时指向源文件
const audioFiles = import.meta.glob('../assets/audio/*.mp3', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const artworkFiles = import.meta.glob('../assets/artwork/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

export function audioUrl(trackId: string): string {
  return audioFiles[`../assets/audio/${trackId}.mp3`] ?? ''
}

/** 绝对地址：Media Session 的封面与通知栏需要可解析的完整 URL */
export function artworkUrl(art: ArtId): string {
  const url = artworkFiles[`../assets/artwork/${art}.png`]
  return url ? new URL(url, document.baseURI).href : ''
}
