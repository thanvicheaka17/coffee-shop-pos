import * as assert from 'remix/assert'
import { createMemorySessionStorage } from 'remix/session-storage/memory'
import { describe, it } from 'remix/test'

import { createApiConnection } from '../api/client.ts'
import { createMemoryTokenStore } from '../api/token-store.ts'
import { PERMISSIONS } from '../api/types.ts'
import { createAppRouter } from '../router.ts'
import { PERMISSION_GROUPS } from './roles/permissions.ts'

const ORIGIN = 'http://pos.test'
const CASHIER = ['products.view', 'categories.view', 'orders.create', 'orders.view']
const SETTINGS = {
  shop_name: null,
  default_currency: 'USD',
  supported_currencies: ['USD', 'KHR'],
  currency_display: 'symbol',
  khr_rate: 4000,
  khr_rounding_rule: 'none',
  product_options: true,
  receipt_paper_size: '80mm',
  order_prefix: 'ORD',
  timezone: 'Asia/Phnom_Penh',
}

/** The app with a fake API behind it, and a browser that keeps its cookie. */
function createBrowser(permissions: readonly string[] = PERMISSIONS) {
  let calls: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = []
  let state = { expired: false, dashboard: {}, owner: 'boss', cart: null as unknown }
  let connection = createApiConnection(
    'http://api.test/api',
    createMemoryTokenStore(),
    async (href, init) => {
      let url = new URL(href)
      let path = url.pathname.replace('/api', '')
      let body = init.body ? JSON.parse(String(init.body)) : undefined
      let method = init.method!
      calls.push({ method, path: path + url.search, body, headers: init.headers as {} })
      if (path === '/auth/login') {
        return body.password === 'right'
          ? Response.json({ access_token: 'SECRET-A', refresh_token: 'SECRET-R' })
          : Response.json({ detail: 'Invalid credentials' }, { status: 401 })
      }
      if (state.expired) return Response.json({ detail: 'Invalid token' }, { status: 401 })
      if (path === '/auth/me') {
        return Response.json({ id: 'u', name: '<b>Ann</b>', role: 'staff', permissions })
      }
      if (path === '/settings') return Response.json(SETTINGS)
      if (path === '/reports/dashboard') {
        return Response.json({
          date_from: url.searchParams.get('date_from'),
          date_to: url.searchParams.get('date_to'),
          order_count: 0,
          today_count: 0,
          status_counts: { pending: 0, preparing: 0, ready: 0, completed: 0, cancelled: 0 },
          items_sold: 0,
          currencies: [],
          interval: 'day',
          points: [],
          top_products: [],
          recent_orders: [],
          ...state.dashboard,
        })
      }
      if (path === '/users' && method === 'GET') {
        let role = { id: 'admin', name: 'Admin', slug: 'admin' }
        let user = (id: string, is_owner: boolean) => ({
          id, username: id, name: id, email: null, role, is_active: true, is_owner,
        })
        let items = [user(state.owner, true), user('second', false)]
        return Response.json({ success: true, data: { items, total: 2, page: 1, page_size: 10 } })
      }
      if (path.startsWith('/users') && method !== 'GET') return Response.json({})
      if (path === '/roles' && method === 'GET') {
        let role = (slug: string, permissions: string[]) => ({ id: slug, name: slug, slug, permissions })
        let items = [role('admin', []), role('lead', ['orders.view'])]
        return Response.json({ items, total: 2, page: 1, page_size: 100 })
      }
      if (path.startsWith('/roles') && method !== 'GET') {
        return body.name === 'Taken'
          ? Response.json({ detail: 'Role already exists' }, { status: 409 })
          : Response.json({})
      }
      if (path === '/cart') {
        if (method === 'GET') return Response.json({ data: state.cart })
        state.cart = method === 'PUT' ? body.data : null
        return new Response(null, { status: 204 })
      }
      if (path === '/orders' && method === 'POST') {
        return Response.json({
          id: 'o1',
          order_number: 'ORD-1',
          total_amount: '2.50',
          currency: 'USD',
        })
      }
      if (path === '/categories' && method === 'POST') {
        return Response.json({ detail: 'Category already exists' }, { status: 409 })
      }
      if (/^\/(orders|categories|products|users)$/.test(path)) {
        return Response.json({
          success: true,
          data: { items: [], total: 0, page: 1, page_size: 20 },
        })
      }
      if (method === 'POST' && path.endsWith('/cancel')) return Response.json({})
      return Response.json({ detail: 'Not found' }, { status: 404 })
    },
  )
  let router = createAppRouter(connection, createMemorySessionStorage())
  let cookie = ''
  let csrf = ''

  async function send(path: string, init: RequestInit = {}) {
    let headers = new Headers(init.headers)
    if (cookie) headers.set('Cookie', cookie)
    let response = await router.fetch(new Request(ORIGIN + path, { ...init, headers }))
    for (let value of response.headers.getSetCookie()) cookie = value.split(';')[0]
    let text = await response.text()
    csrf = /name="_csrf" value="(\w+)"/.exec(text)?.[1] ?? csrf
    return { status: response.status, headers: response.headers, text }
  }
  let post = (path: string, fields: Record<string, string>, token = csrf) =>
    send(path, { method: 'POST', body: new URLSearchParams({ _csrf: token, ...fields }) })
  let signIn = async (next = '') => {
    await send('/login')
    return post('/login', { username: 'ann', password: 'right', next })
  }
  return { calls, state, send, post, signIn, csrf: () => csrf }
}

