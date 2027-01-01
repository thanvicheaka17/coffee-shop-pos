import type { Middleware } from 'remix/router'
import type { RemixNode } from 'remix/component'

import { Document } from '../actions/document.tsx'
import { ApiError } from '../api/errors.ts'
import { routes } from '../routes.ts'
import { wantsJson } from './app.ts'

const TITLES: Record<number, string> = {
  403: 'Not allowed',
  404: 'Not found',
  503: 'Server unavailable',
}

/** Turns API errors that no page handled into an error page, or JSON for the POS screen. */
export function apiErrors(): Middleware {
  return async (context, next) => {
    try {
      return await next()
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (wantsJson(context.request)) {
        return Response.json({ error: error.message }, { status: error.status })
      }
      let { render } = context as unknown as {
        render(node: RemixNode, init: ResponseInit): Promise<Response> | Response
      }
      // An invalid id in the URL is a 422 in the API, but simply a missing page here.
      let status = context.request.method === 'GET' && error.status === 422 ? 404 : error.status
      return render(
        <Document title={TITLES[status] ?? 'Error'}>
          <main class="grid min-h-screen place-items-center p-4">
            <div class="card grid max-w-md gap-4 p-8 text-center">
              <h1>{TITLES[status] ?? 'Something went wrong'}</h1>
              <p role="alert">{status === 404 ? 'This page does not exist.' : error.message}</p>
              <a class="btn btn-primary" href={routes.home.href()} data-rmx-document>
                Back to start
              </a>
            </div>
          </main>
        </Document>,
        { status },
      )
    }
  }
}
