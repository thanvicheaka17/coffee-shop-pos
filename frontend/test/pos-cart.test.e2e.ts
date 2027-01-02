import * as assert from 'remix/assert'
import { createTestServer } from 'remix/node-fetch-server/test'
import { createMemorySessionStorage } from 'remix/session-storage/memory'
import { describe, it, type TestContext } from 'remix/test'

import { createApiConnection } from '../app/api/client.ts'
import { createMemoryTokenStore } from '../app/api/token-store.ts'
import { createAppRouter } from '../app/router.ts'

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
const PERMISSIONS = ['products.view', 'orders.create']
const product = (id: string, price: string) => ({
  id,
  name: id,
  image_url: null,
  is_active: true,
  category: { id: 'coffee', name: 'Coffee', is_active: true },
  prices: [{ currency: 'USD', price }],
})
const PRODUCTS = [product('Latte', '2.50'), product('Mocha', '3.00')]

/** The POS with a fake API. The options of a product only arrive after `release`. */
async function openPos(t: TestContext) {
  let connection = createApiConnection(
    'http://api.test/api',
    createMemoryTokenStore(),
    async (href, init) => {
      let path = new URL(href).pathname.replace('/api', '')
      if (path === '/auth/login') return Response.json({ access_token: 'a', refresh_token: 'r' })
      if (path === '/auth/me') {
        return Response.json({ id: 'u', name: 'Ann', role: 'staff', permissions: PERMISSIONS })
      }
      if (path === '/settings') return Response.json(SETTINGS)
      if (path === '/cart') {
        if (init.method === 'GET') return Response.json({ data: null })
        return new Response(null, { status: 204 })
      }
      if (path === '/products') {
        let data = { items: PRODUCTS, total: 2, page: 1, page_size: 40 }
        return Response.json({ success: true, data })
      }
      let found = PRODUCTS.find(({ id }) => path === `/products/${id}`)
      if (found) return Response.json(found)
      return Response.json({ detail: 'Not found' }, { status: 404 })
    },
  )
  let router = createAppRouter(connection, createMemorySessionStorage())
  let page = await t.serve(await createTestServer(router.fetch))
  page.setDefaultTimeout(4000)
  let problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))

  let requested: string[] = []
  let waiting: (() => void)[] = []
  let fail = false
  await page.route('**/pos/products/**', async (route) => {
    requested.push(new URL(route.request().url()).pathname)
    await new Promise<void>((resolve) => waiting.push(resolve))
    if (fail) await route.fulfill({ status: 500, json: { error: 'Broken' } })
    else
      await route.fulfill({
        json: {
          product: PRODUCTS.find(({ id }) => route.request().url().includes(id)),
          variants: [],
          groups: [],
          optionsOff: false,
        },
      })
  })

  await page.goto('/pos')
  await page.getByLabel('Username').fill('ann')
  await page.getByLabel('Password', { exact: true }).fill('right')
  await page.getByRole('button', { name: 'Sign in' }).click()
  let products = page.getByRole('region', { name: 'Products' })
  let cart = page.getByRole('region', { name: 'Cart' })
  let tap = (name: string) => products.getByRole('button', { name: new RegExp(name) }).click()
  await products.getByRole('button', { name: /Latte/ }).waitFor()
  return {
    page,
    cart,
    tap,
    problems,
    requested,
    release(failing = false) {
      fail = failing
      for (let resolve of waiting.splice(0)) resolve()
    },
  }
}

describe('adding to the cart', () => {
  it('shows a tapped product before its options arrive, and asks for them once', async (t) => {
    let { cart, tap, problems, requested, release } = await openPos(t)
    await tap('Latte')
    await tap('Latte')
    await cart.getByText('Adding 2…').waitFor()
    await cart.getByText('2 items').waitFor()
    assert.equal(requested.length, 1)
    release()
    await cart.getByText('$5.00').first().waitFor()
    assert.equal(await cart.getByText(/^Adding/).count(), 0)
    assert.equal(await cart.getByRole('listitem').count(), 1)

    // From now on, nothing has to load.
    await tap('Latte')
    await cart.getByText('$7.50').first().waitFor()
    assert.equal(requested.length, 1)
    assert.deepEqual(problems, [])
  })

  it('leaves out an item that was cleared while loading, and undo brings it back', async (t) => {
    let { page, cart, tap, problems, release } = await openPos(t)
    await tap('Latte')
    await cart.getByRole('button', { name: 'Clear all' }).click()
    release()
    await cart.getByText('Cart cleared').waitFor()
    await page.waitForTimeout(200)
    assert.equal(await cart.getByRole('listitem').count(), 0)
    await cart.getByRole('button', { name: 'Undo' }).click()
    await cart.getByText('$2.50').first().waitFor()
    assert.deepEqual(problems, [])
  })

  it('takes an item back out when its options cannot be loaded, and can try again', async (t) => {
    let { cart, tap, problems, release } = await openPos(t)
    await tap('Mocha')
    await cart.getByText('Adding…').waitFor()
    release(true)
    await cart.getByRole('alert').waitFor()
    assert.equal(await cart.getByRole('listitem').count(), 0)
    await tap('Mocha')
    await cart.getByText('Adding…').waitFor()
    release()
    await cart.getByText('$3.00').first().waitFor()
    assert.deepEqual(problems, [])
  })
})
