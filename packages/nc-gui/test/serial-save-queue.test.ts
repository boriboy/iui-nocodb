import { describe, expect, it, vi } from 'vitest'
import { createSerialSaveQueue } from '../utils/serialSaveQueue'

function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, resolve: release }
}

describe('serial save queue', () => {
  it('serializes overlapping saves and saves edits made during an in-flight save', async () => {
    const first = deferred()
    const save = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValue(undefined)
    const queue = createSerialSaveQueue(save)
    queue.request()
    const initialFlush = queue.flush()
    queue.request()
    queue.request()
    const overlappingFlush = queue.flush()
    expect(save).toHaveBeenCalledTimes(1)
    first.resolve()
    await Promise.all([initialFlush, overlappingFlush])
    expect(save).toHaveBeenCalledTimes(2)
    expect(queue.hasPending()).toBe(false)
  })

  it('keeps failed saves pending and allows an explicit retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    const queue = createSerialSaveQueue(save)
    queue.request()
    await expect(queue.flush()).rejects.toThrow('offline')
    expect(queue.hasPending()).toBe(true)
    await queue.flush()
    expect(queue.hasPending()).toBe(false)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('does not lose a request made while an empty flush is settling', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const queue = createSerialSaveQueue(save)
    const first = queue.flush()
    queue.request()
    await Promise.all([first, queue.flush()])
    expect(save).toHaveBeenCalledTimes(1)
    expect(queue.hasPending()).toBe(false)
  })
})
