import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import type { Category, CategoryInput, Page } from '../../api/types.ts'
import { ApiKey, requirePermission } from '../../middleware/app.ts'
import { forgetFilters, listParams } from '../../middleware/filters.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import {
  ActiveBadge,
  ActiveSwitch,
  DeleteButton,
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
  submitForm,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { firstRow, readPageSize } from '../../ui/pages.ts'

export default createController(routes.categories, {
  actions: {
    index: (context) => renderPage(context),
    async create(context) {
      requirePermission(context, 'categories.manage')
      let state = await submitForm('new', context.formData, () =>
        context.get(ApiKey).categories.create(readCategory(context.formData)),
      )
      if (state) return renderPage(context, state)
      forgetFilters(routes.categories.index.href())
      context.session.flash('success', 'Category created.')
      return redirect(routes.categories.index.href(), 303)
    },
    async update(context) {
      requirePermission(context, 'categories.manage')
      let { categoryId } = context.params
      let state = await submitForm(categoryId, context.formData, () =>
        context.get(ApiKey).categories.update(categoryId, readCategory(context.formData)),
      )
      if (state) return renderPage(context, state)
      context.session.flash('success', 'Category saved.')
      return redirect(routes.categories.index.href(), 303)
    },
    async delete(context) {
      requirePermission(context, 'categories.manage')
      let failed = await submitForm('delete', context.formData, () =>
        context.get(ApiKey).categories.delete(context.params.categoryId),
      )
      if (failed) context.session.flash('error', failed.error.message)
      else context.session.flash('success', 'Category deleted.')
      return redirect(routes.categories.index.href(), 303)
    },
  },
})

async function renderPage(context: AppContext, state?: FormState) {
  requirePermission(context, 'categories.manage')
  let params = listParams(routes.categories.index.href())
  let query = params.get('query')?.trim() ?? ''
  let categories = await context
    .get(ApiKey)
    .categories.list({ query, page: readPage(params), page_size: readPageSize(params) })
  return context.render(<CategoriesPage categories={categories} query={query} state={state} />, {
    status: state?.error.status ?? 200,
  })
}

function readCategory(form: FormData): CategoryInput {
  return {
    name: readText(form, 'name'),
    description: readOptional(form, 'description'),
    sort_order: Number(readText(form, 'sort_order') || 0),
    is_active: form.has('is_active'),
  }
}

function CategoriesPage(
  handle: Handle<{ categories: Page<Category>; query: string; state?: FormState }>,
) {
  return () => {
    let { categories, query, state } = handle.props
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout title="Categories" actions={<NewButton dialog="new-category" label="New category" />}>
        <Dialog id="new-category" title="New category" open={state?.id === 'new'}>
          <CategoryForm action={routes.categories.create.href()} state={stateOf('new')} />
        </Dialog>
        <Filters action={routes.categories.index.href()}>
          <Field label="Search" name="query" type="search" value={query} />
        </Filters>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Category</th>
                <th class="text-right max-sm:hidden">Position</th>
                <th>Status</th>
                <th>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {categories.items.length === 0 && <EmptyRow>No categories found.</EmptyRow>}
              {categories.items.map((category, index) => (
                <tr key={category.id}>
                  <td class="text-ink-600 tabular-nums">{firstRow(categories) + index}</td>
                  <td>
                    <p class="font-semibold">{category.name}</p>
                    {category.description && (
                      <p class="line-clamp-1 text-[0.8125rem] text-ink-600">
                        {category.description}
                      </p>
                    )}
                  </td>
                  <td class="text-right tabular-nums max-sm:hidden">{category.sort_order}</td>
                  <td>
                    <ActiveBadge active={category.is_active} />
                  </td>
                  <td class="w-0 pl-0">
                    <div class="row-actions">
                      <EditButton name={category.name} dialog={`edit-${category.id}`} />
                      <DeleteButton
                        icon
                        action={routes.categories.delete.href({ categoryId: category.id })}
                        name={category.name}
                      />
                    </div>
                    <Dialog
                      id={`edit-${category.id}`}
                      title={`Edit ${category.name}`}
                      open={state?.id === category.id}
                    >
                      <CategoryForm
                        action={routes.categories.update.href({ categoryId: category.id })}
                        category={category}
                        state={stateOf(category.id)}
                      />
                    </Dialog>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination {...categories} action={routes.categories.index.href()} />
      </Layout>
    )
  }
}

function CategoryForm(handle: Handle<{ action: string; category?: Category; state?: FormState }>) {
  return () => {
    let { action, category, state } = handle.props
    return (
      <Form action={action} state={state}>
        <div class="grid gap-4 sm:grid-cols-2">
          <Field
            label="Name"
            name="name"
            value={category?.name}
            state={state}
            required
            maxLength={150}
          />
          <Field
            label="Display order (lowest first)"
            name="sort_order"
            type="number"
            min={0}
            max={2147483647}
            value={category?.sort_order ?? 0}
            state={state}
            required
          />
        </div>
        <Field
          label="Description"
          name="description"
          value={category?.description}
          state={state}
          multiline
        />
        <ActiveSwitch
          hint="Its products are shown in the POS"
          checked={category?.is_active ?? true}
          state={state}
        />
        <FormActions label="Save category" />
      </Form>
    )
  }
}
