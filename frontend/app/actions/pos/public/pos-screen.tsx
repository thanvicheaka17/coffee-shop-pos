import { clientEntry, on, type Handle } from 'remix/component'

import type { Currency, OrderType, Product, ShopSettings } from '../../../api/types.ts'
import { routes } from '../../../routes.ts'
import { Icon } from '../../../ui/public/icon.tsx'
import { initials } from '../../../ui/public/initials.ts'
import { LIVE_PATHS } from '../../../ui/public/live-path.ts'
import { formatMoney, parseMoney, priceIn, roundTotal, toKhr } from '../../../ui/public/money.ts'
import { watchLive, type LiveChange } from '../../../ui/public/watch-live.ts'
import {
  addLine,
  buildOrder,
  defaultLine,
  MAX_QUANTITY,
  refreshLine,
  setQuantity,
  summarize,
  unitPrice,
  type CartLine,
  type Customer,
  type ProductOptions,
} from './cart.ts'
import { OptionsDialog } from './options-dialog.tsx'

interface CreatedOrder {
  id: string
  order_number: string
  total_amount: string
  currency: Currency
}

/**
 * What a page refresh must not lose. The server keeps it for the user. This browser tab has a copy,
 * for changes that could not be sent yet.
 */
interface SavedCart {
  lines: CartLine[]
  /** The one amounts are shown in. */
  currency: Currency
  orderType: OrderType
  customer: Customer
  discount: string
  notes: string
  attempt: { body: string; key: string } | null
}

class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(href: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(href, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
    })
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new RequestError(0, 'No connection. Please try again.')
  }
  let body = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) {
    throw new RequestError(response.status, body.error ?? 'Something went wrong. Try again.')
  }
  return body as T
}

const messageOf = (error: unknown) =>
  error instanceof RequestError ? error.message : 'Something went wrong. Try again.'

// Each category keeps one tint, so a product is found by colour before its name is read.
const TINTS = [
  'bg-brand-100 text-brand-800',
  'bg-amber-100 text-amber-800',
  'bg-sky-100 text-sky-800',
  'bg-rose-100 text-rose-800',
  'bg-violet-100 text-violet-800',
  'bg-lime-100 text-lime-800',
]

/** How long a tap may use a product's options without asking the server again. */
const OPTIONS_MAX_AGE = 5 * 60_000

/** A tapped product whose options are still loading. It becomes the cart line with the same key. */
interface PendingItem {
  key: string
  product: Product
  quantity: number
}

