import { clientEntry, type Handle } from 'remix/component'

import { LIVE_PATHS } from '../../../ui/public/live-path.ts'
import { watchLive } from '../../../ui/public/watch-live.ts'

/** Loads the dashboard's figures again whenever an order is created or changed. Shows nothing. */
export const LiveUpdates = clientEntry(import.meta.url, function LiveUpdates(handle: Handle) {
  handle.queueTask(() => {
    watchLive(LIVE_PATHS.dashboard, handle.signal, async () => {
      await handle.frames.top.reload()
    })
  })

  return () => null
})
