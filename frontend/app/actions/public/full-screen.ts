// Browsers end full screen whenever a new document loads. Links, forms and a refresh normally load
// one, so while the app is in full screen they only replace the content of the page instead.

import { navigate } from 'remix/component'

const KEY = 'full-screen'
let leaving = false
let printing = false
/** Where a refresh goes when this page is the answer to a form, whose address may have no page. */
let formPage: string | undefined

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
    // Blocked storage: after a page load, full screen has to be turned on again by hand.
  }
}

/** Makes Remix handle the link or form that is being used, instead of the browser. */
function keepDocument(element: Element) {
  if (!element.hasAttribute('data-rmx-document')) return
  element.removeAttribute('data-rmx-document')
  let restore = () => element.setAttribute('data-rmx-document', '')
  // A form is only sent a moment after its submit event.
  if (element instanceof HTMLFormElement) setTimeout(restore, 1000)
  else setTimeout(restore)
}

/** Says at the button that saving failed. What was typed is still there. */
function showSaveProblem(button: HTMLElement | undefined) {
  if (!(button instanceof HTMLButtonElement) || !button.isConnected) return
  button.setCustomValidity('This could not be confirmed. Check the connection and try again.')
  button.reportValidity()
  // With a problem set, the form could not be sent again.
  button.addEventListener('click', () => button.setCustomValidity(''), { capture: true, once: true })
}

interface PageHooks {
  /** Runs after the content was replaced, for what normally happens when a page loads. */
  onPage(): void
  /** Runs when a form could not be sent. */
  onFailure(): void
  /** The address that a refresh of this page opens, when it is another one. */
  refreshHref(): string | undefined
}

export function keepFullScreen({ onPage, onFailure, refreshHref }: PageHooks) {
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
      // Printing and a refresh with the browser's own button still end it. Only a tap may start it
      // again: the next one.
      if (!document.fullscreenElement && !event.target.closest('[type=submit]')) {
        document.documentElement.requestFullscreen().catch(() => {})
      }
      let link = event.target.closest('a[data-rmx-document]')
      if (link) keepDocument(link)
    },
    true,
  )

  document.addEventListener(
    'submit',
    (event) => {
      let form = event.target
      if (!(form instanceof HTMLFormElement) || !document.fullscreenElement) return
      // A download does not replace the page.
      if (!('download' in form.dataset)) keepDocument(form)
    },
    true,
  )

  window.addEventListener('keydown', (event) => {
    let isRefresh =
      event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')
    // With Shift, the browser also loads the scripts and styles again. That needs a new document.
    if (!isRefresh || event.shiftKey || event.altKey || !document.fullscreenElement) return
    event.preventDefault()
    if (event.repeat) return
    // Without the hash: going to one on the same page loads nothing.
    let href = formPage ?? refreshHref() ?? location.pathname + location.search
    navigate(href, { history: 'replace' }).then(
      // Components that stay on the page can load their own data again.
      () => window.dispatchEvent(new Event('app:refresh')),
      () => {},
    )
  })

  window.addEventListener('rmx:navigation', (event) => {
    let isPost = event.method === 'post'
    let before = formPage ?? event.from.url ?? undefined
    // Remix would reuse the forms of this page, and keep what was typed in them over what the next
    // page says. A key that the next page does not have makes it build them again.
    let forms = [...document.querySelectorAll('form')]
    for (let form of forms) form.setAttribute('data-rmx-key', 'previous-page')
    let keepForms = () => {
      for (let form of forms) form.removeAttribute('data-rmx-key')
    }
    event.finished.then(
      (signal) => {
        if (signal.aborted) return keepForms()
        formPage = isPost && location.href === event.to ? before : undefined
        // The menu and pop-ups can be the same elements as on the page before.
        for (let menu of document.querySelectorAll<HTMLElement>('[popover]:popover-open')) {
          menu.hidePopover()
        }
        for (let dialog of document.querySelectorAll('dialog')) dialog.close()
        onPage()
      },
      () => {
        // The server failed or cannot be reached. Loading the page again shows that.
        if (!isPost) return location.reload()
        keepForms()
        // A form must not be sent twice without asking, so the page stays as it was.
        if (before) history.replaceState(null, '', before)
        onFailure()
        showSaveProblem(event.submitter)
      },
    )
  })
}
