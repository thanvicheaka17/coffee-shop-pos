import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import { ApiError } from '../../api/errors.ts'
import { Connection, readAuthId, signIn } from '../../middleware/app.ts'
import { routes } from '../../routes.ts'
import { Alert, Form, readText, type FormState } from '../../ui/components.tsx'
import { Icon, type IconName } from '../../ui/public/icon.tsx'
import { Document } from '../document.tsx'

export default createController(routes.auth, {
  actions: {
    login(context) {
      if (readAuthId(context.session)) return redirect(routes.home.href(), 303)
      let error = context.session.get('error')
      return context.render(
        <LoginPage
          next={context.url.searchParams.get('next') ?? ''}
          notice={typeof error === 'string' ? error : undefined}
        />,
      )
    },
    async submit(context) {
      let form = context.formData
      let username = readText(form, 'username')
      let password = form.get('password')
      let next = readText(form, 'next')
      try {
        if (!username || typeof password !== 'string' || !password) {
          throw new ApiError(400, 'Enter your username and password.')
        }
        let connection = context.get(Connection)
        let previous = readAuthId(context.session)
        let authId = await connection.login(username, password)
        if (previous) await connection.logout(previous)
        signIn(context.session, authId)
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        let shown =
          error.status === 401 ? new ApiError(401, 'The username or password is wrong.') : error
        return context.render(
          <LoginPage next={next} state={{ id: 'login', values: { username }, error: shown }} />,
          { status: error.status },
        )
      }
      return redirect(safePath(next, context.url), 303)
    },
    async logout(context) {
      let authId = readAuthId(context.session)
      if (authId) await context.get(Connection).logout(authId)
      context.session.destroy()
      return redirect(routes.auth.login.href(), 303)
    },
  },
})

/** Only paths of this site, so a login link can never send someone elsewhere. */
function safePath(next: string, base: URL): string {
  let home = routes.home.href()
  if (!next.startsWith('/') || !URL.canParse(next, base.origin)) return home
  let url = new URL(next, base.origin)
  return url.origin === base.origin && !url.pathname.startsWith('//')
    ? url.pathname + url.search
    : home
}

function LoginPage(handle: Handle<{ next: string; notice?: string; state?: FormState }>) {
  return () => {
    let { next, notice, state } = handle.props
    return (
      <Document title="Sign in | Coffee Shop POS">
        <main class="grid min-h-screen max-lg:grid-rows-[auto_1fr] lg:grid-cols-[1fr_1.1fr]">
          <div class="relative flex items-end overflow-hidden bg-brand-950 p-6 max-lg:h-44 lg:p-12">
            <Icon
              name="cup"
              class="absolute -top-8 -right-10 size-64 text-brand-800 lg:top-1/2 lg:-right-24 lg:size-[34rem] lg:-translate-y-1/2"
            />
            <p class="relative text-3xl font-bold tracking-tight text-white lg:text-5xl">
              Coffee
              <br />
              Shop <span class="text-sun">POS</span>
            </p>
          </div>
          <div class="grid bg-ink-100 p-4 max-lg:content-start max-lg:pt-8 sm:p-8 lg:place-content-center">
            <div class="card mx-auto grid w-full max-w-md gap-6 p-6 sm:p-10 lg:w-[28rem]">
              <div class="grid gap-1">
                <h1>Sign in</h1>
                <p class="text-ink-600">Use your username and password to start.</p>
              </div>
              {notice && <Alert>{notice}</Alert>}
              <Form action={routes.auth.submit.href()} state={state} class="grid gap-5">
                <input type="hidden" name="next" value={next} />
                <LoginField
                  label="Username"
                  name="username"
                  icon="person"
                  value={String(state?.values.username ?? '')}
                  autoComplete="username"
                  autoFocus={!state}
                />
                {/* After a wrong password the username is kept, so typing goes on here. */}
                <LoginField
                  label="Password"
                  name="password"
                  type="password"
                  icon="key"
                  autoComplete="current-password"
                  autoFocus={Boolean(state)}
                />
                <button class="btn btn-primary mt-1 min-h-13 text-base" type="submit">
                  Sign in
                </button>
              </Form>
            </div>
          </div>
        </main>
      </Document>
    )
  }
}

function LoginField(
  handle: Handle<{
    label: string
    name: string
    icon: IconName
    type?: 'text' | 'password'
    value?: string
    autoComplete: 'username' | 'current-password'
    autoFocus: boolean
  }>,
) {
  return () => {
    let { label, name, icon, type = 'text', value, autoComplete, autoFocus } = handle.props
    return (
      <div class="grid gap-1.5">
        <label class="text-sm font-semibold" htmlFor={name}>
          {label}
        </label>
        <div class="relative">
          <Icon
            name={icon}
            class="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-500"
          />
          <input
            id={name}
            class="input min-h-13 pl-12 text-base"
            // The JSX types want one literal type per input.
            type={type as 'text'}
            name={name}
            defaultValue={value}
            required
            autoComplete={autoComplete}
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={autoFocus}
          />
        </div>
      </div>
    )
  }
}
