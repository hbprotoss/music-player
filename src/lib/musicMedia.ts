import { apiUrl } from '../api/client'
import type { Track } from '../api/music'

const LOSSLESS_SUFFIXES = new Set(['flac', 'wav', 'alac', 'aiff', 'aif', 'ape', 'dsf', 'dff'])

export function audioUrl(trackId: string): string {
  return apiUrl(`api/tracks/${encodeURIComponent(trackId)}/audio`)
}

export function coverUrl(coverArtId: string | undefined | null, size = 512): string {
  if (!coverArtId) return ''
  return `${apiUrl(`api/cover/${encodeURIComponent(coverArtId)}`)}?size=${size}`
}

export function trackArtworkUrl(track: Pick<Track, 'coverArt'>): string {
  return coverUrl(track.coverArt, 512)
}

export function formatLabel(
  track: Pick<Track, 'suffix' | 'bitRate' | 'contentType'>,
): string {
  const rawSuffix = track.suffix?.trim() ?? ''
  let label = rawSuffix ? rawSuffix.toUpperCase() : ''
  if (!label && track.contentType) {
    const mime = track.contentType.split(';', 1)[0]?.trim() ?? ''
    const subtype = mime.includes('/') ? mime.slice(mime.indexOf('/') + 1) : mime
    if (subtype && subtype !== '*') label = subtype.toUpperCase()
  }
  if (!label) return '音频'
  if (LOSSLESS_SUFFIXES.has(label.toLowerCase())) return `${label} · 无损`
  const bitRate = track.bitRate
  if (typeof bitRate === 'number' && Number.isFinite(bitRate) && bitRate > 0) {
    // Navidrome/OpenSubsonic 的 bitRate 单位为 kbps；兼容部分上游返回的 bps
    const kbps = bitRate >= 10000 ? bitRate / 1000 : bitRate
    return `${label} · ${Math.round(kbps)}k`
  }
  return label
}
