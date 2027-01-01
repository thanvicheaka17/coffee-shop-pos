import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../api/errors.ts'
import { assets } from '../assets.ts'
import { ApiKey, can, ShopKey, UserKey } from '../middleware/app.ts'
import { listParams } from '../middleware/filters.ts'
import { routes } from '../routes.ts'
import { today, userTimeZone } from '../ui/dates.ts'
import { allowedLinks } from '../ui/layout.tsx'
import { DashboardPage } from './dashboard/page.tsx'
import { readPeriod } from './dashboard/scale.ts'

export default createController(routes, {
  actions: {
    async assets(context) {
      return (await assets.fetch(context.request)) ?? new Response('Not Found', { status: 404 })
    },
    async home(context) {
      let user = context.get(UserKey)
      if (!can(user, 'dashboard.view') || !can(user, 'orders.view')) {
        let [first] = allowedLinks(user, context.get(ShopKey))
        if (!first) throw new ApiError(403, 'Your role has no permissions yet. Ask an admin.')
        return redirect(first.href, 303)
      }

      let { reports, settings } = context.get(ApiKey)
      let shop = await settings.get()
      let timeZone = userTimeZone(context.headers, shop.timezone)
      let day = today(timeZone)
      let { from, to } = readPeriod(listParams(routes.home.href()), day)
      let data = await reports.dashboard({ date_from: from, date_to: to, timezone: timeZone })
      return context.render(
        <DashboardPage data={data} today={day} shop={shop} timeZone={timeZone} />,
      )
    },
  },
})
