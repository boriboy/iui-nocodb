export function createSerialSaveQueue(save: () => Promise<void>) {
  let requested = 0
  let saved = 0
  let running: Promise<void> | null = null

  function request() {
    requested += 1
  }

  function flush(): Promise<void> {
    if (!running) {
      running = (async () => {
        while (saved < requested) {
          const revision = requested
          await save()
          saved = revision
        }
      })().finally(() => {
        running = null
      })
    }
    return running.then(() => (saved < requested ? flush() : undefined))
  }

  /** Forgets what was asked for and not saved yet */
  function drop() {
    saved = requested
  }

  return { request, flush, drop, hasPending: () => saved < requested }
}
