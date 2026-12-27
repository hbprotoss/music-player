import { expect, it } from 'vitest'
import { Semaphore } from './concurrency'

it('并发上限内立即执行，超出上限的任务排队等待', async () => {
  const sem = new Semaphore(2)
  const gates = Array.from({ length: 5 }, () => {
    let resolve!: () => void
    const promise = new Promise<void>((r) => {
      resolve = r
    })
    return { promise, resolve }
  })
  const started: number[] = []
  let active = 0
  let peak = 0

  const tasks = gates.map((gate, index) =>
    sem.run(async () => {
      started.push(index)
      active += 1
      peak = Math.max(peak, active)
      try {
        await gate.promise
        return index
      } finally {
        active -= 1
      }
    }),
  )

  await new Promise((r) => setTimeout(r, 0))
  expect(started).toEqual([0, 1])
  expect(peak).toBe(2)
  expect(sem.activeCount).toBe(2)
  expect(sem.pendingCount).toBe(3)

  gates[0]!.resolve()
  expect(await tasks[0]).toBe(0)
  await new Promise((r) => setTimeout(r, 0))
  expect(started).toEqual([0, 1, 2])
  expect(peak).toBe(2)

  gates[1]!.resolve()
  gates[2]!.resolve()
  expect(await Promise.all(tasks.slice(1, 3))).toEqual([1, 2])
  await new Promise((r) => setTimeout(r, 0))
  expect(started).toEqual([0, 1, 2, 3, 4])
  expect(peak).toBe(2)

  gates[3]!.resolve()
  gates[4]!.resolve()
  expect(await Promise.all(tasks.slice(3))).toEqual([3, 4])
  expect(sem.activeCount).toBe(0)
  expect(sem.pendingCount).toBe(0)
})

it('任务抛错后释放名额', async () => {
  const sem = new Semaphore(1)
  await expect(
    sem.run(async () => {
      throw new Error('boom')
    }),
  ).rejects.toThrow('boom')
  expect(sem.activeCount).toBe(0)
  expect(await sem.run(async () => 'ok')).toBe('ok')
})

it('拒绝非法并发上限', () => {
  expect(() => new Semaphore(0)).toThrow()
  expect(() => new Semaphore(1.5)).toThrow()
})
