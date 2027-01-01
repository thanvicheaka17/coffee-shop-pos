import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { openApp, PASSWORD, USERNAME } from './e2e.ts'

const id = Date.now().toString(36)

async function createPendingOrder(order: object): Promise<string> {
  let post = async (path: string, body: object, token = '') => {
    let response = await fetch(`${process.env.E2E_API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    assert.ok(response.ok)
    return (await response.json()) as { access_token: string; id: string }
  }
  let { access_token } = await post('/auth/login', { username: USERNAME, password: PASSWORD })
  return (await post('/orders', { ...order, completed: false }, access_token)).id
}

describe('coffee shop', () => {
  it('sets up a product, sells it and completes the order', async (t) => {
    let { page, problems, button, dialog, status } = await openApp(t)

    // Sign in, with one mistake first.
    await page.goto('/products')
    await page.getByLabel('Username').fill(USERNAME)
    await page.getByLabel('Password', { exact: true }).fill('wrong')
    await button('Sign in').click()
    await page.getByText('username or password is wrong').waitFor()
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await button('Sign in').click()
    await page.getByRole('heading', { name: 'Products' }).waitFor()

    // Category.
    await page.goto('/categories')
    await button('New category').click()
    await dialog.getByLabel('Name *').fill(`Coffee ${id}`)
    await button('Save category').click()
    await status('Category created')

    // Modifier group with one option.
    await page.goto('/modifiers')
    await button('New modifier group').click()
    await dialog.getByLabel('Name *').fill(`Sugar ${id}`)
    await dialog.getByLabel('Minimum selections').fill('1')
    await dialog.getByLabel(/^Required/).check()
    await button('Save group').click()
    await status('Modifier group created')
    await button('Add option').click()
    await dialog.getByLabel('Option name').fill('Extra sugar')
    await dialog.getByLabel('Extra USD').fill('0.25')
    assert.equal(await dialog.getByLabel('Extra KHR').inputValue(), '1000')
    await button('Save option').click()
    await status('Option created')

    // Product with a USD-only variant and the group.
    await page.goto('/products')
    await button('New product').click()
    await dialog.getByLabel('Name *').fill(`Latte ${id}`)
    await dialog.getByLabel('Category').selectOption({ label: `Coffee ${id}` })
    await dialog.getByLabel('USD price').fill('2.50')
    assert.equal(await dialog.getByLabel('KHR price').inputValue(), '10000')
    await button('Save product').click()
    await status('Product created')
    await button('Add variant').click()
    await dialog.getByLabel('Variant name').fill('Large')
    await dialog.getByLabel('USD price').fill('3.10')
    await dialog.getByLabel('KHR price').fill('')
    await button('Save variant').click()
    await status('Variant created')
    await page.getByLabel(`Sugar ${id}`).fill('1')
    await button('Save groups').click()
    await status('Modifier groups saved')

    // Sell it.
    await page.goto('/pos')
    await page.getByLabel('Search products by name or SKU').fill(`Latte ${id}`)
    await button(new RegExp(`Latte ${id}`)).click()
    // One tap adds it with the required option. The size is changed in the cart.
    let cart = page.getByRole('region', { name: 'Cart' })
    await cart.getByText('$2.75').first().waitFor()
    await cart.getByText('Extra sugar').waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await button(`Change options of Latte ${id}`).click()
    await dialog.waitFor()
    await page.mouse.click(5, 300)
    await dialog.waitFor({ state: 'hidden' })
    await button(`Change options of Latte ${id}`).click()
    await page.getByLabel(/^Large/).check()
    await page.getByLabel(/^Extra sugar/).uncheck()
    await button(/^Save/).click()
    await page.getByText(`Choose an option for Sugar ${id}`).waitFor()
    await page.getByLabel(/^Extra sugar/).check()
    await button('Save $3.35').click()
    await button(`One Latte ${id} more`).click()
    await cart.getByText('$6.70').first().waitFor()

    // KHR only changes how amounts are shown, so Large needs no KHR price.
    await page.getByRole('radio', { name: 'KHR' }).check()
    await cart.getByText('26,800៛').first().waitFor()
    assert.ok(await button('Checkout').isEnabled())
    await page.getByRole('radio', { name: 'USD' }).check()
    await cart.getByText('$6.70').first().waitFor()

    await page.getByRole('combobox', { name: 'Customer' }).selectOption('named')
    await page.getByLabel('Customer name').fill('Dara')

    // A refresh keeps the whole order.
    let kept = async () => {
      await page.reload()
      await cart.getByText('$6.70').first().waitFor()
      await cart.getByText('Extra sugar').waitFor()
      assert.equal(await page.getByLabel('Customer name').inputValue(), 'Dara')
    }
    await kept()

    // The first response gets lost. The retry must return the same order.
    let keys: string[] = []
    let order: { order_number: string } | undefined
    let sent: object = {}
    await page.route('**/pos/orders', async (route) => {
      keys.push(route.request().headers()['idempotency-key'])
      sent = route.request().postDataJSON() as object
      if (keys.length > 1) return route.continue()
      order = await (await route.fetch()).json()
      await route.abort()
    })
    await button('Checkout').click()
    await page.getByText('will not create the order twice').waitFor()
    // Not even a refresh in between may lead to a second order.
    await kept()
    await button('Checkout').click()
    await page.getByRole('status').getByText(order!.order_number).waitFor()
    await page.getByText('Order completed').waitFor()
    assert.ok(await button('New order').isVisible())
    assert.equal(await button('Checkout').count(), 0)
    assert.equal(keys[0], keys[1])
    await cart.getByText('$6.70', { exact: true }).waitFor()
    let isEmpty = async () =>
      assert.equal(await cart.getByRole('button', { name: /^Remove/ }).count(), 0)
    await isEmpty()

    // Receipt in both widths, then the order workflow.
    await page.getByRole('link', { name: 'Print receipt' }).click()
    let receipt = page.locator('.receipt')
    await receipt.getByText('$6.70').first().waitFor()
    assert.match((await receipt.textContent())!, /Dara/)
    assert.match((await receipt.locator('time').textContent())!, /, \d{1,2}:\d\d (AM|PM)$/)
    await page.getByRole('link', { name: '58mm' }).click()
    await page.waitForURL(/paper=58mm/)
    await page.emulateMedia({ media: 'print' })
    await page.waitForFunction(
      () => Math.abs(document.querySelector('.receipt')!.clientWidth - 219) < 3,
    )
    assert.ok(!(await page.getByRole('button', { name: 'Menu', exact: true }).isVisible()))
    await page.emulateMedia({ media: 'screen' })

    await page.getByRole('link', { name: 'Order details' }).click()
    await page.getByRole('main').getByText('Completed').first().waitFor()
    assert.equal(await button('Cancel order').count(), 0)

    // The sale is on the dashboard, in the chart and among the top products.
    await page.goto('/')
    await page.getByRole('heading', { name: 'Sales by day', exact: true }).waitFor()
    await page.getByRole('main').getByText(`Latte ${id}`).waitFor()
    await page.getByRole('link', { name: 'Today', exact: true }).click()
    await page.getByRole('heading', { name: 'Sales by hour', exact: true }).waitFor()

    // Orders from elsewhere can still start as pending and go through the steps.
    let pending = await createPendingOrder(sent)
    await page.goto(`/orders/${pending}`)
    await button('Start preparing').click()
    await status('now preparing')
    await button('Cancel order').click()
    await dialog.getByLabel('Reason').fill('Customer left')
    await dialog.getByRole('button', { name: 'Cancel order' }).click()
    await status('The order was cancelled')
    await page.getByText('Customer left').waitFor()
    assert.equal(await button('Mark ready').count(), 0)

    // Without variants and modifiers the same product sells at its own price, with nothing to choose.
    let setOptions = async (on: boolean) => {
      await page.goto('/settings')
      await page.getByRole('switch', { name: 'Variants and modifiers' }).setChecked(on)
      await button('Save settings').click()
      await status('Settings saved')
    }
    await setOptions(false)
    assert.equal(await page.getByRole('link', { name: 'Modifiers' }).count(), 0)
    await page.goto('/pos')
    await page.getByLabel('Search products by name or SKU').fill(`Latte ${id}`)
    await button(new RegExp(`Latte ${id}`)).click()
    await cart.getByText('$2.50').first().waitFor()
    assert.equal(await button(/^Change options/).count(), 0)
    await button('Checkout').click()
    await page.getByText('Order completed').waitFor()
    await setOptions(true)
    await page.getByRole('link', { name: 'Modifiers' }).waitFor()

    // Only one order exists for this sale.
    await page.goto(`/orders?query=${order!.order_number}`)
    await page.getByText('Showing 1 to 1 of 1').waitFor()

    assert.deepEqual(problems, [])
  })
})
