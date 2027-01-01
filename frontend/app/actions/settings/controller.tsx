import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import type {
  Currency,
  CurrencyDisplay,
  KhrRoundingRule,
  PaperSize,
  ShopSettings,
} from '../../api/types.ts'
import { ApiError } from '../../api/errors.ts'
import { ApiKey, can, requirePermission, UserKey } from '../../middleware/app.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import {
  Checkbox,
  Field,
  Form,
  readOptional,
  readText,
  Select,
  submitForm,
  Switch,
  type FormState,
} from '../../ui/components.tsx'
import { Layout } from '../../ui/layout.tsx'

export default createController(routes.settings, {
  actions: {
    index: (context) => renderPage(context),
    async action(context) {
      requirePermission(context, 'settings.manage')
      let state = await submitForm('settings', context.formData, () =>
        context.get(ApiKey).settings.update(readSettings(context.formData)),
      )
      if (state) return renderPage(context, state)
      let message = 'Settings saved.'
      if (context.formData.has('update_khr_prices')) {
        try {
          await context.get(ApiKey).settings.updateKhrPrices()
          message = 'Settings saved, and all KHR prices updated.'
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
          context.session.flash(
            'error',
            `The settings were saved, but the KHR prices were not updated. ${error.message}`,
          )
          return redirect(routes.settings.index.href(), 303)
        }
      }
      context.session.flash('success', message)
      return redirect(routes.settings.index.href(), 303)
    },
  },
})

async function renderPage(context: AppContext, state?: FormState) {
  requirePermission(context, 'settings.manage')
  let settings = await context.get(ApiKey).settings.get()
  let user = context.get(UserKey)
  let canUpdatePrices = can(user, 'products.manage') && can(user, 'modifiers.manage')
  return context.render(
    <SettingsPage settings={settings} canUpdatePrices={canUpdatePrices} state={state} />,
    {
      status: state?.error.status ?? 200,
    },
  )
}

// The API checks the values of the select boxes.
function readSettings(form: FormData): ShopSettings {
  return {
    shop_name: readOptional(form, 'shop_name'),
    shop_address: readOptional(form, 'shop_address'),
    shop_phone: readOptional(form, 'shop_phone'),
    default_currency: readText(form, 'default_currency') as Currency,
    supported_currencies: (['USD', 'KHR'] as const).filter((item) => form.has(`supports_${item}`)),
    currency_display: readText(form, 'currency_display') as CurrencyDisplay,
    khr_rate: Number(readText(form, 'khr_rate')),
    khr_rounding_rule: readText(form, 'khr_rounding_rule') as KhrRoundingRule,
    product_options: form.has('product_options'),
    receipt_paper_size: readText(form, 'receipt_paper_size') as PaperSize,
    order_prefix: readText(form, 'order_prefix'),
    timezone: readText(form, 'timezone'),
  }
}

function SettingsPage(
  handle: Handle<{ settings: ShopSettings; canUpdatePrices: boolean; state?: FormState }>,
) {
  return () => {
    let { settings, canUpdatePrices, state } = handle.props
    let same = (values: string[]) => values.map((value) => ({ value, label: value }))
    return (
      <Layout title="Settings">
        <section class="card max-w-2xl">
          <Form action={routes.settings.action.href()} state={state}>
            <Field
              label="Shop name"
              name="shop_name"
              value={settings.shop_name}
              state={state}
              maxLength={150}
            />
            <Field
              label="Shop address"
              name="shop_address"
              value={settings.shop_address}
              state={state}
              maxLength={500}
              multiline
            />
            <Field
              label="Shop phone"
              name="shop_phone"
              value={settings.shop_phone}
              state={state}
              maxLength={100}
            />
            <fieldset>
              <legend class="text-sm font-medium">Supported currencies</legend>
              <div class="flex gap-6">
                {(['USD', 'KHR'] as const).map((currency) => (
                  <Checkbox
                    key={currency}
                    label={currency}
                    name={`supports_${currency}`}
                    checked={settings.supported_currencies.includes(currency)}
                    state={state}
                  />
                ))}
              </div>
            </fieldset>
            <fieldset class="grid gap-2 rounded-xl p-4 ring-1 ring-ink-200">
              <legend class="sr-only">KHR rate</legend>
              <Field
                label="KHR rate (riel for 1 USD)"
                name="khr_rate"
                type="number"
                min={1}
                max={100000}
                value={settings.khr_rate}
                state={state}
                required
              />
              <p class="text-sm text-ink-600">
                Fills in the KHR price when you type a USD price, rounded to 100 riel.
              </p>
              {canUpdatePrices && (
                <Checkbox
                  label="Also update all existing KHR prices, including those changed by hand"
                  name="update_khr_prices"
                  checked={false}
                  state={state}
                />
              )}
            </fieldset>
            <div class="grid gap-4 sm:grid-cols-2">
              <Select
                label="Default currency"
                name="default_currency"
                value={settings.default_currency}
                state={state}
                options={same(['USD', 'KHR'])}
              />
              <Select
                label="Show amounts with"
                name="currency_display"
                value={settings.currency_display}
                state={state}
                options={[
                  { value: 'symbol', label: 'Symbol ($, ៛)' },
                  { value: 'code', label: 'Code (USD, KHR)' },
                ]}
              />
              <Select
                label="KHR rounding of the total"
                name="khr_rounding_rule"
                value={settings.khr_rounding_rule}
                state={state}
                options={[
                  { value: 'none', label: 'No rounding' },
                  { value: 'nearest_100', label: 'Nearest 100' },
                  { value: 'up_100', label: 'Up to 100' },
                  { value: 'down_100', label: 'Down to 100' },
                ]}
              />
              <Select
                label="Receipt paper"
                name="receipt_paper_size"
                value={settings.receipt_paper_size}
                state={state}
                options={same(['58mm', '80mm'])}
              />
              <Field
                label="Order number prefix"
                name="order_prefix"
                value={settings.order_prefix}
                state={state}
                required
                pattern="[A-Z0-9]{1,10}"
                title="1 to 10 capital letters or digits"
              />
              <Field
                label="Default time zone"
                name="timezone"
                value={settings.timezone}
                state={state}
                required
              />
            </div>
            <Switch
              label="Variants and modifiers"
              name="product_options"
              hint="Sell sizes such as Large, and extras such as oat milk. Turning this off hides them everywhere, but deletes nothing."
              checked={settings.product_options}
              state={state}
            />
            <button class="btn btn-primary justify-self-start" type="submit">
              Save settings
            </button>
          </Form>
        </section>
      </Layout>
    )
  }
}
