import type { Handle } from 'remix/component'

import { PERMISSIONS, type Role } from '../../api/types.ts'
import { routes } from '../../routes.ts'
import { DeleteButton, Field, Form, type FormState } from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { Icon } from '../../ui/public/icon.tsx'
import { PERMISSION_GROUPS, type Choice } from './permissions.ts'

export function RolesPage(handle: Handle<{ roles: Role[] }>) {
  return () => (
    <Layout
      title="Roles"
      actions={
        <a class="btn btn-primary" href={routes.roles.new.href()} data-rmx-document>
          <Icon name="plus" />
          New role
        </a>
      }
    >
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>#</th>
              <th>Role</th>
              <th>Permissions</th>
              <th>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {handle.props.roles.map((role, index) => (
              <tr key={role.id}>
                <td class="text-ink-600 tabular-nums">{index + 1}</td>
                <td class="font-semibold">{role.name}</td>
                {role.slug === 'admin' ? (
                  <td colSpan={2}>
                    Always has every permission
                    {/* Keeps the row as high as the others. */}
                    <span class="inline-block h-10 align-middle" />
                  </td>
                ) : (
                  <>
                    <td>
                      {role.permissions.length} of {PERMISSIONS.length}
                    </td>
                    <td class="w-0 pl-0">
                      <div class="row-actions">
                        <a
                          class="btn btn-small"
                          href={routes.roles.edit.href({ roleId: role.id })}
                          data-rmx-document
                          aria-label={`Edit ${role.name}`}
                        >
                          <Icon name="edit" class="size-4" />
                          <span class="max-sm:hidden">Edit</span>
                        </a>
                        {!role.is_system && (
                          <DeleteButton
                            icon
                            action={routes.roles.delete.href({ roleId: role.id })}
                            name={role.name}
                          />
                        )}
                      </div>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Layout>
  )
}

/** Adds a role, or edits `role`. */
export function RoleFormPage(handle: Handle<{ role?: Role; state?: FormState }>) {
  return () => {
    let { role, state } = handle.props
    let isChecked = ({ permission }: Choice) =>
      state ? state.values[permission] === 'on' : (role?.permissions.includes(permission) ?? false)
    return (
      <Layout title={role ? `Edit ${role.name}` : 'New role'}>
        <Form
          action={
            role ? routes.roles.update.href({ roleId: role.id }) : routes.roles.create.href()
          }
          state={state}
          class="grid grid-cols-[minmax(0,1fr)] gap-4"
        >
          <section class="card grid gap-4 sm:grid-cols-2">
            <Field label="Name" name="name" value={role?.name} state={state} required />
            {!role && (
              <Field label="Slug, for example shift-lead" name="slug" state={state} required />
            )}
          </section>

          {PERMISSION_GROUPS.map(({ title, hint, choices }) => {
            let count = choices.filter(isChecked).length
            return (
              // entry.ts keeps the count and the button up to date.
              <fieldset key={title} class="card min-w-0" data-choices>
                <legend class="sr-only">{title}</legend>
                <div class="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h2 aria-hidden="true">{title}</h2>
                    <p class="text-sm text-ink-600">
                      {hint ? `${hint} ` : ''}
                      <span data-choices-count>{count}</span> of {choices.length} chosen
                    </p>
                  </div>
                  <button class="btn btn-small" type="button" data-choose-all>
                    {count === choices.length ? 'Clear all' : 'Select all'}
                  </button>
                </div>
                <div class="grid gap-2.5 md:grid-cols-2 2xl:grid-cols-3">
                  {choices.map((choice) => (
                    <label
                      key={choice.permission}
                      class="flex cursor-pointer items-start gap-3 rounded-xl px-4 py-3 text-sm ring-1 ring-ink-200 transition-colors hover:ring-ink-500 has-checked:bg-brand-50 has-checked:ring-brand-600"
                    >
                      <input
                        type="checkbox"
                        class="mt-0.5 size-5 shrink-0 accent-brand-700"
                        name={choice.permission}
                        defaultChecked={isChecked(choice)}
                      />
                      <span class="min-w-0">
                        <span class="block font-semibold">{choice.label}</span>
                        <span class="block text-ink-600">{choice.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )
          })}

          <div class="flex justify-end gap-2">
            <a class="btn" href={routes.roles.index.href()} data-rmx-document>
              Cancel
            </a>
            <button class="btn btn-primary" type="submit">
              Save role
            </button>
          </div>
        </Form>
      </Layout>
    )
  }
}
