import { describe, expect, it } from 'vitest'
import type { LyricsLine } from '@/api/music'
import { activeLyricIndex, lyricSeekTime } from './lyrics'

describe('lyrics helpers', () => {
  it('同步歌词按 start 定位当前句，首句前为 0，末尾停留最后一句', () => {
    const lines: LyricsLine[] = [
      { start: 0, text: 'a' },
      { start: 5, text: 'b' },
      { start: 10, text: 'c' },
    ]
    expect(activeLyricIndex(lines, 0, 20)).toBe(0)
    expect(activeLyricIndex(lines, 4.9, 20)).toBe(0)
    expect(activeLyricIndex(lines, 5, 20)).toBe(1)
    expect(activeLyricIndex(lines, 19, 20)).toBe(2)
  })

  it('同步歌词首句时间晚于 0 时首句前仍定位到第 0 句', () => {
    const lines: LyricsLine[] = [
      { start: 8, text: 'a' },
      { start: 12, text: 'b' },
    ]
    expect(activeLyricIndex(lines, 0, 30)).toBe(0)
    expect(activeLyricIndex(lines, 7.9, 30)).toBe(0)
    expect(activeLyricIndex(lines, 12, 30)).toBe(1)
    expect(activeLyricIndex(lines, 100, 30)).toBe(1)
  })

  it('忽略非有限的 start，仅按有限 start 定位', () => {
    const lines: LyricsLine[] = [
      { start: 0, text: 'a' },
      { start: Number.NaN, text: 'b' },
      { start: 10, text: 'c' },
    ]
    expect(activeLyricIndex(lines, 6, 20)).toBe(0)
    expect(activeLyricIndex(lines, 10, 20)).toBe(2)
  })

  it('无时间轴时按进度均分；点击定位优先 start 或均分中点', () => {
    const lines: LyricsLine[] = [{ text: 'a' }, { text: 'b' }, { text: 'c' }]
    expect(activeLyricIndex(lines, 3, 30)).toBe(0)
    expect(activeLyricIndex(lines, 15, 30)).toBe(1)
    expect(lyricSeekTime([{ start: 7, text: 'x' }], 0, 30)).toBe(7)
    expect(lyricSeekTime(lines, 1, 30)).toBe(15)
    expect(lyricSeekTime(lines, 99, 30)).toBe(25)
    expect(lyricSeekTime(lines, -1, 30)).toBe(5)
  })

  it('空歌词返回 0；无时间轴且时长无效时定位到 0', () => {
    expect(activeLyricIndex([], 10, 30)).toBe(0)
    expect(activeLyricIndex([{ text: 'a' }, { text: 'b' }], 10, 0)).toBe(1)
    expect(lyricSeekTime([], 0, 30)).toBe(0)
    expect(lyricSeekTime([{ text: 'a' }, { text: 'b' }], 1, 0)).toBe(0)
  })
})
