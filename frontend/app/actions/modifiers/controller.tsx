import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import type {
  Modifier,
  ModifierGroup,
  ModifierGroupInput,
  ModifierInput,
  Page,
} from '../../api/types.ts'
import { ApiKey, requirePermission } from '../../middleware/app.ts'
import { listParams } from '../../middleware/filters.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import {
  ActiveBadge,
  ActiveSwitch,
  Checkbox,
  Dialog,
  EditButton,
  EmptyRow,
  Field,
  Filters,
  Form,
  FormActions,
  isFromList,
  NewButton,
  Pagination,
  PriceField,
  readPage,
  readText,
  Select,
  submitForm,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'
import { firstRow, readPageSize } from '../../ui/pages.ts'

export default createController(routes.modifiers, {
  actions: {
    index: (context) => renderList(context),
    async create(context) {
      requirePermission(context, 'modifiers.manage')
      let group: ModifierGroup | undefined
      let state = await submitForm('new', context.formData, async () => {
        group = await context.get(ApiKey).modifierGroups.create(readGroup(context.formData))
      })
      if (state || !group) return renderList(context, state)
      context.session.flash('success', 'Modifier group created. Now add its options.')
      return redirect(routes.modifiers.edit.href({ groupId: group.id }), 303)
    },
    edit: (context) => renderGroup(context, context.params.groupId),
    async update(context) {
      requirePermission(context, 'modifiers.manage')
      let { groupId } = context.params
      let fromList = isFromList(context.formData)
      let state = await submitForm(fromList ? groupId : 'group', context.formData, () =>
        context.get(ApiKey).modifierGroups.update(groupId, readGroup(context.formData)),
      )
      if (!fromList) return finish(context, groupId, 'Modifier group saved.', state)
      if (state) return renderList(context, state)
      context.session.flash('success', 'Modifier group saved.')
      return redirect(routes.modifiers.index.href(), 303)
    },
    async createOption(context) {
      requirePermission(context, 'modifiers.manage')
      let { groupId } = context.params
      let state = await submitForm('new-option', context.formData, () =>
        context.get(ApiKey).modifierGroups.createOption(groupId, readOption(context.formData)),
      )
      return finish(context, groupId, 'Option created.', state)
    },
    async updateOption(context) {
      requirePermission(context, 'modifiers.manage')
      let { groupId, optionId } = context.params
      let state = await submitForm(optionId, context.formData, () =>
        context.get(ApiKey).modifiers.update(optionId, readOption(context.formData)),
      )
      return finish(context, groupId, 'Option saved.', state)
    },
  },
})

function finish(context: AppContext, groupId: string, message: string, state?: FormState) {
  if (state) return renderGroup(context, groupId, state)
  context.session.flash('success', message)
  return redirect(routes.modifiers.edit.href({ groupId }), 303)
}

async function renderList(context: AppContext, state?: FormState) {
  requirePermission(context, 'modifiers.manage')
  let params = listParams(routes.modifiers.index.href())
  let query = params.get('query')?.trim() ?? ''
  let groups = await context
    .get(ApiKey)
    .modifierGroups.list({ query, page: readPage(params), page_size: readPageSize(params) })
  return context.render(<GroupListPage groups={groups} query={query} state={state} />, {
    status: state?.error.status ?? 200,
  })
}

async function renderGroup(context: AppContext, groupId: string, state?: FormState) {
  requirePermission(context, 'modifiers.manage')
  let { modifierGroups, settings } = context.get(ApiKey)
  // The API has no endpoint for a single group.
  let [groups, options, shop] = await Promise.all([
    modifierGroups.all(),
    modifierGroups.options(groupId),
    settings.get(),
  ])
  let group = groups.find((group) => group.id === groupId)
  if (!group) throw new ApiError(404, 'Modifier group not found')
  return context.render(
    <GroupPage group={group} options={options} khrRate={shop.khr_rate} state={state} />,
    {
      status: state?.error.status ?? 200,
    },
  )
}

function readGroup(form: FormData): ModifierGroupInput {
  let max = readText(form, 'max_selection')
  return {
    name: readText(form, 'name'),
    selection_type: readText(form, 'selection_type') === 'multiple' ? 'multiple' : 'single',
    min_selection: Number(readText(form, 'min_selection') || 0),
    max_selection: max ? Number(max) : null,
    is_required: form.has('is_required'),
    is_active: form.has('is_active'),
  }
}

function readOption(form: FormData): ModifierInput {
  return {
    name: readText(form, 'name'),
    additional_price_usd: readText(form, 'additional_price_usd') || '0',
    additional_price_khr: readText(form, 'additional_price_khr') || '0',
    is_active: form.has('is_active'),
  }
}

function describe(group: ModifierGroup): string {
  let limit = group.selection_type === 'single' ? 1 : group.max_selection
  return `${group.is_required ? 'Required' : 'Optional'}, ${
    limit === null ? 'any number' : `at most ${limit}`
  }`
}

