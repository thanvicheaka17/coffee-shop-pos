import {
  detectMultipleImportMapSupport,
  importModule,
  preloadShim,
} from 'remix/multiple-import-maps-polyfill'
import { run } from 'remix/component'

import type { Currency } from '../../api/types.ts'
import { priceProblem, toKhr } from '../../ui/public/price.ts'
import { parseMoney } from '../../ui/public/money.ts'
import { toSku } from '../../ui/public/sku.ts'
import { keepFullScreen } from './full-screen.ts'

const app = run({
  async loadModule(moduleUrl, exportName) {
    let mod = await importModule(moduleUrl)
    let Component = mod[exportName]
    if (typeof Component !== 'function') {
      throw new Error(`Unknown component: ${moduleUrl}#${exportName}`)
    }
    return Component
  },
  async processClientEntryPreloads(preloads) {
    if (await detectMultipleImportMapSupport()) return preloads

    preloadShim(preloads)
    return []
  },
})

if (import.meta.hot) {
  import.meta.hot.on('server:update', async () => {
    try {
      await app.ready()
      await app.frames.top.reload()
    } catch (error) {
      console.error('Error reloading top frame on server update', error)
    }
  })
}

// Tells the server the user's time zone. Times it already rendered in another one are loaded again.
let timeZone = `tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`
let hasTimeZone = () => document.cookie.split('; ').includes(timeZone)
if (!hasTimeZone()) {
  document.cookie = `${timeZone}; path=/; max-age=31536000; samesite=lax`
  if (hasTimeZone() && document.querySelector('time')) location.reload()
}

// A refresh shows a list from its first page again, with the default number of rows and the same
// filters. Only the browser knows that it was a refresh: saving something and coming back to the
// list leaves it as it was.
function firstPageHref(): string | undefined {
  let firstPage = document.querySelector<HTMLAnchorElement>(
    'nav[aria-label="Pages"] a[aria-label="Page 1"]',
  )
  let rows = document.querySelector<HTMLSelectElement>('nav[aria-label="Pages"] select[name=show]')
  if (!firstPage || !rows || (firstPage.ariaCurrent && rows.selectedIndex <= 0)) return
  let url = new URL(firstPage.href)
  url.searchParams.set('show', rows.options[0].value)
  return url.href
}
let [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
if (visit?.type === 'reload') {
  let href = firstPageHref()
  if (href) location.replace(href)
}

// This stops double submits. Forms load a new page, except in full screen: see full-screen.ts.
document.addEventListener('submit', (event) => {
  let form = event.target
  if (!(form instanceof HTMLFormElement) || event.defaultPrevented) return
  // A download leaves the page as it is, so its form must work again.
  if ('download' in form.dataset) return form.closest('dialog')?.close()
  if (form.dataset.submitting) return event.preventDefault()
  form.dataset.submitting = 'true'
  form.setAttribute('aria-busy', 'true')
  if (event.submitter) event.submitter.style.opacity = '0.5'
})

// The back button can restore a page exactly as it was left: allow its forms again.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) unlockForms()
})
function unlockForms() {
  for (let form of document.querySelectorAll<HTMLFormElement>('form[data-submitting]')) {
    delete form.dataset.submitting
    form.removeAttribute('aria-busy')
    for (let button of form.querySelectorAll('button')) button.style.opacity = ''
  }
}

function openDialog(dialog: Element | null) {
  if (!(dialog instanceof HTMLDialogElement) || dialog.open) return
  dialog.showModal()
  // Start in the form, at the first problem if there is one, and not on the close button.
  let field = dialog.querySelector<HTMLElement>('[aria-invalid]') ?? dialog.querySelector('.input')
  if (field instanceof HTMLElement) field.focus()
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  if (event.target.closest('[data-print]')) window.print()
  let opener = event.target.closest<HTMLElement>('[data-dialog]')
  if (opener) openDialog(document.getElementById(opener.dataset.dialog!))
  if (event.target.closest('[data-close]')) event.target.closest('dialog')?.close()
})

// A click outside a dialog closes it. Selecting text and letting go outside does not.
let pressedOutside = false
document.addEventListener('pointerdown', (event) => {
  pressedOutside = isOutside(event)
})
document.addEventListener('click', (event) => {
  if (pressedOutside && isOutside(event)) (event.target as HTMLDialogElement).close()
})

function isOutside(event: MouseEvent): boolean {
  if (!(event.target instanceof HTMLDialogElement)) return false
  let { left, right, top, bottom } = event.target.getBoundingClientRect()
  let { clientX: x, clientY: y } = event
  return x < left || x > right || y < top || y > bottom
}

// A cancelled form starts fresh the next time. Close events do not bubble, hence the capture.
document.addEventListener(
  'close',
  (event) => {
    if (!(event.target instanceof HTMLDialogElement) || !event.target.id) return
    // Opened again right away, to show why saving failed.
    if (event.target.open) return
    event.target.querySelector('form')?.reset()
  },
  true,
)