describe('authentication', () => {
  it('sends visitors to the login page and back afterwards', async () => {
    let browser = createBrowser()
    let response = await browser.send('/orders?status=ready')
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('Location'), '/login?next=%2Forders%3Fstatus%3Dready')
    response = await browser.signIn('/orders?status=ready')
    assert.equal(response.headers.get('Location'), '/orders?status=ready')
  })

  it('never redirects to another site', async () => {
    for (let next of ['https://evil.test', '//evil.test', '/\\evil.test', '/x/..//evil.test']) {
      let response = await createBrowser().signIn(next)
      assert.equal(response.headers.get('Location'), '/')
    }
  })

  it('shows wrong credentials and keeps only the username', async () => {
    let browser = createBrowser()
    await browser.send('/login')
    let response = await browser.post('/login', { username: 'ann', password: 'wrong-pw' })
    assert.equal(response.status, 401)
    assert.match(response.text, /username or password is wrong/)
    assert.match(response.text, /value="ann"/)
    assert.doesNotMatch(response.text, /wrong-pw/)
  })

  it('keeps tokens out of cookies and pages, and escapes names', async () => {
    let browser = createBrowser()
    let login = await browser.signIn()
    let page = await browser.send('/')
    assert.equal(page.status, 200)
    assert.doesNotMatch(page.text + login.headers.get('Set-Cookie'), /SECRET/)
    assert.match(login.headers.get('Set-Cookie')!, /HttpOnly/)
    assert.doesNotMatch(page.text, /<b>Ann/)
    assert.equal(page.headers.get('Cache-Control'), 'no-store')
  })

  it('rejects changes without a CSRF token', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let response = await browser.post('/categories', { name: 'Tea' }, 'wrong')
    assert.equal(response.status, 403)
    assert.ok(!browser.calls.some((call) => call.path === '/categories'))
  })

  it('handles an expired session on pages and in the POS', async () => {
    let browser = createBrowser()
    await browser.signIn()
    browser.state.expired = true
    let json = await browser.send('/pos/products', { headers: { Accept: 'application/json' } })
    assert.equal(json.status, 401)
    let page = await browser.send('/orders')
    assert.equal(page.headers.get('Location'), '/login?next=%2Forders')
    assert.match((await browser.send('/login')).text, /session has expired/)
  })

  it('logs out in the API and in the browser', async () => {
    let browser = createBrowser()
    await browser.signIn()
    await browser.send('/')
    let response = await browser.post('/logout', {})
    assert.equal(response.headers.get('Location'), '/login')
    assert.ok(browser.calls.some((call) => call.path === '/auth/logout'))
    assert.equal((await browser.send('/')).status, 303)
  })
})

