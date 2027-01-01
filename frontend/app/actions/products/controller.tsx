import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import type { Permission, Price, Product, ProductInput } from '../../api/types.ts'
import { ApiKey, can, requirePermission, ShopKey, UserKey } from '../../middleware/app.ts'
import { CLEAR, listParams } from '../../middleware/filters.ts'
import type { AppContext } from '../../router.ts'
import { savePhoto } from '../../photos.ts'
import { routes } from '../../routes.ts'
import {
  isFromList,
  readOptional,
  readPage,
  readText,
  submitForm,
  type FormState,
} from '../../ui/components.tsx'
import { toSku } from '../../ui/public/sku.ts'
import { userTimeZone } from '../../ui/dates.ts'
import { readPageSize } from '../../ui/pages.ts'
import { readPrices } from '../../ui/prices.tsx'
import { ProductEditPage, ProductListPage } from './pages.tsx'

export default createController(routes.products, {
  actions: {
    index: (context) => renderList(context),

    async create(context) {
      requirePermission(context, 'products.manage')
      let form = context.formData
      let api = context.get(ApiKey)
      let product: Product | undefined
      let prices: Price[] = []
      let state = await submitForm('new', form, async () => {
        let data = readProduct(form)
        prices = readPrices(form, (await api.settings.get()).supported_currencies)
        // Left out, the API makes a SKU from the name.
        if (!data.sku) delete data.sku
        try {
          product = await api.products.create(data)
        } catch (error) {
          // Another product has the suggested SKU. Without one, the API makes it unique.
          let taken = error instanceof ApiError && error.status === 409
          if (!taken || data.sku !== toSku(data.name)) throw error
          delete data.sku
          product = await api.products.create(data)
        }
      })
      if (state || !product) return renderList(context, state)

      let hasOptions = context.get(ShopKey).product_options
      let href = hasOptions
        ? routes.products.edit.href({ productId: product.id })
        : routes.products.index.href() + CLEAR
      try {
        await api.products.setPrices(product.id, prices)
        context.session.flash(
          'success',
          hasOptions
            ? 'Product created. You can add its variants and modifiers here.'
            : 'Product created.',
        )
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        // The product exists now, so creating it again would be wrong.
        context.session.flash(
          'error',
          `The product was created, but its prices were not saved. ${error.message}`,
        )
      }
      return redirect(href, 303)
    },

    async uploadPhoto(context) {
      requirePermission(context, 'products.manage')
      return Response.json({ url: await savePhoto(context.request) }, { status: 201 })
    },

    edit: (context) => renderEdit(context, context.params.productId),

    async update(context) {
      requirePermission(context, 'products.manage')
      let { productId } = context.params
      let form = context.formData
      let { products, settings } = context.get(ApiKey)
      let fromList = isFromList(form)
      let state = await submitForm(fromList ? productId : 'product', form, async () => {
        let data = readProduct(form)
        let prices = readPrices(form, (await settings.get()).supported_currencies)
        await products.setPrices(productId, prices)
        await products.update(productId, data)
      })
      if (!fromList) return finish(context, productId, 'Product saved.', state)
      if (state) return renderList(context, state)
      context.session.flash('success', 'Product saved.')
      return redirect(routes.products.index.href(), 303)
    },

    async delete(context) {
      requirePermission(context, 'products.manage')
      let failed = await submitForm('delete', context.formData, () =>
        context.get(ApiKey).products.delete(context.params.productId),
      )
      if (failed) context.session.flash('error', failed.error.message)
      else context.session.flash('success', 'Product deleted.')
      return redirect(routes.products.index.href(), 303)
    },

    async modifierGroups(context) {
      requirePermission(context, 'products.manage', 'modifiers.manage')
      let { productId } = context.params
      let form = context.formData
      // Each group has a position. Blank means it is not used for this product.
      let positions: { id: string; position: number }[] = []
      for (let [name, value] of form) {
        if (!name.startsWith('group_') || typeof value !== 'string' || !value.trim()) continue
        positions.push({ id: name.slice('group_'.length), position: Number(value) })
      }
      positions.sort((a, b) => a.position - b.position)
      let state = await submitForm('groups', form, () =>
        context.get(ApiKey).products.setModifierGroups(
          productId,
          positions.map((group) => group.id),
        ),
      )
      return finish(context, productId, 'Modifier groups saved.', state)
    },

    async createVariant(context) {
      requirePermission(context, 'variants.manage')
      let { productId } = context.params
      let form = context.formData
      let api = context.get(ApiKey)
      let created = false
      let state = await submitForm('new-variant', form, async () => {
        let prices = readPrices(form)
        let variant = await api.products.createVariant(productId, readVariant(form))
        created = true
        await api.variants.setPrices(variant.id, prices)
      })
      if (state && created) {
        context.session.flash(
          'error',
          `The variant was created, but its prices were not saved. ${state.error.message}`,
        )
        return redirect(routes.products.edit.href({ productId }), 303)
      }
      return finish(context, productId, 'Variant created.', state)
    },

    async updateVariant(context) {
      requirePermission(context, 'variants.manage')
      let { productId, variantId } = context.params
      let form = context.formData
      let { variants } = context.get(ApiKey)
      let state = await submitForm(variantId, form, async () => {
        await variants.setPrices(variantId, readPrices(form))
        await variants.update(variantId, readVariant(form))
      })
      return finish(context, productId, 'Variant saved.', state)
    },
  },
})