export const PosScreen = clientEntry(
  import.meta.url,
  function PosScreen(
    handle: Handle<{
      csrf: string
      /** Different for every user, so the next one to sign in does not get this cart. */
      storageKey: string
      settings: Pick<
        ShopSettings,
        | 'default_currency'
        | 'supported_currencies'
        | 'currency_display'
        | 'khr_rate'
        | 'khr_rounding_rule'
      >
      categories: { id: string; name: string }[]
      canFindCustomers: boolean
      canViewOrders: boolean
      canViewReceipts: boolean
    }>,
  ) {
    // Orders are priced and saved in USD. Choosing KHR only changes how amounts are shown.
    // A shop that turned USD off sells in KHR.
    let orderCurrency = (): Currency =>
      handle.props.settings.supported_currencies.includes('USD') ? 'USD' : 'KHR'
    let currency = orderCurrency()
    let shown: Currency = handle.props.settings.default_currency
    let orderType: OrderType = 'takeaway'
    let customer: Customer = { type: 'walk_in' }
    let customerRequest: AbortController | undefined
    let customerQuery = ''
    let customerResults: { id: string; name: string; phone: string | null }[] | null = null
    let lines: CartLine[] = []
    let discount = ''
    let notes = ''

    let query = ''
    let categoryId = ''
    let products: Product[] = []
    let page = 0
    let loadingPage = 1
    /** The menu changed after the products in the list were loaded. */
    let outdated = false
    let hasMore = false
    let loading = true
    let listError: string | null = null
    let listRequest: AbortController | undefined

    let dialog: { line: CartLine; options: ProductOptions } | null = null
    let pending: PendingItem[] = []
    let cleared: { lines: CartLine[]; pending: PendingItem[]; customer: Customer } | null = null
    let clearedTimer: ReturnType<typeof setTimeout> | undefined
    let checkoutAfterAdding = false
    let notice: string | null = null
    let refreshing = false
    let submitting = false
    let created: CreatedOrder | null = null
    // The same order keeps its key, so a retry after a lost response cannot create a second one.
    let attempt: { body: string; key: string } | null = null

    // What the server has: the cart as JSON, '' for none, or null when that is not known.
    let synced: string | null = null
    let waiting: string | null = null
    let syncTimer: ReturnType<typeof setTimeout> | undefined
    let syncing: Promise<void> = Promise.resolve()

    let restored = false
    handle.queueTask(async () => {
      void loadProducts(1)
      await restore()
      if (handle.signal.aborted) return
      restored = true
      handle.update()
      // Prices may have changed since the cart was saved.
      if (lines.length > 0) void refreshPrices(handle.signal)
    })
    handle.queueTask(() => watchLive(LIVE_PATHS.pos, handle.signal, refreshLive))
    handle.signal.addEventListener('abort', () => {
      listRequest?.abort()
      customerRequest?.abort()
      clearTimeout(clearedTimer)
      clearTimeout(syncTimer)
      sendUnsaved()
    })

    handle.queueTask(() => {
      window.addEventListener('pagehide', sendUnsaved, { signal: handle.signal })
      // A refresh in full screen keeps this component: see actions/public/full-screen.ts.
      window.addEventListener(
        'app:refresh',
        () => {
          optionsCache.clear()
          void loadProducts(1)
          if (restored && !submitting && !refreshing && lines.length > 0) {
            void refreshPrices(handle.signal)
          }
        },
        { signal: handle.signal },
      )
    })

    /** For leaving the POS: there is no time to wait for the next save. */
    function sendUnsaved() {
      let current = snapshot()
      if (restored && !submitting && current !== synced) void sendCart(current).catch(() => {})
    }

    // Some browsers, such as Safari on iPhone, cannot show a page in full screen.
    let canFullScreen = false
    let isFullScreen = false
    handle.queueTask(() => {
      canFullScreen = document.fullscreenEnabled
      isFullScreen = document.fullscreenElement !== null
      // Esc also leaves full screen, so the button follows the browser.
      document.addEventListener(
        'fullscreenchange',
        () => {
          isFullScreen = document.fullscreenElement !== null
          handle.update()
        },
        { signal: handle.signal },
      )
      handle.update()
    })

    async function toggleFullScreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else if (matchMedia('(display-mode: fullscreen)').matches) {
          // Started with the F11 key, which a page cannot undo.
          notice = 'Press F11 to leave full screen.'
          handle.update()
        } else await document.documentElement.requestFullscreen()
      } catch {
        notice = 'Full screen could not be changed. Press F11 instead.'
        handle.update()
      }
    }

    async function restore() {
      let local: (SavedCart & { unsaved?: boolean }) | null = null
      try {
        local = JSON.parse(sessionStorage.getItem(handle.props.storageKey) ?? 'null')
      } catch {
        // Unreadable or blocked storage: only the server's cart is left.
      }
      apply(local)
      // Changes of this tab that never reached the server are newer than what it has.
      if (local && local.unsaved !== false) return
      try {
        let { cart } = await request<{ cart: SavedCart | null }>(routes.pos.cart.href(), {
          signal: handle.signal,
        })
        if (cart) apply(cart)
        else {
          // Checked out or cleared somewhere else.
          lines = []
          customer = { type: 'walk_in' }
          attempt = null
        }
        synced = snapshot()
      } catch (error) {
        if (!handle.signal.aborted) notice = `The saved cart could not be loaded. ${messageOf(error)}`
      }
    }

    function apply(saved: SavedCart | null) {
      if (!Array.isArray(saved?.lines)) return
      if (!handle.props.settings.supported_currencies.includes(saved.currency)) return
      ;({ lines, currency: shown, orderType, customer, discount, notes, attempt } = saved)
    }

    let cart = (): SavedCart => ({
      lines,
      currency: shown,
      orderType,
      customer,
      discount,
      notes,
      attempt,
    })
    let snapshot = () => (lines.length > 0 ? JSON.stringify(cart()) : '')

    /** Runs after every render. Sends the cart to the server a moment after its last change. */
    function save() {
      if (!restored) return
      let current = snapshot()
      saveInTab(current !== synced)
      // The order being sent decides what happens to the cart.
      if (submitting || current === waiting) return
      clearTimeout(syncTimer)
      waiting = current
      if (current !== synced) syncTimer = setTimeout(() => void sync(), 400)
    }

    function saveInTab(unsaved: boolean) {
      try {
        sessionStorage.setItem(handle.props.storageKey, JSON.stringify({ ...cart(), unsaved }))
      } catch {
        // Full or blocked storage: the server still has the cart.
      }
    }

    /** One at a time, so that an older cart can never replace a newer one. Never fails. */
    function sync(): Promise<void> {
      clearTimeout(syncTimer)
      return (syncing = syncing.then(async () => {
        let current = snapshot()
        if (current === synced) return
        try {
          await sendCart(current)
          synced = current
          saveInTab(snapshot() !== synced)
        } catch (error) {
          // Without a connection it is tried again. The copy in this tab is kept until then.
          let retry = error instanceof RequestError && (error.status === 0 || error.status >= 500)
          if (!retry || handle.signal.aborted) return
          clearTimeout(syncTimer)
          syncTimer = setTimeout(() => {
            if (!submitting) void sync()
          }, 5000)
        }
      }))
    }

    let sendCart = (body: string) =>
      request(routes.pos.saveCart.href(), {
        method: 'POST',
        body: body || 'null',
        headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': handle.props.csrf },
        // Still arrives when the page is closed right away. Browsers only allow this up to 64 KB.
        keepalive: new Blob([body]).size < 60_000,
      })

    async function loadProducts(target: number) {
      listRequest?.abort()
      let { signal } = (listRequest = new AbortController())
      loading = true
      loadingPage = target
      listError = null
      if (target === 1) {
        products = []
        outdated = false
      }
      handle.update()
      try {
        let result = await fetchProducts(target, signal)
        if (signal.aborted) return
        let known = new Set(products.map((product) => product.id))
        products = [...products, ...result.items.filter((product) => !known.has(product.id))]
        page = target
        hasMore = result.hasMore
      } catch (error) {
        if (signal.aborted) return
        listError = messageOf(error)
      }
      loading = false
      handle.update()
      // "Show more" was tapped while the pages before it were being loaded again.
      if (outdated) void reloadProducts().catch(() => {})
    }

    function fetchProducts(target: number, signal: AbortSignal) {
      let search = new URLSearchParams({ page: String(target), query, category_id: categoryId })
      return request<{ items: Product[]; hasMore: boolean }>(
        `${routes.pos.products.href()}?${search}`,
        { signal },
      )
    }

    /** Loads every page in the list again. The products stay on screen meanwhile. */
    async function reloadProducts() {
      outdated = true
      listRequest?.abort()
      let { signal } = (listRequest = new AbortController())
      // A page that was still loading comes along.
      let last = Math.max(1, loading ? loadingPage : page)
      try {
        let results = await Promise.all(
          Array.from({ length: last }, (_, index) => fetchProducts(index + 1, signal)),
        )
        if (signal.aborted) return
        let found = results.flatMap((result) => result.items)
        products = [...new Map(found.map((product) => [product.id, product])).values()]
        page = last
        hasMore = results[last - 1].hasMore
        listError = null
        outdated = false
      } catch (error) {
        if (signal.aborted) return
        if (loading) listError = messageOf(error)
        throw error
      } finally {
        if (!signal.aborted) {
          loading = false
          handle.update()
        }
      }
    }

    /** Shows what was changed elsewhere, without getting in the way of the order. */
    async function refreshLive(changes: ReadonlySet<LiveChange>) {
      let missed = changes.has('missed')
      let searching = customer.type === 'existing' && customerResults !== null
      await Promise.all([
        (missed || changes.has('customers_changed')) && searching && findCustomers(customerQuery),
        (missed || changes.has('menu_changed')) && refreshMenu(),
      ])
    }

    async function refreshMenu() {
      optionsCache.clear()
      // Brings the categories and the settings, such as the exchange rate.
      await handle.frames.top.reload()
      if (handle.signal.aborted) return
      let { settings, categories } = handle.props
      currency = orderCurrency()
      if (!settings.supported_currencies.includes(shown)) shown = settings.default_currency
      if (categoryId && !categories.some(({ id }) => id === categoryId)) categoryId = ''
      await Promise.all([reloadProducts(), updateLines()])
    }

    let optionsCache = new Map<
      string,
      { loadedAt: number; value?: ProductOptions; promise: Promise<ProductOptions> }
    >()

    /** Always asks the server. What it answers is kept for the next taps. */
    function loadOptions(productId: string) {
      let promise = request<ProductOptions>(routes.pos.options.href({ productId }), {
        signal: handle.signal,
      })
      let entry: NonNullable<ReturnType<typeof optionsCache.get>> = { loadedAt: Date.now(), promise }
      optionsCache.set(productId, entry)
      promise.then(
        (value) => {
          entry.value = value
        },
        () => {
          // A failure is not kept, so the next tap tries again.
          if (optionsCache.get(productId) === entry) optionsCache.delete(productId)
        },
      )
      return entry
    }

    /** The kept options, or the request for them that is already on its way. */
    function recentOptions(productId: string) {
      let entry = optionsCache.get(productId)
      if (entry && Date.now() - entry.loadedAt < OPTIONS_MAX_AGE) return entry
      return loadOptions(productId)
    }

    /** Shows the product in the cart right away, also while its options are still loading. */
    async function add(product: Product, quantity = 1) {
      notice = null
      created = null
      cleared = null
      let waitingItem = pending.find((item) => item.product.id === product.id)
      if (waitingItem) {
        waitingItem.quantity += quantity
        handle.update()
        return
      }
      let item: PendingItem = { key: crypto.randomUUID(), product, quantity }
      let options = recentOptions(product.id)
      if (options.value) {
        addToCart(item, options.value)
        handle.update()
        return
      }
      pending = [...pending, item]
      handle.queueTask(() => showAdded(item.key, true))
      handle.update()
      try {
        let loaded = await options.promise
        // When the cart was cleared meanwhile, this item went with it.
        if (!pending.includes(item)) return
        addToCart(item, loaded)
      } catch (error) {
        if (handle.signal.aborted || !pending.includes(item)) return
        notice = messageOf(error)
      }
      pending = pending.filter((other) => other !== item)
      handle.update()
      if (notice) checkoutAfterAdding = false
      if (pending.length === 0 && checkoutAfterAdding) {
        checkoutAfterAdding = false
        void submit()
      }
    }

    function addToCart(item: PendingItem, options: ProductOptions) {
      let line = { ...defaultLine(options, currency), key: item.key, quantity: item.quantity }
      if (unitPrice(line, currency) === null) {
        notice = `${item.product.name} has no ${currency} price.`
        return
      }
      let before = lines
      lines = addLine(lines, line)
      let changed = lines.find((other) => !before.includes(other))
      if (!changed) return
      let { key } = changed
      // A line that was already on screen as pending only gets its details, without a second slide.
      if (key === item.key && pending.includes(item)) return
      handle.queueTask(() => showAdded(key, key === item.key))
    }

    /** Brings an added item into view: a new one slides in, one already in the cart flashes. */
    function showAdded(key: string, isNew: boolean) {
      let item = document.getElementById(`line-${key}`)
      let list = item?.closest('[data-cart-items]')
      if (!item || !list) return
      let calm = matchMedia('(prefers-reduced-motion: reduce)').matches
      let itemBox = item.getBoundingClientRect()
      let listBox = list.getBoundingClientRect()
      // Only the cart's own list scrolls. On a phone the page stays at the products.
      let hidden =
        itemBox.bottom > listBox.bottom
          ? itemBox.bottom - listBox.bottom + 12
          : Math.min(0, itemBox.top - listBox.top - 12)
      if (hidden !== 0) list.scrollBy({ top: hidden, behavior: calm ? 'auto' : 'smooth' })
      if (calm) return
      item.animate(
        isNew
          ? [{ opacity: 0, transform: 'translateY(0.75rem) scale(0.97)' }, {}]
          : [{ backgroundColor: 'var(--color-brand-100)' }, {}],
        { duration: isNew ? 220 : 450, easing: 'ease-out' },
      )
    }

    /** Lists the customers that match. Without a search, the first ones. */
    async function findCustomers(query: string) {
      customerQuery = query
      customerRequest?.abort()
      let { signal } = (customerRequest = new AbortController())
      try {
        let search = new URLSearchParams({ query: query.trim() })
        let results = await request<NonNullable<typeof customerResults>>(
          `${routes.pos.customers.href()}?${search}`,
          { signal },
        )
        if (signal.aborted || customer.type !== 'existing') return
        customerResults = results
      } catch (error) {
        if (signal.aborted) return
        notice = messageOf(error)
      }
      handle.update()
    }

    /** Starts the order again. For a moment it can be undone, so there is no question first. */
    function clearCart() {
      clearTimeout(clearedTimer)
      cleared = { lines, pending, customer }
      pending = []
      checkoutAfterAdding = false
      lines = []
      customer = { type: 'walk_in' }
      customerResults = null
      notice = null
      clearedTimer = setTimeout(() => {
        cleared = null
        handle.update()
      }, 6000)
      handle.update()
    }

    function undoClear() {
      if (!cleared) return
      let { pending: unfinished } = cleared
      ;({ lines, customer } = cleared)
      cleared = null
      for (let { product, quantity } of unfinished) void add(product, quantity)
      handle.update()
    }

    async function changeOptions(line: CartLine, signal: AbortSignal) {
      notice = null
      try {
        let options = await recentOptions(line.product.id).promise
        if (signal.aborted) return
        dialog = { line, options }
      } catch (error) {
        if (signal.aborted) return
        notice = messageOf(error)
      }
      handle.update()
    }

    /** Puts the current names and prices into the cart. */
    async function updateLines() {
      let ids = [...new Set(lines.map((line) => line.product.id))]
      let fresh = new Map(
        await Promise.all(
          ids.map(async (id): Promise<[string, ProductOptions | null]> => {
            try {
              return [id, await loadOptions(id).promise]
            } catch (error) {
              if (error instanceof RequestError && error.status === 404) return [id, null]
              throw error
            }
          }),
        ),
      )
      if (handle.signal.aborted) return
      lines = lines.map((line) =>
        fresh.has(line.product.id) ? refreshLine(line, fresh.get(line.product.id) ?? null) : line,
      )
      handle.update()
    }

    /** Gets the current prices of everything in the cart. False when it was cancelled or failed. */
    async function refreshPrices(signal: AbortSignal): Promise<boolean> {
      let done = false
      notice = null
      refreshing = true
      handle.update()
      try {
        await updateLines()
        if (signal.aborted) return false
        done = true
      } catch (error) {
        if (signal.aborted) return false
        notice = `The prices could not be refreshed. ${messageOf(error)}`
      }
      refreshing = false
      handle.update()
      return done
    }

    async function submit() {
      if (submitting || refreshing || !restored) return
      // An item that was just tapped belongs to this order, so wait for it.
      if (pending.length > 0) {
        checkoutAfterAdding = true
        return
      }
      let summary = summarize(lines, currency, discount, handle.props.settings.khr_rounding_rule)
      notice = summary.error
      if (customer.type === 'named' && !customer.name.trim()) notice ??= 'Enter the customer name.'
      if (customer.type === 'existing' && !customer.id) notice ??= 'Choose a customer.'
      if (notice) return void handle.update()

      let body = JSON.stringify(
        buildOrder({ lines, customer, orderType, currency, discount: summary.discount, notes }),
      )
      if (attempt?.body !== body) attempt = { body, key: crypto.randomUUID() }
      submitting = true
      handle.update()
      // A save that is still on its way must not arrive after the order and bring the cart back.
      clearTimeout(syncTimer)
      waiting = null
      await Promise.race([syncing, new Promise((resolve) => setTimeout(resolve, 3000))])
      try {
        created = await request<CreatedOrder>(routes.pos.createOrder.href(), {
          method: 'POST',
          body,
          headers: {
            'Content-Type': 'application/json',
            'X-Csrf-Token': handle.props.csrf,
            'Idempotency-Key': attempt.key,
          },
        })
        attempt = null
        synced = null
        lines = []
        discount = ''
        notes = ''
        customer = { type: 'walk_in' }
        customerResults = null
      } catch (error) {
        notice = messageOf(error)
        if (error instanceof RequestError && (error.status === 0 || error.status >= 500)) {
          notice += ' The cart is kept, and trying again will not create the order twice.'
        }
      }
      submitting = false
      handle.update()
    }

    return () => {
      handle.queueTask(save)
      let { settings, categories, canFindCustomers, canViewOrders, canViewReceipts } = handle.props
      let money = (amount: bigint, isTotal = false, target = shown) => {
        if (target !== currency) {
          amount = toKhr(amount, settings.khr_rate)
          if (isTotal) amount = roundTotal(amount, target, settings.khr_rounding_rule)
        }
        return formatMoney(amount, target, settings.currency_display)
      }
      // The total is given in both currencies, so customers can pay in either.
      let other =
        currency === 'USD' ? settings.supported_currencies.find((item) => item !== shown) : undefined
      let summary = summarize(lines, currency, discount, settings.khr_rounding_rule)
      let locked = submitting || refreshing || !restored
      let count = [...lines, ...pending].reduce((sum, item) => sum + item.quantity, 0)
      let tint = (categoryId: string) =>
        TINTS[
          Math.max(
            0,
            categories.findIndex(({ id }) => id === categoryId),
          ) % TINTS.length
        ]

      return (
        <div class="grid grid-cols-[minmax(0,1fr)] items-start gap-4 max-lg:pb-20 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
          <section aria-label="Products" class="grid grid-cols-[minmax(0,1fr)] gap-4">
            {/* There is no page header here: this bar holds the menu button and stays in view. */}
            <div class="sticky top-0 z-10 -mx-4 -mt-4 -mb-2 grid grid-cols-[minmax(0,1fr)] gap-3 bg-ink-100 px-4 pt-4 pb-2">
              <div class="flex gap-2">
                <button
                  class="grid size-13 shrink-0 place-items-center rounded-xl bg-white ring-1 ring-ink-200 transition-colors hover:ring-ink-500"
                  type="button"
                  popovertarget="menu"
                  aria-label="Menu"
                >
                  <Icon name="menu" class="size-6" />
                </button>
                <div class="relative min-w-0 flex-1">
                  <Icon
                    name="search"
                    class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-500"
                  />
                  <input
                    class="input min-h-13 border-transparent pl-12 text-base ring-1 ring-ink-200"
                    type="search"
                    aria-label="Search products by name or SKU"
                    placeholder="Search by name or SKU"
                    maxLength={255}
                    mix={on('input', async (event, signal) => {
                      query = event.currentTarget.value.trim()
                      await new Promise((resolve) => setTimeout(resolve, 250))
                      if (!signal.aborted) void loadProducts(1)
                    })}
                  />
                </div>
                {canFullScreen && (
                  <button
                    class="grid size-13 shrink-0 place-items-center rounded-xl bg-white ring-1 ring-ink-200 transition-colors hover:ring-ink-500"
                    type="button"
                    data-full-screen
                    aria-label={isFullScreen ? 'Exit full screen' : 'Full screen'}
                    title={isFullScreen ? 'Exit full screen' : 'Full screen'}
                    mix={on('click', () => void toggleFullScreen())}
                  >
                    <Icon name={isFullScreen ? 'shrink' : 'expand'} class="size-6" />
                  </button>
                )}
              </div>
              {categories.length > 0 && (
                <div role="group" aria-label="Category" class="-m-1 flex gap-2 overflow-x-auto p-1">
                  {[{ id: '', name: 'All' }, ...categories].map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      class="chip"
                      aria-pressed={categoryId === category.id}
                      mix={on('click', () => {
                        categoryId = category.id
                        void loadProducts(1)
                      })}
                    >
                      <span
                        aria-hidden="true"
                        class={`grid size-8 place-items-center rounded-lg text-xs font-bold ${category.id ? tint(category.id) : 'bg-ink-100 text-ink-700'}`}
                      >
                        {category.id ? (
                          initials(category.name)
                        ) : (
                          <Icon name="grid" class="size-4" />
                        )}
                      </span>
                      {category.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {listError && (
              <div
                role="alert"
                class="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 py-2 pr-2 pl-4 text-sm font-medium text-red-900"
              >
                {listError}
                <button
                  class="btn"
                  type="button"
                  mix={on('click', () => void loadProducts(page + 1))}
                >
                  Try again
                </button>
              </div>
            )}
            <ul
              class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] 2xl:grid-cols-6"
              aria-busy={loading}
            >
              {products.map((product) => {
                let price = priceIn(product.prices, currency)
                let inCart = [...lines, ...pending]
                  .filter((item) => item.product.id === product.id)
                  .reduce((sum, item) => sum + item.quantity, 0)
                return (
                  <li key={product.id}>
                    <button
                      type="button"
                      class="relative flex h-full w-full touch-manipulation flex-col overflow-hidden rounded-2xl bg-white text-left ring-1 ring-ink-200 transition hover:ring-2 hover:ring-brand-600 active:scale-[0.98]"
                      disabled={locked}
                      mix={[
                        // The press comes a moment before the click, so loading gets a head start.
                        on('pointerdown', () => void recentOptions(product.id)),
                        on('click', () => void add(product)),
                      ]}
                    >
                      {product.image_url ? (
                        <img
                          class="aspect-[5/3] w-full bg-ink-100 object-cover"
                          src={product.image_url}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          class={`grid aspect-[5/3] w-full place-items-center text-4xl font-bold ${tint(product.category.id)}`}
                        >
                          {initials(product.name)}
                        </span>
                      )}
                      {inCart > 0 && (
                        <span class="absolute top-2 right-2 grid h-7 min-w-7 place-items-center rounded-full bg-brand-950 px-2 text-sm font-bold text-white">
                          {inCart}
                        </span>
                      )}
                      <span class="flex flex-1 flex-col gap-1 p-3">
                        <span class="line-clamp-2 leading-snug font-semibold">{product.name}</span>
                        <span
                          class={`mt-auto text-sm tabular-nums ${price === null ? 'text-ink-500' : 'font-bold text-brand-700'}`}
                        >
                          {price === null ? `No base ${currency} price` : money(price)}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
              {loading &&
                products.length === 0 &&
                Array.from({ length: 18 }, (_, index) => (
                  <li
                    key={`loading-${index}`}
                    aria-hidden="true"
                    class={`h-52 animate-pulse rounded-2xl bg-ink-200 motion-reduce:animate-none ${index >= 12 ? 'max-2xl:hidden' : index >= 6 ? 'max-sm:hidden' : ''}`}
                  />
                ))}
            </ul>
            <p role="status" class="text-center text-sm text-ink-600 empty:hidden">
              {loading && <span class="sr-only">Loading products…</span>}
              {!loading && !listError && products.length === 0
                ? 'No products found. Try another name or category.'
                : ''}
            </p>
            {hasMore && !loading && (
              <button
                class="btn"
                type="button"
                mix={on('click', () => void loadProducts(page + 1))}
              >
                Show more
              </button>
            )}
          </section>

          <section
            id="cart"
            aria-label="Cart"
            class="flex scroll-mt-4 flex-col rounded-2xl bg-white ring-1 ring-ink-200 lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)] lg:overflow-y-auto"
          >
            {created && lines.length === 0 ? (
              <div class="grid flex-1 content-center gap-8 p-6">
                <div role="status" class="grid justify-items-center gap-1 text-center">
                  <span class="mb-4 grid size-20 place-items-center rounded-full bg-brand-50 text-brand-700 ring-8 ring-brand-50/60">
                    <Icon name="check" class="size-10" />
                  </span>
                  <p class="text-xl font-bold">Order completed</p>
                  <p class="text-sm text-ink-600">{created.order_number}</p>
                  <p class="mt-4 flex flex-wrap items-baseline justify-center gap-x-2 tabular-nums">
                    <span class="text-4xl font-bold tracking-tight">
                      {money(parseMoney(created.total_amount) ?? 0n, true)}
                    </span>
                    {other && (
                      <span class="text-lg font-semibold text-ink-600">
                        ({money(parseMoney(created.total_amount) ?? 0n, true, other)})
                      </span>
                    )}
                  </p>
                </div>
                <div class="grid gap-2">
                  <button
                    class="btn btn-primary min-h-14 text-base"
                    type="button"
                    mix={on('click', () => {
                      created = null
                      handle.update()
                      // On phones the products are above the cart.
                      scrollTo({ top: 0 })
                    })}
                  >
                    <Icon name="plus" />
                    New order
                  </button>
                  <div class="grid auto-cols-fr grid-flow-col gap-2">
                    {canViewReceipts && (
                      <a class="btn" href={routes.orders.receipt.href({ orderId: created.id })}>
                        <Icon name="print" />
                        Print receipt
                      </a>
                    )}
                    {canViewOrders && (
                      <a class="btn" href={routes.orders.show.href({ orderId: created.id })}>
                        View order
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div class="grid gap-3 p-4">
                  <div class="grid grid-cols-[1.5fr_1fr] gap-3">
                    <div role="radiogroup" aria-label="Order type" class="segment">
                      {(
                        [
                          ['takeaway', 'Takeaway'],
                          ['dine_in', 'Dine-in'],
                        ] as const
                      ).map(([value, label]) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="order-type"
                            value={value}
                            checked={orderType === value}
                            disabled={locked}
                            mix={on('change', () => {
                              orderType = value
                              handle.update()
                            })}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                    <div role="radiogroup" aria-label="Currency" class="segment">
                      {settings.supported_currencies.map((item) => (
                        <label key={item}>
                          <input
                            type="radio"
                            name="currency"
                            value={item}
                            checked={shown === item}
                            disabled={locked}
                            mix={on('change', () => {
                              shown = item
                              handle.update()
                            })}
                          />
                          {item}
                        </label>
                      ))}
                    </div>
                  </div>
                  <select
                    class="input"
                    aria-label="Customer"
                    value={customer.type}
                    disabled={locked}
                    mix={on('change', (event) => {
                      let type = event.currentTarget.value
                      customer =
                        type === 'named'
                          ? { type, name: '' }
                          : type === 'existing'
                            ? { type, id: '', name: '' }
                            : { type: 'walk_in' }
                      customerResults = null
                      handle.update()
                      if (type === 'existing') void findCustomers('')
                    })}
                  >
                    <option value="walk_in">Walk-in customer</option>
                    <option value="named">Customer by name</option>
                    {canFindCustomers && <option value="existing">Registered customer</option>}
                  </select>
                  {customer.type === 'named' && (
                    <input
                      class="input"
                      aria-label="Customer name"
                      placeholder="Customer name"
                      maxLength={150}
                      value={customer.name}
                      disabled={locked}
                      mix={on('input', (event) => {
                        customer = { type: 'named', name: event.currentTarget.value }
                        handle.update()
                      })}
                    />
                  )}
                  {customer.type === 'existing' && customer.id && (
                    <p class="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-900">
                      <Icon name="person" />
                      {customer.name}
                    </p>
                  )}
                  {customer.type === 'existing' && (
                    <input
                      class="input"
                      type="search"
                      aria-label="Search customers by name or phone"
                      placeholder={
                        customer.id ? 'Search for someone else' : 'Search by name or phone'
                      }
                      maxLength={255}
                      disabled={locked}
                      mix={[
                        on('focus', (event) => {
                          if (!customerResults) void findCustomers(event.currentTarget.value)
                        }),
                        on('input', async (event, signal) => {
                          let query = event.currentTarget.value
                          await new Promise((resolve) => setTimeout(resolve, 250))
                          if (!signal.aborted) void findCustomers(query)
                        }),
                      ]}
                    />
                  )}
                  {customer.type === 'existing' && customerResults && (
                    <ul
                      aria-label="Customers"
                      class="grid max-h-56 overflow-y-auto rounded-xl ring-1 ring-ink-200"
                    >
                      {customerResults.map((result) => (
                        <li key={result.id}>
                          <button
                            type="button"
                            class="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-ink-50"
                            mix={on('click', () => {
                              customerRequest?.abort()
                              customer = { type: 'existing', id: result.id, name: result.name }
                              customerResults = null
                              handle.update()
                            })}
                          >
                            <span class="font-semibold">{result.name}</span>
                            <span class="text-ink-600">{result.phone}</span>
                          </button>
                        </li>
                      ))}
                      {customerResults.length === 0 && (
                        <li class="px-3 py-2.5 text-sm text-ink-600">No customers found.</li>
                      )}
                    </ul>
                  )}
                </div>

                {(count > 0 || cleared) && (
                  <div class="flex min-h-12 items-center justify-between gap-3 border-t border-ink-200 pr-2 pl-4 text-sm">
                    <p role="status" class="text-ink-600">
                      {count > 0 ? `${count} ${count === 1 ? 'item' : 'items'}` : 'Cart cleared'}
                    </p>
                    {count > 0 ? (
                      <button
                        key="clear"
                        class="flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 font-semibold text-ink-600 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-35"
                        type="button"
                        disabled={locked}
                        mix={on('click', clearCart)}
                      >
                        <Icon name="trash" class="size-4" />
                        Clear all
                      </button>
                    ) : (
                      <button
                        key="undo"
                        class="min-h-10 rounded-xl px-2.5 font-semibold text-brand-700 transition-colors hover:bg-brand-50"
                        type="button"
                        mix={on('click', undoClear)}
                      >
                        Undo
                      </button>
                    )}
                  </div>
                )}
                <div data-cart-items class={`scroll-thin min-h-44 flex-1 border-ink-200 px-4 lg:overflow-y-auto ${count > 0 || cleared ? '' : 'border-t'}`}>
                  {count === 0 && (
                    <div class="grid h-full min-h-44 place-content-center justify-items-center gap-3 text-center text-sm text-ink-600">
                      <Icon name="cup" class="size-10 text-ink-300" />
                      Choose a product to start
                    </div>
                  )}
                  <ul class="grid gap-2.5 pt-1 pb-3 empty:hidden">
                    {lines.map((line) => {
                      let price = unitPrice(line, currency)
                      let name = line.product.name
                      let problem =
                        line.problem ??
                        (price === null ? `Not available in ${currency}. Remove this item.` : null)
                      return (
                        <li
                          key={line.key}
                          id={`line-${line.key}`}
                          class="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-2xl p-2.5 text-sm ring-1 ring-ink-200"
                        >
                          <div class="flex items-start gap-3">
                            {line.product.image_url ? (
                              <img
                                class="size-18 shrink-0 rounded-xl bg-ink-100 object-cover"
                                src={line.product.image_url}
                                alt=""
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                class={`grid size-18 shrink-0 place-items-center rounded-xl text-lg font-bold ${tint(line.product.category.id)}`}
                              >
                                {initials(name)}
                              </span>
                            )}
                            <div class="grid min-w-0 flex-1 gap-1.5">
                              <div class="flex items-start gap-2">
                                <div class="min-w-0 flex-1">
                                  <p class="text-[0.9375rem] leading-snug font-semibold">
                                    {name}
                                    {line.variant && (
                                      <span class="font-normal text-ink-600"> {line.variant.name}</span>
                                    )}
                                  </p>
                                  {line.modifiers.length > 0 && (
                                    <p class="text-ink-600">
                                      {line.modifiers.map((modifier) => modifier.name).join(', ')}
                                    </p>
                                  )}
                                  {line.hasOptions && (
                                    <button
                                      class="link py-1.5"
                                      type="button"
                                      aria-label={`Change options of ${name}`}
                                      disabled={locked}
                                      mix={on('click', (_event, signal) => changeOptions(line, signal))}
                                    >
                                      Change options
                                    </button>
                                  )}
                                </div>
                                <button
                                  class="-my-2 -mr-2 grid size-10 shrink-0 place-items-center rounded-xl text-ink-500 transition-colors hover:bg-red-50 hover:text-red-700"
                                  type="button"
                                  aria-label={`Remove ${name}`}
                                  title="Remove"
                                  disabled={locked}
                                  mix={on('click', () => {
                                    lines = lines.filter((item) => item.key !== line.key)
                                    handle.update()
                                  })}
                                >
                                  <Icon name="trash" class="size-[1.125rem]" />
                                </button>
                              </div>
                              <div class="flex items-center justify-between gap-2">
                                <div class="flex items-center rounded-xl ring-1 ring-ink-200">
                                  <button
                                    class="grid size-10 place-items-center rounded-xl text-red-800 transition-colors hover:bg-red-50 disabled:opacity-35"
                                    type="button"
                                    aria-label={`One ${name} less`}
                                    disabled={locked || line.quantity <= 1}
                                    mix={on('click', () => {
                                      lines = setQuantity(lines, line.key, line.quantity - 1)
                                      handle.update()
                                    })}
                                  >
                                    <Icon name="minus" class="size-4" />
                                  </button>
                                  <input
                                    class="h-10 w-9 [appearance:textfield] rounded-md bg-transparent text-center text-[0.9375rem] font-bold tabular-nums [&::-webkit-inner-spin-button]:appearance-none"
                                    type="number"
                                    min={1}
                                    max={MAX_QUANTITY}
                                    aria-label={`Quantity of ${name}`}
                                    value={String(line.quantity)}
                                    disabled={locked}
                                    mix={on('change', (event) => {
                                      lines = setQuantity(
                                        lines,
                                        line.key,
                                        Number(event.currentTarget.value),
                                      )
                                      // An invalid number falls back to the last valid quantity.
                                      let current = lines.find((item) => item.key === line.key)
                                      event.currentTarget.value = String(current?.quantity ?? 1)
                                      handle.update()
                                    })}
                                  />
                                  <button
                                    class="grid size-10 place-items-center rounded-xl text-brand-800 transition-colors hover:bg-brand-50 disabled:opacity-35"
                                    type="button"
                                    aria-label={`One ${name} more`}
                                    disabled={locked}
                                    mix={on('click', () => {
                                      lines = setQuantity(lines, line.key, line.quantity + 1)
                                      handle.update()
                                    })}
                                  >
                                    <Icon name="plus" class="size-4" />
                                  </button>
                                </div>
                                <p class="text-base font-bold tabular-nums">
                                  {price === null ? '' : money(price * BigInt(line.quantity))}
                                </p>
                              </div>
                            </div>
                          </div>
                          {problem && <p class="font-medium text-red-700">{problem}</p>}
                        </li>
                      )
                    })}
                    {pending.map(({ key, product, quantity }) => (
                      <li
                        key={key}
                        id={`line-${key}`}
                        aria-busy="true"
                        class="flex min-h-23 items-start gap-3 rounded-2xl p-2.5 text-sm ring-1 ring-ink-200"
                      >
                        {product.image_url ? (
                          <img
                            class="size-18 shrink-0 rounded-xl bg-ink-100 object-cover"
                            src={product.image_url}
                            alt=""
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            class={`grid size-18 shrink-0 place-items-center rounded-xl text-lg font-bold ${tint(product.category.id)}`}
                          >
                            {initials(product.name)}
                          </span>
                        )}
                        <div class="min-w-0 flex-1">
                          <p class="text-[0.9375rem] leading-snug font-semibold">{product.name}</p>
                          <p class="text-ink-600">
                            {quantity > 1 ? `Adding ${quantity}…` : 'Adding…'}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div class="grid gap-3 border-t border-ink-200 p-4">
                  <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-sm tabular-nums [&>dd]:text-right">
                    {summary.discount > 0n && (
                      <>
                        <dt class="text-ink-600">Subtotal</dt>
                        <dd>{money(summary.subtotal)}</dd>
                        <dt class="text-ink-600">Discount</dt>
                        <dd>−{money(summary.discount)}</dd>
                      </>
                    )}
                    <dt class="text-base font-semibold">Total Order</dt>
                    <dd class="flex flex-wrap items-baseline justify-end gap-x-2">
                      <span class="text-3xl font-bold tracking-tight">
                        {money(summary.total, true)}
                      </span>
                      {other && (
                        <span class="text-base font-semibold text-ink-600">
                          ({money(summary.total, true, other)})
                        </span>
                      )}
                    </dd>
                  </dl>
                  {(notice || (lines.length > 0 && summary.error)) && (
                    <p
                      role="alert"
                      class="rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-900"
                    >
                      {notice ?? summary.error}
                    </p>
                  )}
                  <button
                    class="btn btn-primary min-h-14 text-base"
                    type="button"
                    disabled={locked || (pending.length === 0 && summary.error !== null)}
                    mix={on('click', () => void submit())}
                  >
                    {submitting ? 'Checking out…' : refreshing ? 'Refreshing prices…' : 'Checkout'}
                  </button>
                </div>
              </>
            )}
          </section>

          {count > 0 && (
            <a
              href="#cart"
              data-rmx-document
              class="fixed inset-x-4 bottom-4 z-20 flex min-h-14 items-center justify-between rounded-2xl bg-brand-950 px-5 font-bold text-white shadow-lg lg:hidden"
            >
              <span>
                Review order <span class="font-normal text-brand-100">({count})</span>
              </span>
              <span class="tabular-nums">{money(summary.total, true)}</span>
            </a>
          )}

          {dialog && (
            <OptionsDialog
              key={dialog.line.key}
              line={dialog.line}
              options={dialog.options}
              currency={currency}
              money={money}
              onSave={(changed) => {
                lines = lines.map((line) => (line.key === changed.key ? changed : line))
                dialog = null
                handle.update()
              }}
              onClose={() => {
                dialog = null
                handle.update()
              }}
            />
          )}
        </div>
      )
    }
  },
)
