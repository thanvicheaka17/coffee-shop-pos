import { getContext } from 'remix/middleware/async-context'
import { redirect } from 'remix/response/redirect'
import type { Middleware } from 'remix/router'
import { Session } from 'remix/session'

import { routes } from '../routes.ts'

const KEY = 'filters'
export const LISTS = new Set([
  routes.home.href(),
  routes.orders.index.href(),
  routes.products.index.href(),
  routes.categories.index.href(),
  routes.modifiers.index.href(),
  routes.customers.index.href(),
  routes.users.index.href(),
])
// A customer's page lists their orders.
const CUSTOMER = /^\/customers\/[^/]+$/

/** Add this to the address of a list to open it without its remembered filters. */
export const CLEAR = '?clear'

/**
 * Keeps addresses clean: the page and filters of a list move from the URL into the session,
 * so `/products?page=2` opens page 2 at `/products`. A refresh keeps the filters and goes back to
 * page 1 and the default number of rows: see actions/public/entry.ts.
 */
export function rememberFilters(): Middleware {
  return (context, next) => {
    let { pathname, search, searchParams } = context.url
    let isList = LISTS.has(pathname) || CUSTOMER.test(pathname)
    if (context.request.method !== 'GET' || !search || !isList) return next()

    let kept = [...searchParams].filter(
      ([name, value]) => value.trim() && !(name === 'page' && value === '1'),
    )
    let session = context.get(Session)!
    let params = new URLSearchParams(kept)
    // The number of rows is a preference, not a filter: it stays when the filters change.
    let show = new URLSearchParams(read(session)[pathname]).get('show')
    if (show && !params.has('show')) params.set('show', show)
    save(session, pathname, params.toString())
    return redirect(pathname, 303)
  }
}

/** The remembered page and filters of a list. */
export function listParams(path: string): URLSearchParams {
  return new URLSearchParams(read(getContext().get(Session)!)[path])
}

/** Shows a list from the start, for example because something was added to it. */
export function forgetFilters(path: string): void {
  save(getContext().get(Session)!, path, '')
}

export function forgetAllFilters(session: Session): void {
  session.unset(KEY)
}

function read(session: Session): Record<string, string> {
  return { ...(session.get(KEY) as Record<string, string> | undefined) }
}

function save(session: Session, path: string, params: string) {
  let lists = read(session)
  delete lists[path]
  if (params) lists[path] = params
  // The oldest go first, so customer pages cannot fill up the session.
  session.set(KEY, Object.fromEntries(Object.entries(lists).slice(-20)))
}
