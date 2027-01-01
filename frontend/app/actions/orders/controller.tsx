import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import { ApiKey, requirePermission, UserKey } from '../../middleware/app.ts'
import { listParams } from '../../middleware/filters.ts'
import { routes } from '../../routes.ts'
import { readPage, readText, submitForm } from '../../ui/components.tsx'
import { readPageSize } from '../../ui/pages.ts'
import { dateRange, userTimeZone } from '../../ui/dates.ts'
import { ordersXlsx } from './xlsx.ts'
import { OrderListPage, OrderPage, ReceiptPage } from './pages.tsx'

const NEXT_STATUSES = ['preparing', 'ready', 'completed']

export default createController(routes.orders, {
  actions: {
    async index(context) {
      requirePermission(context, 'orders.view')
      let api = context.get(ApiKey)
      let params = listParams(routes.orders.index.href())
      let shop = await api.settings.get()
      let timeZone = userTimeZone(context.headers, shop.timezone)
      let orders = await api.orders.list({
        query: params.get('query')?.trim(),
        status: params.get('status'),
        order_type: params.get('order_type'),
        currency: params.get('currency'),
        cashier_id: params.get('cashier_id'),
        ...dateRange(params, timeZone),
        page: readPage(params),
        page_size: readPageSize(params),
      })
      return context.render(
        <OrderListPage orders={orders} shop={shop} timeZone={timeZone} params={params} />,
      )
    },

    /** All orders of the chosen days, as a file. */
    async export(context) {
      requirePermission(context, 'orders.view')
      let api = context.get(ApiKey)
      let params = context.url.searchParams
      let timeZone = userTimeZone(context.headers, (await api.settings.get()).timezone)
      let { date_from, date_to } = dateRange(params, timeZone)
      if (!date_from || !date_to || date_from >= date_to) {
        context.session.flash('error', 'Choose a From date that is not after the To date.')
        return redirect(routes.orders.index.href(), 303)
      }
      // Orders made during the export would move the others to a next page, so they are left out.
      let now = new Date().toISOString()
      let orders =
        date_from < now
          ? await api.orders.all({ date_from, date_to: date_to < now ? date_to : now })
          : []
      let name = `orders-${params.get('from')}-to-${params.get('to')}.xlsx`
      return new Response(ordersXlsx(orders, timeZone), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${name}"`,
          'Cache-Control': 'no-store',
        },
      })
    },

    async show(context) {
      requirePermission(context, 'orders.view')
      let api = context.get(ApiKey)
      let [order, shop] = await Promise.all([
        api.orders.get(context.params.orderId),
        api.settings.get(),
      ])
      return context.render(
        <OrderPage
          order={order}
          shop={shop}
          timeZone={userTimeZone(context.headers, shop.timezone)}
          user={context.get(UserKey)}
        />,
      )
    },

    async status(context) {
      requirePermission(context, 'orders.update_status')
      let { orderId } = context.params
      let status = readText(context.formData, 'status')
      if (!NEXT_STATUSES.includes(status)) throw new ApiError(400, 'Unknown order status.')
      let failed = await submitForm('status', context.formData, () =>
        context.get(ApiKey).orders.setStatus(orderId, status),
      )
      // Often a 409: a colleague was faster. The reloaded page shows the current status.
      if (failed) context.session.flash('error', failed.error.message)
      else context.session.flash('success', `The order is now ${status}.`)
      return redirect(routes.orders.show.href({ orderId }), 303)
    },

    async cancel(context) {
      requirePermission(context, 'orders.cancel')
      let { orderId } = context.params
      let reason = readText(context.formData, 'reason')
      let failed = await submitForm('cancel', context.formData, () => {
        if (!reason) throw new ApiError(400, 'A reason is required to cancel an order.')
        return context.get(ApiKey).orders.cancel(orderId, reason)
      })
      if (failed) context.session.flash('error', failed.error.message)
      else context.session.flash('success', 'The order was cancelled.')
      return redirect(routes.orders.show.href({ orderId }), 303)
    },

    async receipt(context) {
      requirePermission(context, 'receipts.view')
      let api = context.get(ApiKey)
      let [receipt, shop] = await Promise.all([
        api.orders.receipt(context.params.orderId),
        api.settings.get(),
      ])
      let paper = context.url.searchParams.get('paper')
      return context.render(
        <ReceiptPage
          orderId={context.params.orderId}
          receipt={receipt}
          shop={shop}
          timeZone={userTimeZone(context.headers, shop.timezone)}
          user={context.get(UserKey)}
          paper={paper === '58mm' || paper === '80mm' ? paper : receipt.paper_size}
        />,
      )
    },
  },
})