describe('dashboard', () => {
  it('shows the figures of the period', async () => {
    let browser = createBrowser()
    let sales = { previous_sales_value: '25.00', previous_order_count: 4, cancelled_value: '99.00' }
    browser.state.dashboard = {
      order_count: 7,
      previous_order_count: 7,
      items_sold: 15,
      previous_items_sold: 0,
      status_counts: { pending: 1, preparing: 2, ready: 1, completed: 2, cancelled: 1 },
      currencies: [
        { ...sales, currency: 'USD', order_count: 3, sales_value: '20.00' },
        { ...sales, currency: 'KHR', order_count: 3, sales_value: '24000.00' },
      ],
      points: [
        {
          start: '2026-03-03T00:00:00',
          order_count: { USD: 3, KHR: 3 },
          sales_value: { USD: '20.00', KHR: '24000.00' },
          all_orders: 7,
          items_sold: 15,
        },
      ],
    }
    await browser.signIn()
    let { status, text } = await browser.send('/')
    assert.equal(status, 200)
    assert.match(text, /<dt[^>]*><span[^>]*>Sales</)
    assert.match(text, /\$6\.67/)
    assert.match(text, /Highest: \$20\.00/)
    assert.match(text, /2\.5 per order/)
    // Sales went down, the average order up and orders stayed the same. Items have nothing before.
    for (let change of [/▼ 20%/, /▲ 7%/, />0%/]) assert.match(text, change)
    assert.doesNotMatch(text, />▲ New/)
    assert.doesNotMatch(text, /in USD|USD sales|Sales in KHR|>Cancelled<|Show as table|In progress|KHR sales|Best day/)
  })
})

describe('permissions', () => {
  it('hides and blocks what a cashier may not use', async () => {
    let browser = createBrowser(CASHIER)
    await browser.signIn()
    assert.equal((await browser.send('/')).headers.get('Location'), '/pos')
    let pos = await browser.send('/pos')
    assert.equal(pos.status, 200)
    assert.doesNotMatch(pos.text, /href="\/users/)
    for (let path of ['/users', '/roles', '/settings', '/products', '/categories', '/modifiers']) {
      assert.equal((await browser.send(path)).status, 403)
    }
    let cancel = await browser.post('/orders/o1/cancel', { reason: 'x' })
    assert.equal(cancel.status, 403)
  })
})

describe('users', () => {
  it('lets only the default admin edit their account, without a role to choose', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let other = (await browser.send('/users')).text
    assert.match(other, /aria-label="Edit second"/)
    assert.doesNotMatch(other, /aria-label="Edit boss"|action="\/users\/boss"/)

    // Signed in as the default admin.
    browser.state.owner = 'u'
    let own = (await browser.send('/users')).text
    let form = own.slice(own.indexOf('action="/users/u"')).split('</form>')[0]
    assert.match(form, /name="password"/)
    assert.match(form, /type="hidden" name="role_id" value="admin"/)
    assert.doesNotMatch(form, /<select|role="switch"/)
  })
})

describe('user names', () => {
  it('uses the username as the name, but keeps one given earlier', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let page = (await browser.send('/users')).text
    assert.doesNotMatch(page, /name="name"/)
    let sent = async (path: string, fields: Record<string, string>) => {
      await browser.post(path, fields)
      let call = browser.calls.findLast((call) => call.method !== 'GET')
      return (call?.body as { name: string }).name
    }
    assert.equal(await sent('/users', { username: 'sok' }), 'sok')
    assert.equal(await sent('/users/second', { username: 'sok2', name: 'Sok Dara' }), 'Sok Dara')
  })
})

