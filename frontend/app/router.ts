import { createCookie } from 'remix/cookie'
import { asyncContext } from 'remix/middleware/async-context'
import { csrf } from 'remix/middleware/csrf'
import { formData } from 'remix/middleware/form-data'
import { render } from 'remix/middleware/render'
import { session } from 'remix/middleware/session'
import { staticFiles } from 'remix/middleware/static'
import { createRouter, type RouterContext } from 'remix/router'
import type { SessionStorage } from 'remix/session'
import { createFsSessionStorage } from 'remix/session-storage/fs'

import auth from './actions/auth/controller.tsx'
import categories from './actions/categories/controller.tsx'
import root from './actions/controller.tsx'
import customers from './actions/customers/controller.tsx'
import modifiers from './actions/modifiers/controller.tsx'
import orders from './actions/orders/controller.tsx'
import pos from './actions/pos/controller.tsx'
import products from './actions/products/controller.tsx'
import roles from './actions/roles/controller.tsx'
import settings from './actions/settings/controller.tsx'
import users from './actions/users/controller.tsx'
import { createApiConnection, type ApiConnection } from './api/client.ts'
import { createFsTokenStore } from './api/token-store.ts'
import { assets, loadScriptEntry } from './assets.ts'
import { config } from './config.ts'
import { authenticate, securityHeaders } from './middleware/app.ts'
import { apiErrors } from './middleware/errors.tsx'
import { rememberFilters } from './middleware/filters.ts'
import { routes } from './routes.ts'

export const cookie = createCookie('pos_session', {
  secrets: [config.sessionSecret],
  httpOnly: true,
  sameSite: 'Lax',
  path: '/',
})

export function createAppRouter(connection: ApiConnection, sessions: SessionStorage) {
  let router = createRouter({
    middleware: [
      staticFiles('./public', { index: false }),
      staticFiles(config.uploadDir, {
        index: false,
        cacheControl: 'public, max-age=31536000, immutable',
      }),
      securityHeaders(),
      asyncContext(),
      loadScriptEntry(),
      render({ assets }),
      session(cookie, sessions),
      formData(),
      csrf(),
      apiErrors(),
      authenticate(connection),
      rememberFilters(),
    ],
  })

  router.map(routes, root)
  router.map(routes.auth, auth)
  router.map(routes.pos, pos)
  router.map(routes.orders, orders)
  router.map(routes.products, products)
  router.map(routes.categories, categories)
  router.map(routes.modifiers, modifiers)
  router.map(routes.customers, customers)
  router.map(routes.users, users)
  router.map(routes.roles, roles)
  router.map(routes.settings, settings)
  return router
}

export type AppContext = RouterContext<ReturnType<typeof createAppRouter>>

declare module 'remix' {
  interface RouterTypes {
    context: AppContext
  }
}

export const connection = createApiConnection(
  config.apiUrl,
  createFsTokenStore(`${config.sessionDir}/tokens`),
)
export const sessions = createFsSessionStorage(`${config.sessionDir}/data`)
export const router = createAppRouter(connection, sessions)
