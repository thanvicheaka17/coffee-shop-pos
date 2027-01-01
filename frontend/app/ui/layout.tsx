import type { Handle, RemixNode } from 'remix/component'
import { getContext } from 'remix/middleware/async-context'
import { Session } from 'remix/session'

import type { CurrentUser, Permission, ShopSettings } from '../api/types.ts'
import { Document } from '../actions/document.tsx'
import { can, ShopKey, UserKey } from '../middleware/app.ts'
import { CLEAR, LISTS } from '../middleware/filters.ts'
import { routes } from '../routes.ts'
import { Alert, Form, Thumb } from './components.tsx'
import { Icon, type IconName } from './public/icon.tsx'

type Link = {
  label: string
  href: string
  icon: IconName
  group: string
  permissions: Permission[]
  /** Only while the shop sells sizes and extras. */
  options?: boolean
}

const LINKS: Link[] = [
  {
    label: 'Dashboard',
    href: routes.home.href(),
    icon: 'home',
    group: 'Counter',
    permissions: ['dashboard.view', 'orders.view'],
  },
  {
    label: 'POS',
    href: routes.pos.index.href(),
    icon: 'register',
    group: 'Counter',
    permissions: ['orders.create', 'products.view'],
  },
  {
    label: 'Orders',
    href: routes.orders.index.href(),
    icon: 'orders',
    group: 'Counter',
    permissions: ['orders.view'],
  },
  {
    label: 'Products',
    href: routes.products.index.href(),
    icon: 'cup',
    group: 'Menu',
    permissions: ['products.manage'],
  },
  {
    label: 'Categories',
    href: routes.categories.index.href(),
    icon: 'grid',
    group: 'Menu',
    permissions: ['categories.manage'],
  },
  {
    label: 'Modifiers',
    href: routes.modifiers.index.href(),
    icon: 'sliders',
    group: 'Menu',
    permissions: ['modifiers.manage'],
    options: true,
  },
  {
    label: 'Customers',
    href: routes.customers.index.href(),
    icon: 'person',
    group: 'People',
    permissions: ['customers.view'],
  },
  {
    label: 'Users',
    href: routes.users.index.href(),
    icon: 'team',
    group: 'People',
    permissions: ['users.manage'],
  },
  {
    label: 'Roles',
    href: routes.roles.index.href(),
    icon: 'key',
    group: 'People',
    permissions: ['roles.manage'],
  },
  {
    label: 'Settings',
    href: routes.settings.index.href(),
    icon: 'gear',
    group: 'Shop',
    permissions: ['settings.manage'],
  },
]

export function allowedLinks(user: CurrentUser, shop: ShopSettings) {
  return LINKS.filter(
    (link) =>
      (shop.product_options || !link.options) &&
      link.permissions.every((permission) => can(user, permission)),
  )
}

/** The frame of every signed-in page. The menu is a sidebar on large
 * screens. On small ones, and on `wide` pages, it stays closed until opened.
 * `wide` pages have no header, so they show their own button for `#menu`. */
