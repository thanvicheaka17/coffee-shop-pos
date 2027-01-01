import { clientEntry, type Handle } from 'remix/component'

import { LIVE_PATH } from '../../../ui/public/live-path.ts'

const FIRST_RETRY = 2_000
const LAST_RETRY = 30_000

/** Loads the dashboard's figures again whenever an order is created or changed. Shows nothing. */
export const LiveUpdates = clientEntry(import.meta.url, function LiveUpdates(handle: Handle) {
  let missed = false
  let wait = FIRST_RETRY
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let loading = false
  let again = false

  handle.queueTask(() => {
    connect()
    document.addEventListener(
      'visibilitychange',
      () => {
        if (missed) void refresh()
      },
      { signal: handle.signal },
    )
    handle.signal.addEventListener('abort', () => {
      clearTimeout(retry)
      socket?.close()
    })
  })

  function connect() {
    let current = (socket = new WebSocket(location.origin.replace('http', 'ws') + LIVE_PATH))
    current.addEventListener('open', () => {
      wait = FIRST_RETRY
      // Orders may have come in while the connection was lost.
      if (missed) void refresh()
    })
    current.addEventListener('message', () => void refresh())
    current.addEventListener('close', () => {
      if (handle.signal.aborted) return
      missed = true
      retry = setTimeout(connect, wait)
      wait = Math.min(wait * 2, LAST_RETRY)
    })
  }

  /** Only one at a time. A page nobody looks at waits until it is opened again. */
  async function refresh() {
    missed = true
    if (document.hidden) return
    if (loading) {
      again = true
      return
    }
    loading = true
    do {
      again = false
      missed = false
      try {
        await handle.frames.top.reload()
      } catch {
        missed = true
      }
    } while (again && !handle.signal.aborted)
    loading = false
  }

  return () => null
})
