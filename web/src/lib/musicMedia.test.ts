// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { audioUrl, coverUrl, formatLabel, trackArtworkUrl } from './musicMedia'

describe('musicMedia', () => {
  it('生成同源稳定音频与封面 URL', () => {
    expect(audioUrl('t 1')).toBe(new URL('api/tracks/t%201/audio', document.baseURI).href)
    expect(coverUrl('al-1', 256)).toBe(new URL('api/cover/al-1?size=256', document.baseURI).href)
    expect(coverUrl(undefined)).toBe('')
  })

  it('trackArtworkUrl 默认请求 512 封面，无封面返回空字符串', () => {
    expect(trackArtworkUrl({ coverArt: 'al-1' })).toBe(
      new URL('api/cover/al-1?size=512', document.baseURI).href,
    )
    expect(trackArtworkUrl({})).toBe('')
  })

  it('formatLabel 按格式与码率生成角标', () => {
    expect(formatLabel({ suffix: 'flac', bitRate: 900 })).toBe('FLAC · 无损')
    expect(formatLabel({ suffix: 'mp3', bitRate: 320 })).toBe('MP3 · 320k')
    expect(formatLabel({ suffix: 'mp3', bitRate: 320000 })).toBe('MP3 · 320k')
    expect(formatLabel({ suffix: 'ogg' })).toBe('OGG')
    expect(formatLabel({})).toBe('音频')
  })

  it('formatLabel 识别无损后缀与 contentType 回退', () => {
    expect(formatLabel({ suffix: 'WAV' })).toBe('WAV · 无损')
    expect(formatLabel({ suffix: 'alac' })).toBe('ALAC · 无损')
    expect(formatLabel({ contentType: 'audio/mpeg' })).toBe('MPEG')
    expect(formatLabel({ contentType: 'audio/mpeg', bitRate: 128000 })).toBe('MPEG · 128k')
    expect(formatLabel({ suffix: 'mp3', bitRate: 0 })).toBe('MP3')
  })
})
