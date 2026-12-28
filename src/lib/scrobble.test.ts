import { describe, expect, it, vi } from 'vitest'
import { createScrobbleTracker } from './scrobble'

describe('scrobble tracker', () => {
  it('start 发 submission=false；达到 min(50%, 240s) 后只发一次 true', () => {
    const send = vi.fn(async () => {})
    const tracker = createScrobbleTracker({ send, now: () => 1000 })
    tracker.start('t1', 200)
    expect(send).toHaveBeenLastCalledWith([{ id: 't1', time: 1000, submission: false }])
    tracker.update(99)
    expect(send).toHaveBeenCalledTimes(1)
    tracker.update(100)
    expect(send).toHaveBeenLastCalledWith([{ id: 't1', time: 1000, submission: true }])
    tracker.update(150)
    expect(send).toHaveBeenCalledTimes(2)
    tracker.finish()
  })

  it('长歌阈值取 240 秒；新的 start 重置会话；send 失败被吞掉', () => {
    const send = vi.fn(async () => {
      throw new Error('offline')
    })
    const tracker = createScrobbleTracker({ send, now: () => 5000 })
    tracker.start('long', 1000)
    tracker.update(239)
    expect(send).toHaveBeenCalledTimes(1)
    tracker.update(240)
    expect(send).toHaveBeenCalledTimes(2)
    tracker.start('other', 100)
    expect(send).toHaveBeenLastCalledWith([{ id: 'other', time: 5000, submission: false }])
    expect(send).toHaveBeenCalledTimes(3)
    tracker.finish()
    tracker.update(100)
    expect(send).toHaveBeenCalledTimes(3)
  })
})