export function Layout(
  handle: Handle<{ title: string; wide?: boolean; actions?: RemixNode; children?: RemixNode }>,
) {
  return () => {
    let context = getContext()
    let user = context.get(UserKey)
    let session = context.get(Session)
    let path = context.url.pathname
    let success = session?.get('success')
    let error = session?.get('error')
    let { title, wide, actions, children } = handle.props
    let groups = Object.entries(
      Object.groupBy(allowedLinks(user, context.get(ShopKey)), (link) => link.group),
    )
    let menu = (
      <>
        <nav aria-label="Main" class="grid gap-5">
          {groups.map(([group, links]) => (
            <div key={group} class="grid gap-0.5">
              <p class="px-3 pb-1 text-xs text-brand-300">{group}</p>
              {links?.map(({ label, href, icon }) => {
                let current =
                  href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`)
                return (
                  <a
                    key={href}
                    // The menu opens a list from the start. Other links return to where it was left.
                    href={LISTS.has(href) ? href + CLEAR : href}
                    data-rmx-document
                    aria-current={current ? 'page' : undefined}
                    class="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-brand-100 transition-colors hover:bg-white/8 hover:text-white focus-visible:outline-sun aria-[current=page]:bg-sun aria-[current=page]:font-semibold aria-[current=page]:text-brand-950"
                  >
                    <Icon name={icon} />
                    {label}
                  </a>
                )
              })}
            </div>
          ))}
        </nav>
        <div class="mt-auto flex items-center gap-3 border-t border-white/10 pt-4">
          <div class="pl-1">
            <Thumb round name={user.name} />
          </div>
          <div class="min-w-0 flex-1 text-sm">
            <p class="truncate font-semibold text-white">{user.name}</p>
            <p class="truncate text-brand-300 capitalize">{user.role}</p>
          </div>
          <Form action={routes.auth.logout.href()} class="block">
            <button
              class="grid size-11 place-items-center rounded-xl text-brand-100 hover:bg-white/8 hover:text-white focus-visible:outline-sun"
              type="submit"
              aria-label="Log out"
              title="Log out"
            >
              <Icon name="exit" />
            </button>
          </Form>
        </div>
      </>
    )
    let logo = (
      <a
        href={routes.home.href()}
        class="flex items-center gap-2.5 text-base font-bold text-white focus-visible:outline-sun"
      >
        <Icon name="cup" class="size-6 text-sun" />
        Coffee Shop
      </a>
    )

    return (
      <Document title={`${title} | Coffee Shop POS`}>
        {!wide && (
          <header class="sticky top-0 z-30 flex items-center gap-2 bg-brand-950 px-2 py-2 lg:hidden print:hidden">
            <button
              class="grid size-11 place-items-center rounded-xl text-white hover:bg-white/8 focus-visible:outline-sun"
              type="button"
              popovertarget="menu"
              aria-label="Menu"
            >
              <Icon name="menu" class="size-6" />
            </button>
            {logo}
            <p class="ml-auto truncate pr-2 text-sm text-brand-100 max-sm:hidden">{user.name}</p>
          </header>
        )}
        <div
          id="menu"
          popover="auto"
          class={`fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-72 -translate-x-full flex-col gap-4 overflow-y-auto overscroll-contain bg-brand-950 p-3 pt-2 transition-[translate,display,overlay] transition-discrete duration-200 backdrop:bg-black/50 open:flex open:translate-x-0 starting:open:-translate-x-full print:hidden ${
            wide ? '' : 'lg:flex lg:w-64 lg:translate-x-0 lg:pt-4'
          }`}
        >
          <div class={`-ml-1 flex items-center gap-2 ${wide ? '' : 'lg:ml-0 lg:min-h-11 lg:px-3'}`}>
            <button
              class={`grid size-11 place-items-center rounded-xl text-white hover:bg-white/8 focus-visible:outline-sun ${wide ? '' : 'lg:hidden'}`}
              type="button"
              popovertarget="menu"
              popovertargetaction="hide"
              aria-label="Close menu"
            >
              <Icon name="close" class="size-6" />
            </button>
            {logo}
          </div>
          {menu}
        </div>
        <div class={wide ? '' : 'lg:pl-64 print:pl-0'}>
          <main class={`p-4 print:max-w-none print:p-0 ${wide ? '' : 'mx-auto lg:px-8 lg:py-7'}`}>
            {wide ? (
              <h1 class="sr-only">{title}</h1>
            ) : (
              <div class="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-3 print:hidden">
                <h1>{title}</h1>
                {actions && <div class="flex flex-wrap items-center gap-2">{actions}</div>}
              </div>
            )}
            <div class="mb-4 grid gap-2 empty:hidden print:hidden">
              {typeof success === 'string' && <Alert success>{success}</Alert>}
              {typeof error === 'string' && <Alert>{error}</Alert>}
            </div>
            {children}
          </main>
        </div>
      </Document>
    )
  }
}
