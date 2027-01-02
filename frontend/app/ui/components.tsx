import type { Handle, RemixNode } from 'remix/component'
import { getContext } from 'remix/middleware/async-context'
import { getCsrfToken } from 'remix/middleware/csrf'

import { ApiError } from '../api/errors.ts'
import type { OrderStatus } from '../api/types.ts'
import { CLEAR, listParams } from '../middleware/filters.ts'
import { PAGE_SIZES, pageNumbers } from './pages.ts'
import { formatDate } from './dates.ts'
import { Icon, type IconName } from './public/icon.tsx'
import { initials } from './public/initials.ts'

/** What a failed form needs to show the user's input and the errors again. */
export interface FormState {
  id: string
  values: Record<string, string>
  error: ApiError
}

/** Runs an API change. Returns the form state when the API rejects the input. */
export async function submitForm(
  id: string,
  formData: FormData,
  save: () => Promise<unknown>,
): Promise<FormState | undefined> {
  try {
    await save()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === 403 || error.status === 404) throw error
    let values: Record<string, string> = {}
    for (let [name, value] of formData) {
      if (typeof value === 'string' && name !== 'password' && name !== '_csrf') values[name] = value
    }
    return { id, values, error }
  }
}

export function readText(formData: FormData, name: string): string {
  let value = formData.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

export function readOptional(formData: FormData, name: string): string | null {
  return readText(formData, name) || null
}

type FormProps = {
  action: string
  state?: FormState
  /** For a form in a list's dialog: go back to the list, not to the item's own page. */
  fromList?: boolean
  class?: string
  children?: RemixNode
}

export const isFromList = (formData: FormData) => formData.has('from_list')

/** A POST form with its CSRF token and API error. entry.ts blocks double submits. */
export function Form(handle: Handle<FormProps>) {
  return () => {
    let { action, state, fromList, children } = handle.props
    return (
      <form
        method="post"
        action={action}
        class={handle.props.class ?? 'grid gap-4'}
        data-rmx-document
      >
        <input type="hidden" name="_csrf" value={getCsrfToken(getContext())} />
        {fromList && <input type="hidden" name="from_list" value="1" />}
        {state && <Alert>{state.error.message}</Alert>}
        {children}
      </form>
    )
  }
}

/**
 * A pop-up form. entry.ts opens it from a button with the same id in `data-dialog`,
 * or right away with `open`, to show the errors of a failed save.
 */
export function Dialog(
  handle: Handle<{
    id: string
    title: string
    open?: boolean
    wide?: boolean
    children?: RemixNode
  }>,
) {
  return () => {
    let { id, title, open, wide, children } = handle.props
    return (
      <dialog
        id={id}
        class={`modal ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
        aria-labelledby={`${id}-title`}
        data-open={open ? '' : undefined}
      >
        <div class="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-ink-200 bg-white py-3 pr-3 pl-6">
          <h2 id={`${id}-title`} class="text-lg">
            {title}
          </h2>
          <button class="icon-btn" type="button" data-close aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div class="px-6 pt-5">{children}</div>
      </dialog>
    )
  }
}

/** The end of a form. Cancel only shows inside a dialog. */
export function FormActions(handle: Handle<{ label: string }>) {
  return () => (
    <div class="form-actions">
      <button class="btn" type="button" data-close>
        Cancel
      </button>
      <button class="btn btn-primary" type="submit">
        {handle.props.label}
      </button>
    </div>
  )
}

/** Opens the dialog of a "New …" form. */
export function NewButton(handle: Handle<{ dialog: string; label: string; quiet?: boolean }>) {
  return () => (
    <button
      class={`btn ${handle.props.quiet ? '' : 'btn-primary'}`}
      type="button"
      data-dialog={handle.props.dialog}
      aria-haspopup="dialog"
    >
      <Icon name="plus" />
      {handle.props.label}
    </button>
  )
}

/** Opens the edit dialog of a list row. */
export function EditButton(handle: Handle<{ name: string; dialog: string }>) {
  return () => (
    <button
      class="btn btn-small"
      type="button"
      data-dialog={handle.props.dialog}
      aria-haspopup="dialog"
      aria-label={`Edit ${handle.props.name}`}
    >
      <Icon name="edit" class="size-4" />
      <span class="max-sm:hidden">Edit</span>
    </button>
  )
}

/** Asks first, then deletes. `icon` is the small version for a list row. */
export function DeleteButton(
  handle: Handle<{ action: string; name: string; note?: string; icon?: boolean }>,
) {
  return () => {
    let { action, name, note, icon } = handle.props
    let id = `${handle.id}-delete`
    return (
      <>
        {icon ? (
          <button
            class="icon-btn hover:bg-red-50 hover:text-red-700"
            type="button"
            data-dialog={id}
            aria-haspopup="dialog"
            aria-label={`Delete ${name}`}
            title="Delete"
          >
            <Icon name="trash" />
          </button>
        ) : (
          <button class="btn btn-danger" type="button" data-dialog={id} aria-haspopup="dialog">
            <Icon name="trash" />
            Delete
          </button>
        )}
        <dialog
          id={id}
          class="modal max-w-sm"
          role="alertdialog"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-note`}
        >
          <Form action={action} class="grid justify-items-center gap-2 p-6 text-center">
            <span class="mb-2 grid size-14 place-items-center rounded-full bg-red-50 text-red-700">
              <Icon name="trash" class="size-7" />
            </span>
            <h2 id={`${id}-title`} class="text-lg text-balance break-words">
              Delete {name}?
            </h2>
            <p id={`${id}-note`} class="text-sm text-balance text-ink-600">
              {note} This can’t be undone.
            </p>
            <div class="mt-4 grid w-full grid-cols-2 gap-2">
              <button class="btn" type="button" data-close>
                Cancel
              </button>
              <button class="btn btn-delete" type="submit">
                Delete
              </button>
            </div>
          </Form>
        </dialog>
      </>
    )
  }
}

/** A photo, or the initials when there is none. */
export function Thumb(handle: Handle<{ name: string; src?: string | null; round?: boolean }>) {
  return () => {
    let { name, src, round } = handle.props
    let shape = `size-11 shrink-0 ${round ? 'rounded-full' : 'rounded-xl'}`
    return src ? (
      <img class={`${shape} bg-ink-100 object-cover`} src={src} alt="" loading="lazy" />
    ) : (
      <span
        aria-hidden="true"
        class={`${shape} grid place-items-center bg-brand-100 text-sm font-semibold text-brand-800`}
      >
        {initials(name)}
      </span>
    )
  }
}

type FieldProps = {
  label: string
  name: string
  value?: string | number | null
  state?: FormState
  type?: 'text' | 'search' | 'email' | 'tel' | 'number' | 'date' | 'password'
  required?: boolean
  pattern?: string
  title?: string
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  autoComplete?: string
  placeholder?: string
  multiline?: boolean
  'data-khr-from'?: string
  'data-khr-rate'?: number
}

export function Field(handle: Handle<FieldProps>) {
  return () => {
    let { label, name, value, state, multiline, type = 'text', ...rest } = handle.props
    let error = state?.error.fieldErrors[name]
    let shared = {
      id: `${handle.id}-input`,
      name,
      class: 'input',
      defaultValue: String(state?.values[name] ?? value ?? ''),
      'aria-invalid': error ? (true as const) : undefined,
      'aria-describedby': error ? `${handle.id}-error` : undefined,
    }
    return (
      <div class="grid content-start gap-1.5">
        <label class="text-sm font-semibold" htmlFor={shared.id}>
          {label}
          {rest.required && <span aria-hidden="true"> *</span>}
        </label>
        {multiline ? (
          <textarea {...shared} rows={3} required={rest.required} maxLength={rest.maxLength} />
        ) : (
          // The JSX types want one literal type per input, but every type here is allowed.
          <input {...shared} {...rest} type={type as 'text'} />
        )}
        {error && (
          <p id={shared['aria-describedby']} class="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    )
  }
}

export function PriceField(
  handle: Handle<{
    label: string
    name: string
    value?: string | null
    state?: FormState
    required?: boolean
    /** For a KHR amount that follows a USD field. */
    'data-khr-from'?: string
    'data-khr-rate'?: number
  }>,
) {
  return () => (
    <Field
      {...handle.props}
      pattern="\d{1,12}(\.\d{1,2})?"
      title="An amount of 0 or more, with at most two decimals"
    />
  )
}

export function Select(
  handle: Handle<{
    label: string
    name: string
    value?: string | null
    state?: FormState
    required?: boolean
    options: { value: string; label: string }[]
  }>,
) {
  return () => {
    let { label, name, value, state, required, options } = handle.props
    return (
      <label class="label content-start">
        <span>
          {label}
          {required && <span aria-hidden="true"> *</span>}
        </span>
        <select
          class="input"
          name={name}
          required={required}
          defaultValue={state?.values[name] ?? value ?? ''}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    )
  }
}

export function Checkbox(
  handle: Handle<{ label: string; name: string; checked: boolean; state?: FormState }>,
) {
  return () => {
    let { label, name, checked, state } = handle.props
    return (
      <label class="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          class="size-5 accent-brand-700"
          name={name}
          defaultChecked={state ? state.values[name] === 'on' : checked}
        />
        {label}
      </label>
    )
  }
}

/** A choice that is on or off, with what it does. */
export function Switch(
  handle: Handle<{
    label: string
    name: string
    hint: string
    checked: boolean
    state?: FormState
  }>,
) {
  return () => {
    let { label, name, hint, checked, state } = handle.props
    return (
      <label class="col-span-full flex cursor-pointer items-center gap-4 rounded-xl px-4 py-3 ring-1 ring-ink-200 transition-colors hover:ring-ink-500 has-checked:bg-brand-50 has-checked:ring-brand-200">
        <span class="min-w-0 flex-1 text-sm">
          <span class="block font-semibold">{label}</span>
          <span class="block text-ink-600">{hint}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          name={name}
          defaultChecked={state ? state.values[name] === 'on' : checked}
        />
      </label>
    )
  }
}

/** The `is_active` choice of a form. */
export function ActiveSwitch(
  handle: Handle<{ hint: string; checked: boolean; state?: FormState }>,
) {
  return () => <Switch label="Active" name="is_active" {...handle.props} />
}

export function Alert(handle: Handle<{ success?: boolean; children?: RemixNode }>) {
  return () => (
    <p
      role={handle.props.success ? 'status' : 'alert'}
      class={`rounded-xl border px-4 py-3 text-sm font-medium ${
        handle.props.success
          ? 'border-brand-200 bg-brand-50 text-brand-900'
          : 'border-red-200 bg-red-50 text-red-900'
      }`}
    >
      {handle.props.children}
    </p>
  )
}

export function Empty(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <p class="rounded-2xl border border-dashed border-ink-300 px-4 py-14 text-center text-sm text-ink-600">
      {handle.props.children}
    </p>
  )
}

/** A moment in the user's time zone. */
export function Time(handle: Handle<{ iso: string; timeZone: string }>) {
  return () => (
    <time dateTime={handle.props.iso}>{formatDate(handle.props.iso, handle.props.timeZone)}</time>
  )
}

/** The body of a table without rows. Wide enough for every table. */
export function EmptyRow(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <tr class="hover:bg-transparent">
      <td colSpan={12} class="h-40 text-center text-ink-600">
        {handle.props.children}
      </td>
    </tr>
  )
}

const STATUS_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-900 ring-amber-300',
  preparing: 'bg-sky-50 text-sky-900 ring-sky-300',
  ready: 'bg-violet-50 text-violet-900 ring-violet-300',
  completed: 'bg-brand-50 text-brand-800 ring-brand-200',
  cancelled: 'bg-red-50 text-red-800 ring-red-200',
}

export function StatusBadge(handle: Handle<{ status: OrderStatus }>) {
  return () => (
    <span class={`badge capitalize ${STATUS_STYLES[handle.props.status]}`}>
      {handle.props.status}
    </span>
  )
}

export function ActiveBadge(handle: Handle<{ active: boolean }>) {
  return () => (
    <span
      class={`badge ${handle.props.active ? STATUS_STYLES.completed : 'bg-red-50 text-red-600 ring-red-300'}`}
    >
      {handle.props.active ? 'Active' : 'Inactive'}
    </span>
  )
}

/** Search and filters of a list. middleware/filters.ts remembers them. */
export function Filters(handle: Handle<{ action: string; children?: RemixNode }>) {
  return () => (
    <form
      method="get"
      action={handle.props.action}
      data-rmx-document
      class="card mb-4 grid items-end gap-3 p-4 sm:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]"
    >
      {handle.props.children}
      <div class="flex gap-2">
        <button class="btn" type="submit">
          <Icon name="search" class="size-4" />
          Apply
        </button>
        {[...listParams(handle.props.action).keys()].some((name) => name !== 'page' && name !== 'show') && (
          <a class="btn btn-quiet" href={handle.props.action + CLEAR} data-rmx-document>
            Clear
          </a>
        )}
      </div>
    </form>
  )
}

export function Pagination(
  // `action` is the list's own address, for pages that also answer to other ones.
  // The user chooses the number of rows here, so the list must use `readPageSize`.
  handle: Handle<{ page: number; page_size: number; total: number; action?: string }>,
) {
  return () => {
    let { page, page_size, total, action } = handle.props
    let pages = Math.max(1, Math.ceil(total / page_size))
    let path = action ?? getContext().url.pathname
    let href = (target: number) => {
      let params = listParams(path)
      params.set('page', String(target))
      return `${path}?${params}`
    }
    // `page` can be past the end, after the last item of the last page is deleted.
    let step = (label: string, target: number, enabled: boolean, icon: IconName) => {
      let content = (
        <>
          {icon === 'left' && <Icon name="left" class="size-4" />}
          <span class="max-sm:sr-only">{label}</span>
          {icon === 'right' && <Icon name="right" class="size-4" />}
        </>
      )
      return enabled ? (
        <a class="page" href={href(target)} data-rmx-document>
          {content}
        </a>
      ) : (
        <span class="page" aria-disabled="true">
          {content}
        </span>
      )
    }
    let first = (page - 1) * page_size + 1
    let last = Math.min(page * page_size, total)
    return (
      <nav
        aria-label="Pages"
        class="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
      >
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-ink-600">
          <form method="get" action={path} data-rmx-document>
            {[...listParams(path)]
              .filter(([name]) => name !== 'page' && name !== 'show')
              .map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
            <label class="flex items-center gap-2">
              Show
              <select class="input w-auto" name="show" autocomplete="off" data-auto-submit>
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size} selected={size === page_size}>
                    {size}
                  </option>
                ))}
              </select>
              rows
            </label>
          </form>
          <p>{first <= last ? `Showing ${first} to ${last} of ${total}` : `${total} in total`}</p>
        </div>
        <div class="flex items-center gap-1">
          {step('Previous', Math.min(page - 1, pages), page > 1, 'left')}
          {pageNumbers(page, pages).map((number, index) =>
            number === null ? (
              <span key={`gap-${index}`} class="w-6 text-center text-ink-500">
                …
              </span>
            ) : (
              <a
                key={number}
                class="page"
                href={href(number)}
                data-rmx-document
                aria-label={`Page ${number}`}
                aria-current={number === page ? 'page' : undefined}
              >
                {number}
              </a>
            ),
          )}
          {step('Next', page + 1, page < pages, 'right')}
        </div>
      </nav>
    )
  }
}

export function readPage(params: URLSearchParams): number {
  let page = Number(params.get('page'))
  return Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1
}
