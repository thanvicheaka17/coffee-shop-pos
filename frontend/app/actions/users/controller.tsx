import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import type { Page, Role, User, UserInput } from '../../api/types.ts'
import { ApiKey, can, requirePermission, UserKey } from '../../middleware/app.ts'
import { forgetFilters, listParams } from '../../middleware/filters.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import {
  ActiveBadge,
  ActiveSwitch,
  Dialog,
  EditButton,
  EmptyRow,
  Field,
  Filters,
  Form,
  FormActions,
  NewButton,
  Pagination,
  readOptional,
  readPage,
  readText,
  Select,
  submitForm,
  Thumb,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { firstRow, readPageSize } from '../../ui/pages.ts'

type RoleOption = Pick<Role, 'id' | 'name'>

export default createController(routes.users, {
  actions: {
    index: (context) => renderList(context),
    async create(context) {
      requirePermission(context, 'users.manage')
      let state = await submitForm('new', context.formData, () =>
        context.get(ApiKey).users.create(readUser(context.formData)),
      )
      if (state) return renderList(context, state)
      forgetFilters(routes.users.index.href())
      context.session.flash('success', 'User created.')
      return redirect(routes.users.index.href(), 303)
    },
    async update(context) {
      requirePermission(context, 'users.manage')
      let { userId } = context.params
      let state = await submitForm(userId, context.formData, () =>
        context.get(ApiKey).users.update(userId, readUser(context.formData)),
      )
      if (state) return renderList(context, state)
      context.session.flash('success', 'User saved.')
      return redirect(routes.users.index.href(), 303)
    },
  },
})

async function renderList(context: AppContext, state?: FormState) {
  requirePermission(context, 'users.manage')
  let params = listParams(routes.users.index.href())
  let query = params.get('query')?.trim() ?? ''
  let users = await context
    .get(ApiKey)
    .users.list({ query, page: readPage(params), page_size: readPageSize(params) })
  let roles = await loadRoles(context, users.items)
  return context.render(
    <UsersPage
      users={users}
      roles={roles}
      query={query}
      state={state}
      currentUserId={context.get(UserKey).id}
    />,
    { status: state?.error.status ?? 200 },
  )
}

/** Listing roles needs roles.manage. Without it, only roles already in use can be offered. */
async function loadRoles(context: AppContext, shown: User[]): Promise<RoleOption[]> {
  let api = context.get(ApiKey)
  if (can(context.get(UserKey), 'roles.manage')) return api.roles.all()
  let users = await api.users.list({ page_size: 100 })
  let roles = [...users.items, ...shown].map((item) => item.role)
  return [...new Map(roles.map((role) => [role.id, role])).values()]
}

function readUser(form: FormData): UserInput {
  let password = form.get('password')
  return {
    username: readText(form, 'username'),
    name: readText(form, 'name') || readText(form, 'username'),
    email: readOptional(form, 'email'),
    role_id: readText(form, 'role_id'),
    is_active: form.has('is_active'),
    ...(typeof password === 'string' && password ? { password } : {}),
  }
}

function UsersPage(
  handle: Handle<{
    users: Page<User>
    roles: RoleOption[]
    query: string
    state?: FormState
    currentUserId: string
  }>,
) {
  return () => {
    let { users, roles, query, state, currentUserId } = handle.props
    let canEdit = (user: User) => !user.is_owner || user.id === currentUserId
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout title="Users" actions={<NewButton dialog="new-user" label="New user" />}>
        <Dialog id="new-user" title="New user" open={state?.id === 'new'}>
          <UserForm action={routes.users.create.href()} roles={roles} state={stateOf('new')} />
        </Dialog>
        <Filters action={routes.users.index.href()}>
          <Field label="Search" name="query" type="search" value={query} />
        </Filters>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>#</th>
                <th>User</th>
                <th>Role</th>
                <th class="max-sm:hidden">Status</th>
                <th>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.items.length === 0 && <EmptyRow>No users found.</EmptyRow>}
              {users.items.map((user, index) => (
                <tr key={user.id}>
                  <td class="text-ink-600 tabular-nums">{firstRow(users) + index}</td>
                  <td>
                    <div class="flex items-center gap-3">
                      <Thumb round name={user.name} />
                      <div class="min-w-0">
                        <p class="flex flex-wrap items-center gap-2 font-semibold">
                          {user.name}
                        </p>
                        <p class="text-[0.8125rem] text-ink-600">
                          {user.username !== user.name && user.username}
                          {!user.is_active && <span class="sm:hidden"> (inactive)</span>}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td>{user.role.name}</td>
                  <td class="max-sm:hidden">
                    <ActiveBadge active={user.is_active} />
                  </td>
                  <td class="w-0 pl-0">
                    {canEdit(user) ? (
                      <>
                        <div class="row-actions">
                          <EditButton name={user.username} dialog={`edit-${user.id}`} />
                        </div>
                        <Dialog
                          id={`edit-${user.id}`}
                          title={`Edit ${user.name}`}
                          open={state?.id === user.id}
                        >
                          <UserForm
                            action={routes.users.update.href({ userId: user.id })}
                            user={user}
                            roles={roles}
                            state={stateOf(user.id)}
                          />
                        </Dialog>
                      </>
                    ) : (
                      // Keeps the row as high as the others.
                      <span class="inline-block h-10 align-middle" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination {...users} action={routes.users.index.href()} />
      </Layout>
    )
  }
}

function UserForm(
  handle: Handle<{ action: string; user?: User; roles: RoleOption[]; state?: FormState }>,
) {
  return () => {
    let { action, user, roles, state } = handle.props
    return (
      <Form action={action} state={state}>
        <Field
          label="Username"
          name="username"
          value={user?.username}
          state={state}
          required
          autoComplete="off"
        />
        {/* Receipts and orders show the username. A name given earlier is kept. */}
        {user && user.name !== user.username && (
          <input type="hidden" name="name" value={user.name} />
        )}
        <Field
          label="Email"
          name="email"
          type="email"
          value={user?.email}
          state={state}
          maxLength={255}
        />
        {user?.is_owner ? (
          // Their role and access cannot be changed, so the form only passes them on.
          <>
            <input type="hidden" name="role_id" value={user.role.id} />
            <input type="hidden" name="is_active" value="on" />
          </>
        ) : (
          <Select
            label="Role"
            name="role_id"
            value={user?.role.id}
            state={state}
            required
            options={[
              { value: '', label: 'Choose a role' },
              ...roles.map((role) => ({ value: role.id, label: role.name })),
            ]}
          />
        )}
        <Field
          label={user ? 'New password (blank keeps the current one)' : 'Password'}
          name="password"
          type="password"
          state={state}
          required={!user}
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
        {!user?.is_owner && (
          <ActiveSwitch hint="Can sign in" checked={user?.is_active ?? true} state={state} />
        )}
        <FormActions label="Save user" />
      </Form>
    )
  }
}
