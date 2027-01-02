import * as assert from 'remix/assert'
import { createTestServer } from 'remix/node-fetch-server/test'
import { createMemorySessionStorage } from 'remix/session-storage/memory'
import { describe, it, type TestContext } from 'remix/test'

import { createApiConnection } from '../app/api/client.ts'
import { createMemoryTokenStore } from '../app/api/token-store.ts'
import { PERMISSIONS } from '../app/api/types.ts'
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
const PRODUCT = {
  id: 'Latte',
  name: 'Latte',
  image_url: null,
  is_active: true,
  category: { id: 'coffee', name: 'Coffee', is_active: true },
  prices: [{ currency: 'USD', price: '2.50' }],
}

/** The customers page in full screen, with a fake API that has 45 customers. */
async function openFullScreen(t: TestContext) {
  let productLists = 0
  let connection = createApiConnection(
    'http://api.test/api',
    createMemoryTokenStore(),
    async (href, init) => {
      let url = new URL(href)
      let path = url.pathname.replace('/api', '')
      if (path === '/auth/login') return Response.json({ access_token: 'a', refresh_token: 'r' })
      if (path === '/auth/me') {
        return Response.json({ id: 'u', name: 'Ann', role: 'staff', permissions: PERMISSIONS })
      }
      if (path === '/settings') return Response.json(SETTINGS)
      if (path === '/cart') {
        if (init.method === 'GET') return Response.json({ data: null })
        return new Response(null, { status: 204 })
      }
      if (path === '/customers' && init.method === 'POST') {
        let { name } = JSON.parse(String(init.body))
        return name === 'Taken'
          ? Response.json({ detail: 'Customer already exists' }, { status: 409 })
          : Response.json({ id: 'new', name })
      }
      let data = { items: [] as unknown[], total: 0, page: 1, page_size: 20 }
      if (path === '/customers') {
        let page = Number(url.searchParams.get('page'))
        let size = Number(url.searchParams.get('page_size'))
        let first = (page - 1) * size + 1
        let items = Array.from({ length: Math.max(0, Math.min(size, 46 - first)) }, (_, index) => ({
          id: `c${first + index}`,
          name: `Customer ${first + index}`,
          phone: null,
          email: null,
          notes: null,
        }))
        data = { items, total: 45, page, page_size: size }
      }
      if (path === '/products') {
        productLists++
        data = { items: [PRODUCT], total: 1, page: 1, page_size: 40 }
      }
      return Response.json({ success: true, data })
    },
  )
  let router = createAppRouter(connection, createMemorySessionStorage())
  let page = await t.serve(await createTestServer(router.fetch))
  page.setDefaultTimeout(4000)
  let problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))

  await page.goto('/pos')
  await page.getByLabel('Username').fill('ann')
  await page.getByLabel('Password', { exact: true }).fill('right')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Latte/ }).waitFor()
  await page.getByRole('button', { name: 'Full screen' }).click()
  await page.waitForFunction(() => document.fullscreenElement !== null)
  // Counts every time it ends, also when it starts again right after.
  await page.evaluate(() => {
    let state = window as unknown as { ended: number }
    state.ended = 0
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) state.ended++
    })
  })
  return {
    page,
    problems,
    productLists: () => productLists,
    async openCustomers() {
      await page.getByRole('button', { name: 'Menu', exact: true }).click()
      await page.getByRole('link', { name: 'Customers' }).click()
      await page.getByText('of 45').waitFor()
    },
    async stays() {
      let ended = await page.evaluate(() => (window as unknown as { ended?: number }).ended)
      assert.equal(ended, 0, 'A new page was loaded, or full screen ended')
      assert.ok(await page.evaluate(() => document.fullscreenElement !== null))
    },
  }
}

describe('full screen', () => {
  it('stays on in a list: rows, pages, filters and a refresh', async (t) => {
    let { page, problems, openCustomers, stays } = await openFullScreen(t)
    await openCustomers()
    await stays()
    let rows = page.getByLabel('Show')
    let initial = await rows.inputValue()

    for (let size of ['20', '50', '20']) {
      await rows.selectOption(size)
      await page.getByText(`Showing 1 to ${Math.min(45, Number(size))} of 45`).waitFor()
      assert.equal(await rows.inputValue(), size)
      await stays()
    }
    await page.getByRole('link', { name: 'Next' }).click()
    await page.getByText('Showing 21 to 40 of 45').waitFor()
    await stays()

    // Twice: the form must not stay locked after the first time.
    for (let query of ['Dara', 'Sok']) {
      await page.getByLabel('Name or phone').fill(query)
      await page.getByRole('button', { name: 'Apply' }).click()
      await page.waitForFunction(() => !document.querySelector('form[data-submitting]'))
      assert.equal(await page.getByLabel('Name or phone').inputValue(), query)
      await stays()
    }

    await page.getByRole('main').getByRole('link', { name: 'Clear' }).click()
    await page.waitForFunction(
      () => document.querySelector<HTMLInputElement>('input[name=query]')!.value === '',
    )
    await stays()

    // A refresh goes back to the first page and the default number of rows.
    await page.getByRole('link', { name: 'Next' }).click()
    await page.getByText('Showing 21 to 40 of 45').waitFor()
    await page.keyboard.press('F5')
    await page.getByText(`Showing 1 to ${initial} of 45`).waitFor()
    assert.equal(await rows.inputValue(), initial)
    await stays()
    assert.deepEqual(problems, [])
  })

  it('stays on when a form is saved, also when the save fails', async (t) => {
    let { page, problems, openCustomers, stays } = await openFullScreen(t)
    await openCustomers()
    let dialog = page.getByRole('dialog')
    await page.getByRole('button', { name: 'New customer' }).click()
    await dialog.getByLabel('Name').fill('Taken')
    await dialog.getByLabel('Notes').fill('No sugar')
    await dialog.getByRole('button', { name: 'Save customer' }).click()
    await dialog.getByText('Customer already exists').waitFor()
    assert.equal(await dialog.getByLabel('Name').inputValue(), 'Taken')
    assert.equal(await dialog.getByLabel('Notes').inputValue(), 'No sugar')
    await stays()

    // Without a connection the page and what was typed stay, and it can be sent again.
    await dialog.getByLabel('Name').fill('Dara')
    await page.route('**/customers', (route) => route.abort())
    await dialog.getByRole('button', { name: 'Save customer' }).click()
    await page.waitForFunction(() => document.querySelector('button:invalid'))
    assert.equal(await dialog.getByLabel('Name').inputValue(), 'Dara')
    await stays()
    await page.unroute('**/customers')
    await dialog.getByRole('button', { name: 'Save customer' }).click()
    await page.getByText('Customer created.').waitFor()
    await dialog.waitFor({ state: 'hidden' })
    await stays()

    // The next new customer starts empty.
    await page.getByRole('button', { name: 'New customer' }).click()
    assert.equal(await dialog.getByLabel('Name').inputValue(), '')
    assert.equal(await dialog.getByText('Customer already exists').count(), 0)
    assert.deepEqual(problems, [])
  })

  it('stays on when the POS is refreshed, which loads the products again', async (t) => {
    let { page, problems, productLists, stays } = await openFullScreen(t)
    let before = productLists()
    for (let key of ['F5', 'Control+r']) {
      let loaded = page.waitForResponse(/\/pos\/products\?/)
      await page.keyboard.press(key)
      await loaded
      await page.getByRole('button', { name: /Latte/ }).waitFor()
      await stays()
    }
    assert.equal(productLists(), before + 2)
    assert.deepEqual(problems, [])
  })
})
