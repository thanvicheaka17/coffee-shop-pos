import { createContextKey, type Middleware } from 'remix/router'
import { redirect } from 'remix/response/redirect'
import { Session } from 'remix/session'

import type { ApiConnection } from '../api/client.ts'
import { ApiError, SessionExpiredError } from '../api/errors.ts'
import { createApi, type Api } from '../api/services.ts'
import type { CurrentUser, Permission, ShopSettings } from '../api/types.ts'
import { routes } from '../routes.ts'
import { forgetAllFilters } from './filters.ts'

export const Connection = createContextKey<ApiConnection>()
export const ApiKey = createContextKey<Api>()
export const UserKey = createContextKey<CurrentUser>()
/** For pages only. Requests for JSON get the settings themselves when they need them. */
export const ShopKey = createContextKey<ShopSettings>()

const AUTH_ID = 'authId'
const PUBLIC_PATHS = new Set([routes.auth.login.href()])

export function can(user: CurrentUser, permission: Permission): boolean {
  return user.permissions.includes(permission)
}

/** Fails early with a 403. The backend checks every request again. */
export function requirePermission(
  context: { get(key: typeof UserKey): CurrentUser },
  ...permissions: Permission[]
): void {
  if (!permissions.every((permission) => can(context.get(UserKey), permission))) {
    throw new ApiError(403, 'You do not have permission to do this.')
  }
}

export function wantsJson(request: Request): boolean {
  return request.headers.get('Accept') === 'application/json'
}

export function securityHeaders(): Middleware {
  return async (_context, next) => {
    let response = await next()
    let headers = new Headers(response.headers)
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('X-Frame-Options', 'DENY')
    headers.set('Referrer-Policy', 'same-origin')
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store')
    return new Response(response.body, { status: response.status, headers })
  }
}

/** Every page needs a login, except the public paths. New routes are protected by default. */
export function authenticate(
  connection: ApiConnection,
): Middleware<
  readonly [
    { key: typeof Connection; value: ApiConnection },
    { key: typeof ApiKey; value: Api },
    { key: typeof UserKey; value: CurrentUser },
    { key: typeof ShopKey; value: ShopSettings },
  ]
> {
  return async (context, next) => {
    context.set(Connection, connection)
    let { pathname } = context.url
    if (PUBLIC_PATHS.has(pathname) || pathname.startsWith('/assets/')) return next()

    let session = context.get(Session)!
    try {
      let authId = session.get(AUTH_ID)
      if (typeof authId !== 'string') throw new SessionExpiredError()
      let api = createApi(connection, authId)
      context.set(ApiKey, api)
      // Signing out must work even when the API is down.
      if (context.url.pathname !== routes.auth.logout.href()) {
        let [user, shop] = await Promise.all([
          api.me(),
          wantsJson(context.request) ? null : api.settings.get(),
        ])
        context.set(UserKey, user)
        if (shop) context.set(ShopKey, shop)
      }
      return await next()
    } catch (error) {
      if (!(error instanceof SessionExpiredError)) throw error
      if (session.has(AUTH_ID)) {
        session.unset(AUTH_ID)
        session.flash('error', 'Your session has expired. Please sign in again.')
      } else if (session.get('error')) {
        // A POS request noticed it first. Keep the message until the login page shows it.
        session.flash('error', session.get('error'))
      }
      if (wantsJson(context.request)) {
        return Response.json(
          { error: 'Your session has expired. Please sign in again.' },
          { status: 401 },
        )
      }
      let returnTo =
        context.request.method === 'GET' && context.url.pathname !== '/'
          ? context.url.pathname + context.url.search
          : undefined
      let query = returnTo ? `?${new URLSearchParams({ next: returnTo })}` : ''
      return redirect(routes.auth.login.href() + query, 303)
    }
  }
}

export function signIn(session: Session, authId: string): void {
  session.regenerateId(true)
  session.unset('_csrf')
  forgetAllFilters(session)
  session.set(AUTH_ID, authId)
}

export function readAuthId(session: Session): string | null {
  let authId = session.get(AUTH_ID)
  return typeof authId === 'string' ? authId : null
}