// The SKU follows the name while it is typed, until someone writes their own.
let suggested = new WeakMap<HTMLInputElement, string>()
document.addEventListener('input', (event) => {
  let name = event.target
  if (!(name instanceof HTMLInputElement) || name.name !== 'name') return
  let sku = name.form?.elements.namedItem('sku')
  if (!(sku instanceof HTMLInputElement)) return
  if (sku.value && ![suggested.get(sku), toSku(name.defaultValue)].includes(sku.value)) return
  sku.value = toSku(name.value)
  suggested.set(sku, sku.value)
})

// A KHR price follows the USD price in the same way, at the rate of the settings.
document.addEventListener('input', (event) => {
  let usd = event.target
  if (!(usd instanceof HTMLInputElement) || !usd.form) return
  let khr = usd.form.querySelector<HTMLInputElement>(`[data-khr-from="${usd.name}"]`)
  if (!khr) return
  let rate = Number(khr.dataset.khrRate)
  let isSame = (text = '') => parseMoney(text) === parseMoney(khr.value)
  if (khr.value && !isSame(suggested.get(khr)) && !isSame(toKhr(usd.defaultValue, rate))) return
  khr.value = toKhr(usd.value, rate)
  suggested.set(khr, khr.value)
  checkPrice(khr, false)
})

// Prices are checked when leaving the field and when saving. A shown problem goes away while typing.
function checkPrice(target: EventTarget | null, show: boolean) {
  if (!(target instanceof HTMLInputElement) || !target.dataset.price) return
  let problem = priceProblem(target.value, target.dataset.price as Currency, target.required) ?? ''
  target.setCustomValidity(problem)
  if (show || !problem) showPriceProblem(target, problem)
}
function showPriceProblem(input: HTMLInputElement, problem: string) {
  if (problem) input.setAttribute('aria-invalid', 'true')
  else input.removeAttribute('aria-invalid')
  let text = document.getElementById(`${input.id}-error`)
  if (text) text.textContent = problem
}
document.addEventListener('input', (event) => {
  checkPrice(event.target, event.target instanceof Element && event.target.ariaInvalid === 'true')
})
document.addEventListener('change', (event) => checkPrice(event.target, true))
document.addEventListener(
  'invalid',
  (event) => {
    let input = event.target
    if (!(input instanceof HTMLInputElement) || !input.dataset.price) return
    // Our own text below the field replaces the browser's bubble, which would also set the focus.
    event.preventDefault()
    checkPrice(input, true)
    if (input.form?.querySelector('input:invalid, select:invalid') === input) {
      input.focus()
      // Not behind the buttons at the bottom of a pop-up.
      input.scrollIntoView({ block: 'center' })
    }
  },
  true,
)
document.addEventListener('reset', (event) => {
  if (!(event.target instanceof HTMLFormElement)) return
  for (let input of event.target.querySelectorAll<HTMLInputElement>('[data-price]')) {
    input.setCustomValidity('')
    showPriceProblem(input, '')
  }
})

// A photo dropped next to its box must not replace the page.
for (let type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, (event) => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
  })
}

// The groups of choices in the role form: a count, and a button for all of them.
function updateChoices(group: Element, chooseAll = false) {
  let boxes = [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
  if (chooseAll) {
    let checked = boxes.some((box) => !box.checked)
    for (let box of boxes) box.checked = checked
  }
  let count = boxes.filter((box) => box.checked).length
  group.querySelector('[data-choices-count]')!.textContent = String(count)
  group.querySelector('[data-choose-all]')!.textContent =
    count === boxes.length ? 'Clear all' : 'Select all'
}
// A choice that applies at once, such as the number of rows in a list.
document.addEventListener('change', (event) => {
  let input = event.target
  if (input instanceof HTMLSelectElement && 'autoSubmit' in input.dataset) input.form?.requestSubmit()
})

document.addEventListener('change', (event) => {
  let group = event.target instanceof Element && event.target.closest('[data-choices]')
  if (group) updateChoices(group)
})
document.addEventListener('click', (event) => {
  let button = event.target instanceof Element && event.target.closest('[data-choose-all]')
  if (button) updateChoices(button.closest('[data-choices]')!, true)
})
function updateAllChoices() {
  for (let group of document.querySelectorAll('[data-choices]')) updateChoices(group)
}
// Browsers can restore ticks after a refresh.
window.addEventListener('pageshow', updateAllChoices)

// A failed save comes back with its dialog open.
let openFailedForm = () => openDialog(document.querySelector('dialog[data-open]'))
openFailedForm()

keepFullScreen({
  onPage() {
    updateAllChoices()
    openFailedForm()
  },
  onFailure: unlockForms,
  refreshHref: firstPageHref,
})