function finish(context: AppContext, productId: string, message: string, state?: FormState) {
  if (state) return renderEdit(context, productId, state)
  context.session.flash('success', message)
  return redirect(routes.products.edit.href({ productId }), 303)
}

async function renderList(context: AppContext, state?: FormState) {
  requirePermission(context, 'products.manage')
  let api = context.get(ApiKey)
  let params = listParams(routes.products.index.href())
  let [products, categories, shop] = await Promise.all([
    api.products.list({
      query: params.get('query')?.trim(),
      category_id: params.get('category_id'),
      is_active: params.get('is_active'),
      sort: 'newest',
      page: readPage(params),
      page_size: readPageSize(params),
    }),
    // Without this permission the products can be seen, but not filtered or added.
    can(context.get(UserKey), 'categories.view') ? api.categories.all() : null,
    api.settings.get(),
  ])
  return context.render(
    <ProductListPage
      products={products}
      categories={categories}
      shop={shop}
      timeZone={userTimeZone(context.headers, shop.timezone)}
      params={params}
      state={state}
    />,
    { status: state?.error.status ?? 200 },
  )
}

async function renderEdit(context: AppContext, productId: string, state?: FormState) {
  requirePermission(context, 'products.manage', 'categories.view')
  let api = context.get(ApiKey)
  let user = context.get(UserKey)
  let shop = context.get(ShopKey)
  let sees = (permission: Permission) => shop.product_options && can(user, permission)
  let [product, categories, variants, assigned, groups] = await Promise.all([
    api.products.get(productId),
    api.categories.all(),
    sees('variants.manage') ? api.products.variants(productId) : null,
    sees('modifiers.manage') ? api.products.modifiers(productId) : null,
    sees('modifiers.manage') ? api.modifierGroups.all() : [],
  ])
  return context.render(
    <ProductEditPage
      product={product}
      categories={categories}
      currencies={shop.supported_currencies}
      khrRate={shop.khr_rate}
      variants={variants}
      assigned={assigned}
      groups={groups}
      state={state}
    />,
    { status: state?.error.status ?? 200 },
  )
}

function readProduct(form: FormData): ProductInput {
  let image = readOptional(form, 'image_url')
  if (image && !/^(https?:\/\/|\/(?!\/))/.test(image)) {
    let message = 'The photo has an unknown address. Choose it again.'
    throw new ApiError(422, message, { image_url: message })
  }
  return {
    name: readText(form, 'name'),
    sku: readOptional(form, 'sku'),
    category_id: readText(form, 'category_id'),
    description: readOptional(form, 'description'),
    image_url: image,
    is_active: form.has('is_active'),
  }
}

function readVariant(form: FormData) {
  return { name: readText(form, 'name'), is_active: form.has('is_active') }
}