function GroupListPage(
  handle: Handle<{ groups: Page<ModifierGroup>; query: string; state?: FormState }>,
) {
  return () => {
    let { groups, query, state } = handle.props
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout
        title="Modifiers"
        actions={<NewButton dialog="new-group" label="New modifier group" />}
      >
        <Dialog id="new-group" title="New modifier group" open={state?.id === 'new'}>
          <GroupForm action={routes.modifiers.create.href()} state={stateOf('new')} />
        </Dialog>
        <Filters action={routes.modifiers.index.href()}>
          <Field label="Search" name="query" type="search" value={query} />
        </Filters>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Group</th>
                <th class="max-sm:hidden">Selection</th>
                <th>Status</th>
                <th>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.items.length === 0 && <EmptyRow>No modifier groups found.</EmptyRow>}
              {groups.items.map((group, index) => {
                let href = routes.modifiers.edit.href({ groupId: group.id })
                return (
                  <tr key={group.id}>
                    <td class="text-ink-600 tabular-nums">{firstRow(groups) + index}</td>
                    <td>
                      <a class="font-semibold hover:text-brand-700 hover:underline" href={href}>
                        {group.name}
                      </a>
                    </td>
                    <td class="max-sm:hidden">{describe(group)}</td>
                    <td>
                      <ActiveBadge active={group.is_active} />
                    </td>
                    <td class="w-0 pl-0">
                      <div class="row-actions">
                        <EditButton name={group.name} dialog={`edit-${group.id}`} />
                      </div>
                      <Dialog
                        id={`edit-${group.id}`}
                        title={`Edit ${group.name}`}
                        open={state?.id === group.id}
                      >
                        <a class="btn mb-4 w-full" href={href}>
                          Options and prices
                        </a>
                        <GroupForm
                          fromList
                          action={routes.modifiers.update.href({ groupId: group.id })}
                          group={group}
                          state={stateOf(group.id)}
                        />
                      </Dialog>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Pagination {...groups} action={routes.modifiers.index.href()} />
      </Layout>
    )
  }
}

function GroupPage(
  handle: Handle<{ group: ModifierGroup; khrRate: number; options: Modifier[]; state?: FormState }>,
) {
  return () => {
    let { group, options, khrRate, state } = handle.props
    let groupId = group.id
    let stateOf = (id: string) => (state?.id === id ? state : undefined)
    return (
      <Layout
        title={group.name}
        actions={
          <a class="btn" href={routes.modifiers.index.href()}>
            All modifiers
          </a>
        }
      >
        <div class="grid items-start gap-6 xl:grid-cols-2">
          <section class="card">
            <GroupForm
              action={routes.modifiers.update.href({ groupId })}
              group={group}
              state={stateOf('group')}
            />
          </section>
          <section class="card">
            <div class="flex items-center justify-between gap-3">
              <h2>Options</h2>
              <NewButton quiet dialog="new-option" label="Add option" />
            </div>
            <Dialog id="new-option" title="Add option" open={state?.id === 'new-option'}>
              <OptionForm
                khrRate={khrRate}
                action={routes.modifiers.createOption.href({ groupId })}
                state={stateOf('new-option')}
              />
            </Dialog>
            {options.length === 0 && <p class="mt-2 text-sm text-ink-600">No options yet.</p>}
            <ul class="mt-2 divide-y divide-ink-100">
              {options.map((option) => (
                <li key={option.id} class="flex items-center gap-3 py-2 text-sm">
                  <span class="flex-1 font-semibold">{option.name}</span>
                  <ActiveBadge active={option.is_active} />
                  <EditButton name={option.name} dialog={`edit-${option.id}`} />
                  <Dialog
                    id={`edit-${option.id}`}
                    title={`Edit ${option.name}`}
                    open={state?.id === option.id}
                  >
                    <OptionForm
                      khrRate={khrRate}
                      action={routes.modifiers.updateOption.href({ groupId, optionId: option.id })}
                      option={option}
                      state={stateOf(option.id)}
                    />
                  </Dialog>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Layout>
    )
  }
}

function GroupForm(
  handle: Handle<{
    action: string
    fromList?: boolean
    group?: ModifierGroup
    state?: FormState
  }>,
) {
  return () => {
    let { action, fromList, group, state } = handle.props
    return (
      <Form action={action} fromList={fromList} state={state}>
        <Field
          label="Name"
          name="name"
          value={group?.name}
          state={state}
          required
          maxLength={150}
        />
        <Select
          label="Selection"
          name="selection_type"
          value={group?.selection_type ?? 'single'}
          state={state}
          options={[
            { value: 'single', label: 'One option' },
            { value: 'multiple', label: 'Several options' },
          ]}
        />
        <div class="grid gap-4 sm:grid-cols-2">
          <Field
            label="Minimum selections"
            name="min_selection"
            type="number"
            min={0}
            value={group?.min_selection ?? 0}
            state={state}
          />
          <Field
            label="Maximum selections (blank for no limit)"
            name="max_selection"
            type="number"
            min={1}
            value={group?.max_selection}
            state={state}
          />
        </div>
        <Checkbox
          label="Required (needs a minimum of at least 1)"
          name="is_required"
          checked={group?.is_required ?? false}
          state={state}
        />
        <ActiveSwitch
          hint="Shown in the POS for its products"
          checked={group?.is_active ?? true}
          state={state}
        />
        <FormActions label="Save group" />
      </Form>
    )
  }
}

function OptionForm(
  handle: Handle<{ action: string; khrRate: number; option?: Modifier; state?: FormState }>,
) {
  return () => {
    let { action, khrRate, option, state } = handle.props
    return (
      <Form action={action} state={state} class="grid gap-4 sm:grid-cols-3">
        <Field
          label="Option name"
          name="name"
          value={option?.name}
          state={state}
          required
          maxLength={150}
        />
        <PriceField
          label="Extra USD"
          name="additional_price_usd"
          value={option?.additional_price_usd ?? '0.00'}
          state={state}
          required
        />
        <PriceField
          label="Extra KHR"
          name="additional_price_khr"
          data-khr-from="additional_price_usd"
          data-khr-rate={khrRate}
          value={option?.additional_price_khr ?? '0'}
          state={state}
          required
        />
        <ActiveSwitch
          hint="Can be chosen in the POS"
          checked={option?.is_active ?? true}
          state={state}
        />
        <FormActions label="Save option" />
      </Form>
    )
  }
}
