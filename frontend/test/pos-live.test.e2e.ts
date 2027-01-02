import * as assert from 'remix/assert'
import { createTestServer } from 'remix/node-fetch-server/test'
import { createMemorySessionStorage } from 'remix/session-storage/memory'
import { describe, it, type TestContext } from 'remix/test'

import { createApiConnection } from '../app/api/client.ts'
import { createMemoryTokenStore } from '../app/api/token-store.ts'
import { createAppRouter } from '../app/router.ts'

const PERMISSIONS = ['products.view', 'categories.view', 'customers.view', 'orders.create']
const COFFEE = { id: 'coffee', name: 'Coffee', is_active: true }
const product = (id: string, price: string) => ({
  id,
  name: id,
  image_url: null,
  is_active: true,
  category: COFFEE,
  prices: [{ currency: 'USD', price }],
})

/** The POS with a fake API whose data can be changed, and a WebSocket that the test speaks for. */
async function openPos(t: TestContext) {
  let shop = {
    rate: 4000,
    categories: [COFFEE],
    products: [product('Latte', '2.50'), product('Mocha', '3.00')],
    customers: [{ id: 'c1', name: 'Dara', phone: null as string | null }],
  }
  let connection = createApiConnection(
    'http://api.test/api',
    createMemoryTokenStore(),
    async (href, init) => {
      let url = new URL(href)
      let path = url.pathname.replace('/api', '')
      let list = (items: unknown[]) =>
        Response.json({
          success: true,
          data: { items, total: items.length, page: 1, page_size: 100 },
        })
      if (path === '/auth/login') return Response.json({ access_token: 'a', refresh_token: 'r' })
      if (path === '/auth/me') {
        return Response.json({ id: 'u', name: 'Ann', role: 'staff', permissions: PERMISSIONS })
      }
      if (path === '/settings') {
        return Response.json({
          shop_name: null,
          default_currency: 'USD',
          supported_currencies: ['USD', 'KHR'],
          currency_display: 'symbol',
          khr_rate: shop.rate,
          khr_rounding_rule: 'none',
          product_options: true,
          receipt_paper_size: '80mm',
          order_prefix: 'ORD',
          timezone: 'Asia/Phnom_Penh',
        })
      }
      if (path === '/cart') {
        if (init.method === 'GET') return Response.json({ data: null })
        return new Response(null, { status: 204 })
      }
      if (path === '/categories') return list(shop.categories)
      if (path === '/customers') return list(shop.customers)
      if (path === '/products') {
        let query = (url.searchParams.get('query') ?? '').toLowerCase()
        return list(shop.products.filter(({ id }) => id.toLowerCase().includes(query)))
      }
      let found = shop.products.find(({ id }) => path === `/products/${id}`)
      if (found) return Response.json(found)
      return Response.json({ detail: 'Not found' }, { status: 404 })
    },
  )
  let router = createAppRouter(connection, createMemorySessionStorage())
  let page = await t.serve(await createTestServer(router.fetch))
  page.setDefaultTimeout(6000)
  let problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))

  let sockets: { send(message: string): void; close(): Promise<void> }[] = []
  await page.routeWebSocket('**/live/pos', (socket) => {
    sockets.push(socket)
  })

  await page.goto('/pos')
  await page.getByLabel('Username').fill('ann')
  await page.getByLabel('Password', { exact: true }).fill('right')
  await page.getByRole('button', { name: 'Sign in' }).click()
  let products = page.getByRole('region', { name: 'Products' })
  let tile = (name: string | RegExp) => products.getByRole('button', { name })
  await tile(/Latte/).waitFor()
  await page.waitForFunction(() => document.readyState === 'complete')
  while (sockets.length === 0) await page.waitForTimeout(20)
  return {
    page,
    shop,
    sockets,
    tile,
    problems,
    cart: page.getByRole('region', { name: 'Cart' }),
    say: (type: string) => sockets.at(-1)!.send(JSON.stringify({ type })),
  }
}

describe('live POS', () => {
  it('shows new, changed and removed products without touching the order', async (t) => {
    let { page, shop, tile, cart, say, problems } = await openPos(t)
    await tile(/Latte/).click()
    await tile(/Mocha/).click()
    await cart.getByText('$5.50').first().waitFor()
    await page.getByRole('combobox', { name: 'Customer' }).selectOption('named')
    await page.getByLabel('Customer name').fill('Sok')

    shop.products = [product('Flat white', '2.80'), product('Latte', '2.75')]
    shop.categories = [COFFEE, { id: 'tea', name: 'Tea', is_active: true }]
    shop.rate = 4100
    say('menu_changed')
    await tile(/Flat white/).waitFor()
    await tile(/Latte.*\$2\.75/).waitFor()
    await tile(/Mocha/).waitFor({ state: 'detached' })
    await page.getByRole('button', { name: /Tea/ }).waitFor()
    // The cart gets the new price, and says what can no longer be sold.
    await cart.getByText('$2.75').first().waitFor()
    await cart.getByText('No longer available. Remove this item.', { exact: true }).waitFor()
    await cart.getByRole('button', { name: 'Remove Mocha' }).click()
    await cart.getByText('(11,275៛)').waitFor()
    assert.equal(await page.getByLabel('Customer name').inputValue(), 'Sok')

    // A search stays as it is.
    await page.getByLabel('Search products by name or SKU').fill('flat')
    await tile(/Latte/).waitFor({ state: 'detached' })
    shop.products = [...shop.products, product('Flat black', '2.00')]
    say('menu_changed')
    await tile(/Flat black/).waitFor()
    assert.equal(await tile(/Latte/).count(), 0)
    assert.deepEqual(problems, [])
  })

  it('updates the open list of customers', async (t) => {
    let { page, shop, cart, say, problems } = await openPos(t)
    await page.getByRole('combobox', { name: 'Customer' }).selectOption('existing')
    await cart.getByRole('button', { name: /Dara/ }).waitFor()
    shop.customers = [...shop.customers, { id: 'c2', name: 'Bopha', phone: '012345678' }]
    say('customers_changed')
    await cart.getByRole('button', { name: /Bopha/ }).waitFor()
    assert.deepEqual(problems, [])
  })

  it('catches up after a lost connection', async (t) => {
    let { shop, sockets, tile, problems } = await openPos(t)
    shop.products = [product('Espresso', '1.50')]
    await sockets[0].close()
    await tile(/Espresso/).waitFor()
    assert.equal(sockets.length, 2)
    assert.deepEqual(problems, [])
  })
})
