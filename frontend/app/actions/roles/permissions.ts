import type { Permission } from '../../api/types.ts'

export interface Choice {
  permission: Permission
  label: string
  /** What it allows, and which other permission it does not work without. */
  hint: string
}

const choice = (permission: Permission, label: string, hint: string): Choice => ({
  permission,
  label,
  hint,
})

/** Every permission once, in the order of the role form. */
export const PERMISSION_GROUPS: { title: string; hint?: string; choices: Choice[] }[] = [
  {
    title: 'Sales',
    choices: [
      choice('orders.create', 'Use the POS', 'Take new orders. Also needs “See products”.'),
      choice('orders.view', 'See orders', 'Open the order list and order details.'),
      choice('orders.update_status', 'Update order status', 'Mark orders preparing, ready or completed.'),
      choice('orders.cancel', 'Cancel orders', 'Cancel an order that is not completed yet.'),
      choice('receipts.view', 'See receipts', 'Open and print receipts.'),
      choice('dashboard.view', 'See the dashboard', 'Sales totals and charts. Also needs “See orders”.'),
    ],
  },
  {
    title: 'Menu',
    choices: [
      choice('products.view', 'See products', 'Show products in the POS.'),
      choice('products.manage', 'Manage products', 'Add, edit and delete. Also needs “See products” and “See categories”.'),
      choice('categories.view', 'See categories', 'Filter products by category in the POS.'),
      choice('categories.manage', 'Manage categories', 'Add, edit and delete. Also needs “See categories”.'),
      choice('variants.view', 'See sizes', 'Choose sizes (variants) in the POS.'),
      choice('variants.manage', 'Manage sizes', 'Add and edit sizes. Also needs “See sizes” and “Manage products”.'),
      choice('modifiers.view', 'See extras', 'Choose extras (modifiers) in the POS.'),
      choice('modifiers.manage', 'Manage extras', 'Add and edit extras. Also needs “See extras”.'),
    ],
  },
  {
    title: 'People',
    choices: [
      choice('customers.view', 'See customers', 'Open customers, and find them in the POS.'),
      choice('customers.manage', 'Manage customers', 'Add, edit and delete. Also needs “See customers”.'),
      choice('users.manage', 'Manage users', 'Add and edit the accounts of staff.'),
      choice('roles.manage', 'Manage roles', 'Decide what every role may do. Only for people you trust.'),
    ],
  },
  {
    title: 'Shop',
    choices: [
      choice('settings.manage', 'Manage settings', 'Shop details, currencies, exchange rate and receipts.'),
    ],
  },
  {
    title: 'Not used yet',
    hint: 'These do nothing for now.',
    choices: [
      choice('orders.manage', 'Manage orders', 'Kept for a later version.'),
      choice('reports.view', 'See reports', 'Kept for a later version.'),
      choice('audit_logs.view', 'See audit logs', 'Kept for a later version.'),
    ],
  },
]
