import { getContext } from 'remix/middleware/async-context'
import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import type {
  CurrentUser,
  Customer,
  CustomerInput,
  OrderSummary,
  Page,
  ShopSettings,
} from '../../api/types.ts'
import { ApiKey, can, requirePermission, UserKey } from '../../middleware/app.ts'
import { forgetFilters, listParams } from '../../middleware/filters.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import {
  DeleteButton,
  Dialog,
  EditButton,
  EmptyRow,
  Field,
  Filters,
  Form,
  FormActions,
  isFromList,
  NewButton,
  Pagination,
  readOptional,
  readPage,
  readText,
  submitForm,
  Thumb,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { firstRow, readPageSize } from '../../ui/pages.ts'
import { userTimeZone } from '../../ui/dates.ts'
import { OrderTable } from '../orders/table.tsx'

export default createController(routes.customers, {
  actions: {
    index: (context) => renderList(context),
    async create(context) {
      requirePermission(context, 'customers.manage')
      let state = await submitForm('new', context.formData, () =>
        context.get(ApiKey).customers.create(readCustomer(context.formData)),
      )
      if (state) return renderList(context, state)
      forgetFilters(routes.customers.index.href())
      context.session.flash('success', 'Customer created.')
      return redirect(routes.customers.index.href(), 303)
    },
    show: (context) => renderCustomer(context, context.params.customerId),
    async update(context) {
      requirePermission(context, 'customers.manage')
      let { customerId } = context.params
      let fromList = isFromList(context.formData)
      let state = await submitForm(customerId, context.formData, () =>
        context.get(ApiKey).customers.update(customerId, readCustomer(context.formData)),
      )
      if (state) {
        return fromList ? renderList(context, state) : renderCustomer(context, customerId, state)
      }
      context.session.flash('success', 'Customer saved.')
      return redirect(
        fromList ? routes.customers.index.href() : routes.customers.show.href({ customerId }),
        303,
      )
    },
    async delete(context) {
      requirePermission(context, 'customers.manage')
      await context.get(ApiKey).customers.delete(context.params.customerId)
      context.session.flash('success', 'Customer deleted.')
      return redirect(routes.customers.index.href(), 303)
    },
  },
})

async function renderList(context: AppContext, state?: FormState) {
  requirePermission(context, 'customers.view')
  let params = listParams(routes.customers.index.href())
  let query = params.get('query')?.trim() ?? ''
  let customers = await context
    .get(ApiKey)
    .customers.list({ query, page: readPage(params), page_size: readPageSize(params) })
  return context.render(
    <CustomerListPage
      customers={customers}
      query={query}
      user={context.get(UserKey)}
      state={state}
    />,
    { status: state?.error.status ?? 200 },
  )
}

async function renderCustomer(context: AppContext, customerId: string, state?: FormState) {
  requirePermission(context, 'customers.view')
  let api = context.get(ApiKey)
  let user = context.get(UserKey)
  let orderParams = listParams(routes.customers.show.href({ customerId }))
  let [customer, orders, shop] = await Promise.all([
    api.customers.get(customerId),
    can(user, 'orders.view')
      ? api.customers.orders(customerId, {
          page: readPage(orderParams),
          page_size: readPageSize(orderParams),
        })
      : null,
    api.settings.get(),
  ])
  return context.render(
    <CustomerPage customer={customer} orders={orders} shop={shop} user={user} state={state} />,
    { status: state?.error.status ?? 200 },
  )
}

function readCustomer(form: FormData): CustomerInput {
  return {
    name: readText(form, 'name'),
    phone: readOptional(form, 'phone'),
    email: readOptional(form, 'email'),
    notes: readOptional(form, 'notes'),
  }
}

const DELETE_NOTE = 'Past orders keep the name.'