describe('roles', () => {
  it('offers every permission exactly once', () => {
    let offered = PERMISSION_GROUPS.flatMap(({ choices }) => choices.map((item) => item.permission))
    assert.deepEqual(offered.sort(), [...PERMISSIONS].sort())
  })

  it('adds and edits on their own pages, and keeps the choices of a failed save', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let fresh = await browser.send('/roles/new')
    assert.equal(fresh.status, 200)
    assert.doesNotMatch(fresh.text, /name="orders\.view"[^>]* checked/)
    let failed = await browser.post('/roles', { name: 'Taken', slug: 'x', 'orders.cancel': 'on' })
    assert.equal(failed.status, 409)
    assert.match(failed.text, /Role already exists/)
    assert.match(failed.text, /name="orders\.cancel"[^>]* checked/)

    assert.match((await browser.send('/roles/lead')).text, /name="orders\.view"[^>]* checked/)
    let saved = await browser.post('/roles/lead', { name: 'Lead', 'orders.cancel': 'on' })
    assert.equal(saved.headers.get('Location'), '/roles')
    let call = browser.calls.find((call) => call.path === '/roles/lead')
    assert.deepEqual(call?.body, { name: 'Lead', permissions: ['orders.cancel'] })
    assert.equal((await browser.send('/roles/admin')).headers.get('Location'), '/roles')
    assert.equal((await browser.send('/roles/missing')).status, 404)
  })
})

describe('forms and orders', () => {
  it('shows API errors and keeps the input', async () => {
    let browser = createBrowser()
    await browser.signIn()
    await browser.send('/categories')
    let response = await browser.post('/categories', { name: 'My tea', sort_order: '7' })
    assert.equal(response.status, 409)
    assert.match(response.text, /Category already exists/)
    assert.match(response.text, /value="My tea"/)
    assert.match(response.text, /<dialog id="new-category"[^>]* data-open/)
  })

  it('needs a reason to cancel an order', async () => {
    let browser = createBrowser()
    await browser.signIn()
    await browser.send('/orders')
    await browser.post('/orders/o1/cancel', { reason: '  ' })
    assert.ok(!browser.calls.some((call) => call.path.endsWith('/cancel')))
    await browser.post('/orders/o1/cancel', { reason: 'Left' })
    let call = browser.calls.find((call) => call.path.endsWith('/cancel'))
    assert.deepEqual(call?.body, { reason: 'Left' })
  })

  it('passes filters to the API with shop days, and keeps them out of the address', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let clean = await browser.send('/orders?status=ready&from=2026-01-31&query=&page=3')
    assert.equal(clean.headers.get('Location'), '/orders')
    await browser.send('/products')
    let list = await browser.send('/orders')
    assert.match(list.text, /href="\/orders\?clear"[^>]*>\s*Clear/)
    let call = browser.calls.find((call) => call.path.startsWith('/orders?'))!
    let params = new URL(call.path, ORIGIN).searchParams
    assert.equal(params.get('status'), 'ready')
    assert.equal(params.get('page'), '3')
    assert.equal(params.get('date_from'), '2026-01-30T17:00:00.000Z')

    browser.calls.length = 0
    await browser.send('/orders?clear')
    await browser.send('/orders')
    call = browser.calls.find((call) => call.path.startsWith('/orders?'))!
    assert.equal(new URL(call.path, ORIGIN).searchParams.get('status'), null)
  })

  it('creates an order with its idempotency key', async () => {
    let browser = createBrowser()
    await browser.signIn()
    await browser.send('/pos')
    let response = await browser.send('/pos/orders', {
      method: 'POST',
      body: JSON.stringify({ items: [] }),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Csrf-Token': browser.csrf(),
        'Idempotency-Key': 'key-1',
      },
    })
    assert.equal(response.status, 201)
    let call = browser.calls.find((call) => call.path === '/orders' && call.method === 'POST')
    assert.equal(call?.headers['Idempotency-Key'], 'key-1')
  })

  it('stores real photos only, for managers', async () => {
    let upload = (browser: ReturnType<typeof createBrowser>, body: Uint8Array<ArrayBuffer>) =>
      browser.send('/product-photos', {
        method: 'POST',
        body,
        headers: {
          Accept: 'application/json',
          'Content-Length': String(body.length),
          'X-Csrf-Token': browser.csrf(),
        },
      })
    let jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    let browser = createBrowser()
    await browser.signIn()
    await browser.send('/pos')
    let saved = await upload(browser, jpg)
    assert.equal(saved.status, 201)
    let { url } = JSON.parse(saved.text)
    assert.match(url, /^\/product-photos\/\w{32}\.jpg$/)
    let photo = await browser.send(url)
    assert.equal(photo.headers.get('Content-Type'), 'image/jpeg')
    assert.equal((await upload(browser, new TextEncoder().encode('<svg onload=x>'))).status, 415)
    assert.equal((await upload(browser, new Uint8Array(5 * 1024 * 1024 + 1))).status, 413)

    let cashier = createBrowser(CASHIER)
    await cashier.signIn()
    await cashier.send('/pos')
    assert.equal((await upload(cashier, jpg)).status, 403)
  })

  it('remembers the number of rows when the filters change or are cleared', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let size = async (search: string) => {
      await browser.send('/orders' + search)
      browser.calls.length = 0
      await browser.send('/orders')
      let call = browser.calls.find(({ path }) => path.startsWith('/orders?'))!
      return new URLSearchParams(call.path.split('?')[1]).get('page_size')
    }
    assert.equal(await size(''), '10')
    assert.equal(await size('?show=50'), '50')
    assert.equal(await size('?status=ready'), '50')
    assert.equal(await size('?clear'), '50')
    assert.equal(await size('?show=5000'), '10')
  })

  it('shows a not-found page for a missing order', async () => {
    let browser = createBrowser()
    await browser.signIn()
    assert.equal((await browser.send('/orders/missing')).status, 404)
  })
})

