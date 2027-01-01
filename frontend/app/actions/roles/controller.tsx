import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import { PERMISSIONS } from '../../api/types.ts'
import { ApiKey, requirePermission } from '../../middleware/app.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import { readText, submitForm, type FormState } from '../../ui/components.tsx'
import { RoleFormPage, RolesPage } from './pages.tsx'

export default createController(routes.roles, {
  actions: {
    async index(context) {
      requirePermission(context, 'roles.manage')
      return context.render(<RolesPage roles={await context.get(ApiKey).roles.all()} />)
    },
    new: (context) => renderNew(context),
    async create(context) {
      requirePermission(context, 'roles.manage')
      let form = context.formData
      let state = await submitForm('new', form, () =>
        context.get(ApiKey).roles.create({ slug: readText(form, 'slug'), ...readRole(form) }),
      )
      return state ? renderNew(context, state) : finish(context, 'Role created.')
    },
    edit: (context) => renderEdit(context, context.params.roleId),
    async update(context) {
      requirePermission(context, 'roles.manage')
      let { roleId } = context.params
      let state = await submitForm(roleId, context.formData, () =>
        context.get(ApiKey).roles.update(roleId, readRole(context.formData)),
      )
      return state ? renderEdit(context, roleId, state) : finish(context, 'Role saved.')
    },
    async delete(context) {
      requirePermission(context, 'roles.manage')
      let failed = await submitForm('delete', context.formData, () =>
        context.get(ApiKey).roles.delete(context.params.roleId),
      )
      if (failed) context.session.flash('error', failed.error.message)
      else context.session.flash('success', 'Role deleted.')
      return redirect(routes.roles.index.href(), 303)
    },
  },
})

function finish(context: AppContext, message: string) {
  context.session.flash('success', message)
  return redirect(routes.roles.index.href(), 303)
}

function renderNew(context: AppContext, state?: FormState) {
  requirePermission(context, 'roles.manage')
  return context.render(<RoleFormPage state={state} />, { status: state?.error.status ?? 200 })
}

async function renderEdit(context: AppContext, roleId: string, state?: FormState) {
  requirePermission(context, 'roles.manage')
  let roles = await context.get(ApiKey).roles.all()
  let role = roles.find((item) => item.id === roleId)
  if (!role) throw new ApiError(404, 'This role does not exist.')
  // The admin role always has every permission, so there is nothing to change.
  if (role.slug === 'admin') return redirect(routes.roles.index.href(), 303)
  return context.render(<RoleFormPage role={role} state={state} />, {
    status: state?.error.status ?? 200,
  })
}

function readRole(form: FormData) {
  return {
    name: readText(form, 'name'),
    permissions: PERMISSIONS.filter((permission) => form.has(permission)),
  }
}