function CustomerListPage(
  handle: Handle<{
    customers: Page<Customer>
    query: string
    user: CurrentUser
    state?: FormState
  }>,
) {
  return () => {
    let { customers, query, user, state } = handle.props
    let manage = can(user, 'customers.manage')
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout
        title="Customers"
        actions={manage && <NewButton dialog="new-customer" label="New customer" />}
      >
        {manage && (
          <Dialog id="new-customer" title="New customer" open={state?.id === 'new'}>
            <CustomerForm action={routes.customers.create.href()} state={stateOf('new')} />
          </Dialog>
        )}
        <Filters action={routes.customers.index.href()}>
          <Field label="Name or phone" name="query" type="search" value={query} />
        </Filters>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th class="max-sm:hidden">#</th>
                <th>Customer</th>
                <th>Phone</th>
                <th class="max-md:hidden">Email</th>
                {manage && (
                  <th>
                    <span class="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {customers.items.length === 0 && <EmptyRow>No customers found.</EmptyRow>}
              {customers.items.map((customer, index) => {
                let href = routes.customers.show.href({ customerId: customer.id })
                let none = <span class="text-ink-500">None</span>
                return (
                  <tr key={customer.id}>
                    <td class="text-ink-600 tabular-nums max-sm:hidden">{firstRow(customers) + index}</td>
                    <td>
                      <a
                        class="flex items-center gap-3 font-semibold hover:text-brand-700 hover:underline"
                        href={href}
                      >
                        <Thumb round name={customer.name} />
                        {customer.name}
                      </a>
                    </td>
                    <td class="whitespace-nowrap">{customer.phone ?? none}</td>
                    <td class="max-md:hidden">{customer.email ?? none}</td>
                    {manage && (
                      <td class="w-0 pl-0">
                        <div class="row-actions">
                          <EditButton name={customer.name} dialog={`edit-${customer.id}`} />
                          <DeleteButton
                            icon
                            action={routes.customers.delete.href({ customerId: customer.id })}
                            name={customer.name}
                            note={DELETE_NOTE}
                          />
                        </div>
                        <Dialog
                          id={`edit-${customer.id}`}
                          title={`Edit ${customer.name}`}
                          open={state?.id === customer.id}
                        >
                          <CustomerForm
                            fromList
                            action={routes.customers.update.href({ customerId: customer.id })}
                            customer={customer}
                            state={stateOf(customer.id)}
                          />
                        </Dialog>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination {...customers} action={routes.customers.index.href()} />
      </Layout>
    )
  }
}

function CustomerPage(
  handle: Handle<{
    customer: Customer
    orders: Page<OrderSummary> | null
    shop: ShopSettings
    user: CurrentUser
    state?: FormState
  }>,
) {
  return () => {
    let { customer, orders, shop, user, state } = handle.props
    let params = { customerId: customer.id }
    return (
      <Layout
        title={customer.name}
        actions={
          can(user, 'customers.manage') && (
            <DeleteButton
              action={routes.customers.delete.href(params)}
              name={customer.name}
              note={DELETE_NOTE}
            />
          )
        }
      >
        <section class="card mb-6 max-w-xl">
          {can(user, 'customers.manage') ? (
            <CustomerForm
              action={routes.customers.update.href(params)}
              customer={customer}
              state={state}
            />
          ) : (
            <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt>Phone</dt>
              <dd>{customer.phone ?? 'None'}</dd>
              <dt>Email</dt>
              <dd>{customer.email ?? 'None'}</dd>
              <dt>Notes</dt>
              <dd>{customer.notes ?? 'None'}</dd>
            </dl>
          )}
        </section>
        {orders && (
          <section>
            <h2 class="mb-3">Orders</h2>
            <OrderTable
              orders={orders.items}
              shop={shop}
              timeZone={userTimeZone(getContext().headers, shop.timezone)}
              empty="No orders yet."
              firstRow={firstRow(orders)}
            />
            <Pagination {...orders} />
          </section>
        )}
      </Layout>
    )
  }
}

function CustomerForm(
  handle: Handle<{
    action: string
    fromList?: boolean
    customer?: Customer
    state?: FormState
  }>,
) {
  return () => {
    let { action, fromList, customer, state } = handle.props
    return (
      <Form action={action} fromList={fromList} state={state}>
        <Field
          label="Name"
          name="name"
          value={customer?.name}
          state={state}
          required
          maxLength={150}
        />
        <Field
          label="Phone"
          name="phone"
          type="tel"
          value={customer?.phone}
          state={state}
          pattern="\+?[0-9][0-9 \-]{5,28}"
          title="For example 012345678 or +85512345678"
        />
        <Field
          label="Email"
          name="email"
          type="email"
          value={customer?.email}
          state={state}
          maxLength={255}
        />
        <Field label="Notes" name="notes" value={customer?.notes} state={state} multiline />
        <FormActions label="Save customer" />
      </Form>
    )
  }
}