describe('order export', () => {
  it('has a button on the orders page', async () => {
    let browser = createBrowser()
    await browser.signIn()
    assert.match((await browser.send('/orders')).text, /data-dialog="export-orders"/)
  })

  it('downloads the orders of the chosen days', async () => {
    let browser = createBrowser()
    await browser.signIn()
    let response = await browser.send('/orders/export?from=2026-12-01&to=2026-12-02')
    assert.equal(response.status, 200)
    assert.match(response.headers.get('Content-Type')!, /spreadsheetml\.sheet/)
    assert.match(response.text, /^PK/)
    assert.match(
      response.headers.get('Content-Disposition')!,
      /attachment; filename="orders-2026-12-01-to-2026-12-02\.xlsx"/,
    )
    let query = new URLSearchParams(
      browser.calls.find(({ path }) => path.startsWith('/orders?'))!.path.split('?')[1],
    )
    assert.equal(query.get('date_from'), '2026-11-30T17:00:00.000Z')
    assert.equal(query.get('date_to'), '2026-12-02T17:00:00.000Z')
  })

  it('refuses missing or reversed dates, and users who cannot see orders', async () => {
    let browser = createBrowser()
    await browser.signIn()
    for (let search of ['', '?from=2026-12-02&to=2026-12-01']) {
      let response = await browser.send('/orders/export' + search)
      assert.equal(response.headers.get('Location'), '/orders')
      assert.match((await browser.send('/orders')).text, /Choose a From date/)
    }
    let other = createBrowser(['products.view'])
    await other.signIn()
    assert.equal((await other.send('/orders/export?from=2026-12-01&to=2026-12-02')).status, 403)
  })
})

describe('saved cart', () => {
  it('saves, loads and deletes the cart of the signed-in user', async () => {
    let browser = createBrowser(CASHIER)
    await browser.signIn()
    await browser.send('/pos')
    let save = (body: string, token = browser.csrf()) =>
      browser.send('/pos/cart', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': token },
      })
    assert.equal((await save('{"lines":[1]}')).status, 200)
    assert.deepEqual(browser.calls.at(-1)!.body, { data: { lines: [1] } })
    let loaded = await browser.send('/pos/cart')
    assert.deepEqual(JSON.parse(loaded.text), { cart: { lines: [1] } })
    assert.equal(loaded.headers.get('Cache-Control'), 'no-store')
    assert.equal((await save('null')).status, 200)
    assert.equal(browser.calls.at(-1)!.method, 'DELETE')
    assert.equal((await save('{"lines":[]}', 'wrong')).status, 403)
  })
})
