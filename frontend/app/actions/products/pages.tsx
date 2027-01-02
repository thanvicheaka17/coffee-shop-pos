import type { Handle } from 'remix/component'
import { getContext } from 'remix/middleware/async-context'
import { getCsrfToken } from 'remix/middleware/csrf'

import type {
  Category,
  Currency,
  ModifierGroup,
  Page,
  Product,
  ProductModifierGroup,
  ShopSettings,
  Variant,
} from '../../api/types.ts'
import { routes } from '../../routes.ts'
import {
  ActiveBadge,
  ActiveSwitch,
  DeleteButton,
  Dialog,
  EditButton,
  EmptyRow,
  Field,
  Filters,
  Form,
  FormActions,
  NewButton,
  Pagination,
  Select,
  Thumb,
  Time,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { PriceFields } from '../../ui/prices.tsx'
import { firstRow } from '../../ui/pages.ts'
import { formatMoney, priceIn } from '../../ui/public/money.ts'
import { PhotoField } from './public/photo-field.tsx'

const byName = (items: Category[]) => items.map(({ id, name }) => ({ value: id, label: name }))

const DELETE_NOTE = 'Its variants and prices are deleted too.'

export function ProductListPage(
  handle: Handle<{
    products: Page<Product>
    categories: Category[] | null
    shop: ShopSettings
    timeZone: string
    params: URLSearchParams
    state?: FormState
  }>,
) {
  return () => {
    let { products, categories, shop, timeZone, params, state } = handle.props
    let price = (product: Product, currency: Currency) => {
      let amount = priceIn(product.prices, currency)
      return amount === null ? (
        <span class="font-normal text-red-700">
          No {currency}
          <span class="max-sm:hidden"> price</span>
        </span>
      ) : (
        formatMoney(amount, currency, shop.currency_display)
      )
    }
    return (
      <Layout
        title="Products"
        actions={categories && <NewButton dialog="new-product" label="New product" />}
      >
        {categories && (
          <Dialog id="new-product" title="New product" open={state?.id === 'new'}>
            <ProductForm
              action={routes.products.create.href()}
              categories={categories}
              currencies={shop.supported_currencies}
              khrRate={shop.khr_rate}
              state={state?.id === 'new' ? state : undefined}
            />
          </Dialog>
        )}
        <Filters action={routes.products.index.href()}>
          <Field label="Name or SKU" name="query" type="search" value={params.get('query')} />
          <Select
            label="Category"
            name="category_id"
            value={params.get('category_id')}
            options={[{ value: '', label: 'All' }, ...byName(categories ?? [])]}
          />
          <Select
            label="Status"
            name="is_active"
            value={params.get('is_active')}
            options={[
              { value: '', label: 'All' },
              { value: 'true', label: 'Active' },
              { value: 'false', label: 'Inactive' },
            ]}
          />
        </Filters>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th class="max-sm:hidden">#</th>
                <th>Product</th>
                <th class="max-md:hidden">Category</th>
                <th class="text-right">Price</th>
                <th class="max-sm:hidden">Status</th>
                <th class="max-xl:hidden">Created</th>
                <th>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {products.items.length === 0 && <EmptyRow>No products found.</EmptyRow>}
              {products.items.map((product, index) => {
                let href = routes.products.edit.href({ productId: product.id })
                return (
                  <tr key={product.id}>
                    <td class="text-ink-600 tabular-nums max-sm:hidden">{firstRow(products) + index}</td>
                    <td>
                      <div class="flex items-center gap-3 sm:min-w-40">
                        <Thumb name={product.name} src={product.image_url} />
                        <div class="min-w-0">
                          <a class="font-semibold hover:text-brand-700 hover:underline" href={href}>
                            {product.name}
                          </a>
                          <p class="text-[0.8125rem] text-ink-600">
                            <span class="max-md:hidden">{product.sku}</span>
                            <span class="md:hidden">{product.category.name}</span>
                            {!product.is_active ? (
                              <span class="sm:hidden"> (inactive)</span>
                            ) : (
                              !product.category.is_active && (
                                <span class="text-red-700 sm:hidden"> (category inactive)</span>
                              )
                            )}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td class="max-md:hidden">{product.category.name}</td>
                    <td class="text-right whitespace-nowrap tabular-nums">
                      <p class="font-semibold">{price(product, 'USD')}</p>
                      <p class="text-[0.8125rem] text-ink-600">{price(product, 'KHR')}</p>
                    </td>
                    <td class="max-sm:hidden">
                      <ActiveBadge active={product.is_active} />
                      {product.is_active && !product.category.is_active && (
                        <p class="mt-1 text-[0.8125rem] text-red-700">
                          Not in the POS: its category is inactive
                        </p>
                      )}
                    </td>
                    <td class="whitespace-nowrap max-xl:hidden">
                      <Time iso={product.created_at} timeZone={timeZone} />
                    </td>
                    <td class="w-0 pl-0">
                      <div class="row-actions">
                        {categories && (
                          <EditButton name={product.name} dialog={`edit-${product.id}`} />
                        )}
                        <DeleteButton
                          icon
                          action={routes.products.delete.href({ productId: product.id })}
                          name={product.name}
                          note={DELETE_NOTE}
                        />
                      </div>
                      {categories && (
                        <Dialog
                          id={`edit-${product.id}`}
                          title={`Edit ${product.name}`}
                          open={state?.id === product.id}
                        >
                          {shop.product_options && (
                            <a class="btn mb-4 w-full" href={href}>
                              Variants and modifiers
                            </a>
                          )}
                          <ProductForm
                            fromList
                            action={routes.products.update.href({ productId: product.id })}
                            product={product}
                            categories={categories}
                            currencies={shop.supported_currencies}
                            khrRate={shop.khr_rate}
                            state={state?.id === product.id ? state : undefined}
                          />
                        </Dialog>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination {...products} action={routes.products.index.href()} />
      </Layout>
    )
  }
}

export function ProductEditPage(
  handle: Handle<{
    product: Product
    categories: Category[]
    currencies: Currency[]
    khrRate: number
    variants: Variant[] | null
    assigned: ProductModifierGroup[] | null
    groups: ModifierGroup[]
    state?: FormState
  }>,
) {
  return () => {
    let { product, categories, currencies, khrRate, variants, assigned, groups, state } =
      handle.props
    let productId = product.id
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout
        title={product.name}
        actions={
          <>
            <a class="btn" href={routes.products.index.href()}>
              All products
            </a>
            <DeleteButton
              action={routes.products.delete.href({ productId })}
              name={product.name}
              note={DELETE_NOTE}
            />
          </>
        }
      >
        <div class="grid items-start gap-6 xl:grid-cols-2">
          <section class="card">
            <ProductForm
              action={routes.products.update.href({ productId })}
              product={product}
              categories={categories}
              currencies={currencies}
              khrRate={khrRate}
              state={stateOf('product')}
            />
          </section>
          <div class="grid gap-6">
            {variants && (
              <section class="card">
                <div class="flex items-center justify-between gap-3">
                  <h2>Variants</h2>
                  <NewButton quiet dialog="new-variant" label="Add variant" />
                </div>
                <Dialog id="new-variant" title="Add variant" open={state?.id === 'new-variant'}>
                  <VariantForm
                    khrRate={khrRate}
                    action={routes.products.createVariant.href({ productId })}
                    state={stateOf('new-variant')}
                  />
                </Dialog>
                {variants.length === 0 && (
                  <p class="mt-2 text-sm text-ink-600">
                    No variants yet. Add one for each size, for example Large.
                  </p>
                )}
                <ul class="mt-2 divide-y divide-ink-100">
                  {variants.map((variant) => (
                    <li key={variant.id} class="flex items-center gap-3 py-2 text-sm">
                      <span class="flex-1 font-semibold">{variant.name}</span>
                      <ActiveBadge active={variant.is_active} />
                      <EditButton name={variant.name} dialog={`edit-${variant.id}`} />
                      <Dialog
                        id={`edit-${variant.id}`}
                        title={`Edit ${variant.name}`}
                        open={state?.id === variant.id}
                      >
                        <VariantForm
                          khrRate={khrRate}
                          action={routes.products.updateVariant.href({
                            productId,
                            variantId: variant.id,
                          })}
                          variant={variant}
                          state={stateOf(variant.id)}
                        />
                      </Dialog>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {assigned && (
              <section class="card">
                <h2 class="mb-1">Modifier groups</h2>
                <p class="mb-3 text-sm text-ink-600">
                  Number the groups in display order. Leave a group blank if this product does not
                  use it.
                </p>
                {groups.length === 0 ? (
                  <a class="link" href={routes.modifiers.index.href()}>
                    Create a modifier group first
                  </a>
                ) : (
                  <Form
                    action={routes.products.modifierGroups.href({ productId })}
                    state={stateOf('groups')}
                  >
                    {groups.map((group) => {
                      let index = assigned.findIndex((item) => item.id === group.id)
                      return (
                        <Field
                          key={group.id}
                          label={group.is_active ? group.name : `${group.name} (inactive)`}
                          name={`group_${group.id}`}
                          type="number"
                          min={1}
                          value={index < 0 ? '' : index + 1}
                          state={stateOf('groups')}
                        />
                      )
                    })}
                    <FormActions label="Save groups" />
                  </Form>
                )}
              </section>
            )}
          </div>
        </div>
      </Layout>
    )
  }
}

function ProductForm(
  handle: Handle<{
    action: string
    fromList?: boolean
    product?: Product
    categories: Category[]
    /** The ones the shop accepts. They all need a price. */
    currencies: Currency[]
    khrRate: number
    state?: FormState
  }>,
) {
  return () => {
    let { action, fromList, product, categories, currencies, khrRate, state } = handle.props
    return (
      <Form action={action} fromList={fromList} state={state}>
        <PhotoField
          csrf={getCsrfToken(getContext())}
          value={state?.values.image_url ?? product?.image_url ?? ''}
          error={state?.error.fieldErrors.image_url}
        />
        <Field
          label="Name"
          name="name"
          value={product?.name}
          state={state}
          required
          maxLength={200}
        />
        {/* entry.ts fills it in while the name is typed. */}
        <Field
          label="SKU"
          placeholder="Made from the name"
          name="sku"
          value={product?.sku}
          state={state}
          maxLength={100}
        />
        <Select
          label="Category"
          name="category_id"
          value={product?.category.id}
          state={state}
          required
          options={[{ value: '', label: 'Choose a category' }, ...byName(categories)]}
        />
        <Field
          label="Description"
          name="description"
          value={product?.description}
          state={state}
          multiline
        />
        <div class="grid gap-4 sm:grid-cols-2">
          <PriceFields
            khrRate={khrRate}
            prices={product?.prices ?? []}
            required={currencies}
            state={state}
          />
        </div>
        <ActiveSwitch
          hint="Shown in the POS and can be sold"
          checked={product?.is_active ?? true}
          state={state}
        />
        <FormActions label="Save product" />
      </Form>
    )
  }
}

function VariantForm(
  handle: Handle<{ action: string; khrRate: number; variant?: Variant; state?: FormState }>,
) {
  return () => {
    let { action, khrRate, variant, state } = handle.props
    return (
      <Form action={action} state={state} class="grid gap-4 sm:grid-cols-3">
        <Field
          label="Variant name"
          name="name"
          value={variant?.name}
          state={state}
          required
          maxLength={100}
        />
        <PriceFields khrRate={khrRate} prices={variant?.prices ?? []} state={state} />
        <ActiveSwitch
          hint="Can be chosen in the POS"
          checked={variant?.is_active ?? true}
          state={state}
        />
        <FormActions label="Save variant" />
      </Form>
    )
  }
}
