// Browsers end full screen whenever a new document loads. Links here normally load one, so while the
// app is in full screen they only replace the content of the page instead.

const KEY = 'full-screen'
let leaving = false
let printing = false

function isWanted(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

function remember(wanted: boolean) {
  try {
    if (wanted) sessionStorage.setItem(KEY, '1')
    else sessionStorage.removeItem(KEY)
  } catch {
    // Blocked storage: after a form is saved, full screen has to be turned on again by hand.
  }
}

/** `onPage` runs after a link replaced the page, for what normally happens when one loads. */
export function keepFullScreen(onPage: () => void) {
  window.addEventListener('beforeunload', () => {
    leaving = true
    // A download also starts like this, but the page stays.
    setTimeout(() => (leaving = false), 3000)
  })
  window.addEventListener('pageshow', () => (leaving = false))
  window.addEventListener('beforeprint', () => (printing = true))
  // The browser may end full screen a moment after its print window.
  window.addEventListener('afterprint', () => setTimeout(() => (printing = false), 500))
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) remember(true)
    else if (!leaving && !printing) remember(false)
  })

  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return
      // The button always counts, whatever else is going on.
      if (event.target.closest('[data-full-screen]')) return remember(!document.fullscreenElement)
      if (!isWanted()) return
      // Saving a form and printing can still end it. Only a tap may start it again: the next one.
      if (!document.fullscreenElement && !event.target.closest('[type=submit]')) {
        document.documentElement.requestFullscreen().catch(() => {})
      }
      let link = event.target.closest('a[data-rmx-document]')
      if (!link) return
      link.removeAttribute('data-rmx-document')
      setTimeout(() => link.setAttribute('data-rmx-document', ''))
    },
    true,
  )

  window.addEventListener('rmx:navigation', (event) => {
    event.finished.then(
      (signal) => {
        if (signal.aborted) return
        // The menu and pop-ups can be the same elements as on the page before.
        for (let menu of document.querySelectorAll<HTMLElement>('[popover]:popover-open')) {
          menu.hidePopover()
        }
        for (let dialog of document.querySelectorAll('dialog')) dialog.close()
        // So can the fields: show what this page says, not what was typed before.
        for (let form of document.querySelectorAll('form')) form.reset()
        onPage()
      },
      () => {},
    )
  })
}
