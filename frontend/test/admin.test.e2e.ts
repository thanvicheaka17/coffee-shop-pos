import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { openApp, PASSWORD, USERNAME } from './e2e.ts'

const id = Date.now().toString(36)

describe('administration', () => {
  it('opens every page, manages a customer and logs out', async (t) => {
    let { page, problems, button, dialog, status } = await openApp(t)
    await page.goto('/login')
    await page.getByLabel('Username').fill(USERNAME)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await button('Sign in').click()
    await page.getByRole('heading', { name: 'Dashboard' }).waitFor()

    // The sidebar is always there, except in the POS and on small screens. There it is closed
    // until opened, and closes again on the next page.
    let menu = page.getByRole('navigation', { name: 'Main' })
    assert.ok(await menu.isVisible())
    await menu.getByRole('link', { name: 'POS' }).click()
    await page.getByLabel('Search products by name or SKU').waitFor()
    assert.ok(!(await menu.isVisible()))
    assert.equal(await page.getByRole('banner').count(), 0)
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    let locked = await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)
    assert.equal(locked, 'hidden')
    await menu.getByRole('link', { name: 'Customers' }).click()
    await page.getByRole('heading', { name: 'Customers' }).waitFor()
    assert.ok(await menu.isVisible())
    let size = page.viewportSize()!
    await page.setViewportSize({ width: 390, height: 800 })
    await menu.waitFor({ state: 'hidden' })
    await page.setViewportSize(size)

    // The remaining pages load with real data.
    for (let path of ['/', '/customers', '/users', '/roles', '/settings']) {
      let response = await page.goto(path)
      assert.equal(response?.status(), 200)
    }

    // Pages of a list keep the filters.
    await page.goto('/products?is_active=true')
    let pages = page.getByRole('navigation', { name: 'Pages' })
    assert.equal(await pages.getByRole('link', { name: 'Previous' }).count(), 0)
    await pages.getByRole('link', { name: 'Page 2' }).click()
    await pages.getByText(/^Showing 11 to/).waitFor()
    let atList = (path: string) =>
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, path)
    atList('/products')
    // A refresh starts at page 1 again, with the same filters.
    await page.reload()
    await pages.getByText(/^Showing 1 to 10/).waitFor()
    assert.equal(await page.getByLabel('Status').first().inputValue(), 'true')
    atList('/products')
    await pages.getByRole('link', { name: 'Next' }).click()
    await pages.getByText(/^Showing 11 to/).waitFor()
    await pages.getByRole('link', { name: 'Previous' }).click()
    await pages.getByText(/^Showing 1 to 10/).waitFor()
    await pages.getByRole('link', { name: 'Next' }).click()
    await pages.getByText(/^Showing 11 to/).waitFor()
    await menu.getByRole('link', { name: 'Products' }).click()
    await pages.getByText(/^Showing 1 to 10/).waitFor()
    atList('/products')
    assert.equal(await page.getByLabel('Status').first().inputValue(), '')

    // Without results, every list keeps its table and header.
    for (let path of ['products', 'categories', 'modifiers', 'customers', 'users', 'orders']) {
      await page.goto(`/${path}?query=nothing-has-this-name`)
      await page
        .getByRole('table')
        .getByText(/^No .* found\.$/)
        .waitFor()
      assert.ok((await page.getByRole('columnheader').count()) > 2)
      await page.getByRole('link', { name: 'Clear' }).click()
      await page.getByRole('link', { name: 'Clear' }).waitFor({ state: 'detached' })
    }

    // Customer: a cancelled form starts fresh, and deleting asks first.
    let confirm = page.getByRole('alertdialog')
    await page.goto('/customers')
    await button('New customer').click()
    await dialog.getByLabel('Name *').fill('Nobody')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await button('New customer').click()
    assert.equal(await dialog.getByLabel('Name *').inputValue(), '')
    assert.ok(await dialog.getByLabel('Name *').evaluate((node) => node === document.activeElement))
    await dialog.getByLabel('Name *').fill(`Sok ${id}`)
    await dialog.getByLabel('Phone').fill('012345678')
    await button('Save customer').click()
    await status('Customer created')
    await page.goto(`/customers?query=${id}`)

    // Edit in the list. A click outside closes the pop-up, letting go of a selection there does not.
    await button(`Edit Sok ${id}`).click()
    await dialog.getByLabel('Phone').fill('099999999')
    let box = (await dialog.getByLabel('Phone').boundingBox())!
    await page.mouse.move(box.x + 20, box.y + 10)
    await page.mouse.down()
    await page.mouse.move(5, 300)
    await page.mouse.up()
    assert.ok(await dialog.isVisible())
    await page.mouse.click(5, 500)
    await dialog.waitFor({ state: 'hidden' })
    await button(`Edit Sok ${id}`).click()
    assert.equal(await dialog.getByLabel('Phone').inputValue(), '012345678')
    await dialog.getByLabel('Phone').fill('011222333')
    await button('Save customer').click()
    await status('Customer saved')
    await page.getByRole('cell', { name: '011222333' }).waitFor()
    atList('/customers')
    assert.equal(await page.getByLabel('Name or phone').inputValue(), id)

    await button(`Delete Sok ${id}`).click()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await confirm.waitFor({ state: 'hidden' })
    await button(`Delete Sok ${id}`).click()
    await confirm.getByRole('button', { name: 'Delete' }).click()
    await status('Customer deleted')
    atList('/customers')

    // User: create a cashier, then edit it from the list. A taken name keeps the pop-up open.
    await page.goto('/users')
    let addUser = async () => {
      await button('New user').click()
      await dialog.getByLabel('Username *').fill(`cashier-${id}`)
      await dialog.getByRole('combobox').selectOption({ label: 'Cashier' })
      await dialog.getByLabel('Password *').fill('cashier-password')
      await button('Save user').click()
    }
    await addUser()
    await status('User created')
    await addUser()
    await dialog.getByRole('alert').waitFor()
    assert.equal(await dialog.getByLabel('Username *').inputValue(), `cashier-${id}`)
    await page.goto(`/users?query=${id}`)
    await button(`Edit cashier-${id}`).click()
    await dialog.getByLabel('Email').fill(`bopha-${id}@example.com`)
    await button('Save user').click()
    await status('User saved')
    await page.getByRole('cell', { name: `cashier-${id}` }).waitFor()
    atList('/users')

    // Role: create, edit, delete.
    await page.goto('/roles')
    await page.getByRole('link', { name: 'New role' }).click()
    await page.getByLabel('Name *').fill(`Lead ${id}`)
    await page.getByLabel(/^Slug/).fill(`lead-${id}`)
    await page.getByRole('group', { name: 'Sales' }).getByLabel('Cancel orders').check()
    await button('Save role').click()
    await status('Role created')
    await page.getByRole('link', { name: `Edit Lead ${id}` }).click()
    let sales = page.getByRole('group', { name: 'Sales' })
    assert.ok(await sales.getByLabel('Cancel orders').isChecked())
    await sales.getByLabel('Open the order list').check()
    await button('Save role').click()
    await status('Role saved')
    await page
      .getByRole('row', { name: `Lead ${id}` })
      .getByText('2 of')
      .waitFor()
    await button(`Delete Lead ${id}`).click()
    await confirm.getByRole('button', { name: 'Delete' }).click()
    await status('Role deleted')

    // A category with products is refused. Without them it can be deleted.
    let remove = async (path: string, name: string, message: string) => {
      await page.goto(path)
      await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click()
      await confirm.getByRole('button', { name: 'Delete' }).click()
      await page.getByText(message).waitFor()
    }
    await page.goto('/categories')
    await button('New category').click()
    await dialog.getByLabel('Name *').fill(`Juice ${id}`)
    await button('Save category').click()
    await status('Category created')
    await button(`Edit Juice ${id}`).click()
    await dialog.getByLabel('Description').fill('Fresh')
    await button('Save category').click()
    await status('Category saved')
    await page.goto('/products')
    await button('New product').click()
    // The SKU follows the name, until it is changed by hand.
    let sku = dialog.getByLabel('SKU')
    await dialog.getByLabel('Name *').pressSequentially('Or')
    assert.equal(await sku.inputValue(), 'or')
    await sku.fill('mine')
    await dialog.getByLabel('Name *').fill('Orange')
    assert.equal(await sku.inputValue(), 'mine')
    await sku.fill('')
    await dialog.getByLabel('Name *').fill(`Orange ${id}`)
    assert.equal(await sku.inputValue(), `orange-${id}`)

    // A dropped photo is uploaded. Another file is refused.
    let drop = async (type: string) => {
      let dataTransfer = await page.evaluateHandle(async (type) => {
        let canvas = document.createElement('canvas')
        canvas.width = 2400
        canvas.height = 1200
        canvas.getContext('2d')!.fillRect(0, 0, 900, 900)
        let photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
        let data = new DataTransfer()
        data.items.add(
          new File([type === 'photo' ? photo! : 'text'], 'file', { type: 'image/png' }),
        )
        return data
      }, type)
      await dialog.getByText('or drag one here').dispatchEvent('drop', { dataTransfer })
    }
    await drop('text')
    await dialog.getByText('cannot be opened as a photo').waitFor()
    await drop('photo')
    await dialog.getByText('Replace the photo').waitFor()
    await dialog.getByRole('combobox').selectOption({ label: `Juice ${id}` })
    // Prices: both are needed, above 0, and riel without decimals.
    await button('Save product').click()
    await dialog.getByText('Enter the USD price.').waitFor()
    await dialog.getByText('Enter the KHR price.').waitFor()
    await dialog.getByLabel(/USD/).fill('0')
    await dialog.getByText('must be more than 0').waitFor()
    await dialog.getByLabel(/USD/).fill('2')
    assert.equal(await dialog.getByText('must be more than 0').count(), 0)
    await dialog.getByLabel(/KHR/).fill('2.50')
    await dialog.getByLabel(/KHR/).blur()
    await dialog.getByText('Use whole riel').waitFor()
    await button('Save product').click()
    await dialog.getByText('Use whole riel').waitFor()
    // KHR follows USD until it is changed by hand.
    let khr = dialog.getByLabel(/KHR/)
    await dialog.getByLabel(/USD/).fill('3')
    assert.equal(await khr.inputValue(), '2.50')
    await khr.fill('')
    await dialog.getByLabel(/USD/).fill('2')
    assert.equal(await khr.inputValue(), '8000')
    await button('Save product').click()
    await status('Product created')
    await remove('/categories', `Juice ${id}`, 'still has products')

    // Product: a refused edit keeps the pop-up open over the same list.
    await page.goto(`/products?query=${id}`)
    let photo = page
      .getByRole('row', { name: `Orange ${id}` })
      .locator('td img')
      .first()
    let [src, width] = await photo.evaluate(async (image: HTMLImageElement) => {
      await image.decode()
      return [image.getAttribute('src'), image.naturalWidth]
    })
    assert.match(String(src), /^\/product-photos\/\w+\.webp$/)
    assert.equal(width, 1000)
    await button(`Edit Orange ${id}`).click()
    await dialog.locator('[name=image_url]').evaluate((input: HTMLInputElement) => {
      input.value = 'photo'
    })
    await button('Save product').click()
    await dialog.getByRole('alert').first().waitFor()
    await button('Remove photo').click()
    await dialog.getByLabel(/USD/).fill('2.25')
    await button('Save product').click()
    await status('Product saved')
    await page.getByRole('cell', { name: '$2.25 9,000៛' }).waitFor()

    // A new rate changes existing prices only when asked to.
    let setRate = async (rate: string, update: boolean) => {
      await page.goto('/settings')
      await page.getByLabel('KHR rate').fill(rate)
      if (update) await page.getByLabel('Also update all existing').check()
      await button('Save settings').click()
      await status('Settings saved')
      await page.goto(`/products?query=${id}`)
    }
    await setRate('4110', false)
    await page.getByRole('cell', { name: '$2.25 9,000៛' }).waitFor()
    await setRate('4110', true)
    await page.getByRole('cell', { name: '$2.25 9,200៛' }).waitFor()
    await setRate('4000', true)
    await page.getByRole('cell', { name: '$2.25 9,000៛' }).waitFor()
    atList('/products')
    assert.equal(await page.getByLabel('Name or SKU').inputValue(), id)

    // Modifier group: edit in the list.
    await page.goto('/modifiers')
    await button('Edit Extras').click()
    await dialog.getByLabel('Maximum selections').fill('4')
    await button('Save group').click()
    await status('Modifier group saved')
    await page.getByRole('row', { name: 'Extras' }).getByText('at most 4').waitFor()
    await remove(`/products?query=${id}`, `Orange ${id}`, 'Product deleted')
    await remove('/categories', `Juice ${id}`, 'Category deleted')

    await button('Log out').click()
    await page.waitForURL('**/login')
    await page.goto('/orders')
    await page.waitForURL(/\/login\?next/)
    assert.deepEqual(problems, [])
  })
})
