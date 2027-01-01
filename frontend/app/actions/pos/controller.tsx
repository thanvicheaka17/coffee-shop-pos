import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import type { OrderInput, Permission } from '../../api/types.ts'
import { ApiKey, can, requirePermission, UserKey } from '../../middleware/app.ts'
import { routes } from '../../routes.ts'
import { readPage } from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { getCsrfToken } from 'remix/middleware/csrf'
import { PosScreen } from './public/pos-screen.tsx'

export default createController(routes.pos, {
  actions: {
    async index(context) {
      requirePermission(context, 'orders.create', 'products.view')
      let api = context.get(ApiKey)
      let user = context.get(UserKey)
      let [settings, categories] = await Promise.all([
        api.settings.get(),
        can(user, 'categories.view') ? api.categories.all({ is_active: true }) : [],
      ])
      return context.render(
        <Layout title="POS" wide>
          <PosScreen
            csrf={getCsrfToken(context)}
            storageKey={`pos-cart-${user.id}`}
            settings={{
              default_currency: settings.default_currency,
              supported_currencies: settings.supported_currencies,
              currency_display: settings.currency_display,
              khr_rate: settings.khr_rate,
              khr_rounding_rule: settings.khr_rounding_rule,
            }}
            categories={categories.map(({ id, name }) => ({ id, name }))}
            canFindCustomers={can(user, 'customers.view')}
            canViewOrders={can(user, 'orders.view')}
            canViewReceipts={can(user, 'receipts.view')}
          />
        </Layout>,
      )
    },

    // The endpoints below return JSON to the POS screen. Tokens stay on this server.
    async products(context) {
      requirePermission(context, 'orders.create', 'products.view')
      let params = context.url.searchParams
      let page = await context.get(ApiKey).products.list({
        query: params.get('query')?.trim(),
        category_id: params.get('category_id'),
        is_active: true,
        sort: 'newest',
        page: readPage(params),
        page_size: 40,
      })
      return Response.json({
        // Managers also get active products of inactive categories, which cannot be ordered.
        items: page.items.filter((product) => product.category.is_active),
        hasMore: page.page * page.page_size < page.total,
      })
    },

    async options(context) {
      requirePermission(context, 'orders.create', 'products.view')
      let { products, settings } = context.get(ApiKey)
      let user = context.get(UserKey)
      let { productId } = context.params
      let optionsOff = !(await settings.get()).product_options
      let sees = (permission: Permission) => !optionsOff && can(user, permission)
      let [product, variants, groups] = await Promise.all([
        products.get(productId),
        sees('variants.view') ? products.variants(productId, { is_active: true }) : [],
        sees('modifiers.view') ? products.modifiers(productId, { is_active: true }) : [],
      ])
      if (!product.is_active || !product.category.is_active) {
        throw new ApiError(404, `${product.name} is not available.`)
      }
      return Response.json({ product, variants, groups, optionsOff })
    },

    async customers(context) {
      requirePermission(context, 'orders.create', 'customers.view')
      let page = await context.get(ApiKey).customers.list({
        query: context.url.searchParams.get('query')?.trim(),
        page_size: 20,
      })
      return Response.json(page.items.map(({ id, name, phone }) => ({ id, name, phone })))
    },

    async cart(context) {
      requirePermission(context, 'orders.create')
      return Response.json(
        { cart: await context.get(ApiKey).cart.get() },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    },

    /** Saves the cart in the request, or deletes the saved one when it is null. */
    async saveCart(context) {
      requirePermission(context, 'orders.create')
      let cart: unknown
      try {
        cart = await context.request.json()
      } catch {
        throw new ApiError(400, 'The cart is not valid JSON.')
      }
      let api = context.get(ApiKey).cart
      await (cart === null ? api.delete() : api.save(cart))
      return Response.json({})
    },

    async createOrder(context) {
      requirePermission(context, 'orders.create')
      let key = context.headers.get('Idempotency-Key')
      if (!key) throw new ApiError(400, 'The Idempotency-Key header is missing.')
      let body: OrderInput
      try {
        body = (await context.request.json()) as OrderInput
      } catch {
        throw new ApiError(400, 'The order is not valid JSON.')
      }
      // The API checks every field and calculates all prices itself.
      let order = await context.get(ApiKey).orders.create(body, key)
      return Response.json(
        {
          id: order.id,
          order_number: order.order_number,
          total_amount: order.total_amount,
          currency: order.currency,
        },
        { status: 201 },
      )
    },
  },
})
