const FIRST_RETRY = 2_000
const LAST_RETRY = 30_000
const REFRESH_RETRY = 5_000

/** What changed, as the API names it. 'missed' stands for anything: nobody was listening. */
export type LiveChange = 'orders_changed' | 'menu_changed' | 'customers_changed' | 'missed'

/**
 * Calls `refresh` whenever the server says that something changed, and after a lost connection.
 * Only one call at a time. A page nobody looks at waits until it is opened again. When `refresh`
 * fails, it is tried again with the same changes.
 */
export function watchLive(
  path: string,
  signal: AbortSignal,
  refresh: (changes: ReadonlySet<LiveChange>) => Promise<void>,
) {
  let changes = new Set<LiveChange>()
  let wait = FIRST_RETRY
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let refreshRetry: ReturnType<typeof setTimeout> | undefined
  let running = false

  connect()
  document.addEventListener('visibilitychange', () => void run(), { signal })
  signal.addEventListener('abort', () => {
    clearTimeout(retry)
    clearTimeout(refreshRetry)
    socket?.close()
  })

  function connect() {
    let current = (socket = new WebSocket(location.origin.replace('http', 'ws') + path))
    current.addEventListener('open', () => {
      wait = FIRST_RETRY
      void run()
    })
    current.addEventListener('message', (event) => {
      changes.add((JSON.parse(String(event.data)) as { type: LiveChange }).type)
      void run()
    })
    current.addEventListener('close', () => {
      if (signal.aborted) return
      changes.add('missed')
      retry = setTimeout(connect, wait)
      wait = Math.min(wait * 2, LAST_RETRY)
    })
  }

  async function run() {
    if (running) return
    running = true
    clearTimeout(refreshRetry)
    while (changes.size > 0 && !document.hidden && !signal.aborted) {
      let current = changes
      changes = new Set()
      try {
        await refresh(current)
      } catch {
        for (let change of current) changes.add(change)
        if (!signal.aborted) refreshRetry = setTimeout(() => void run(), REFRESH_RETRY)
        break
      }
    }
    running = false
  }
}
