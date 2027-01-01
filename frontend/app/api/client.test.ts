import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { createApiConnection, type Fetch } from './client.ts'
import { ApiError, SessionExpiredError } from './errors.ts'
import { createMemoryTokenStore } from './token-store.ts'

const tokens = (n: number) => ({ access_token: `access${n}`, refresh_token: `refresh${n}` })

async function setup(fetchApi: Fetch) {
  let store = createMemoryTokenStore()
  await store.set('me', tokens(1))
  return { store, connection: createApiConnection('http://api.test/api', store, fetchApi) }
}

const bearer = (init: RequestInit) => (init.headers as Record<string, string>).Authorization

describe('API client', () => {
  it('refreshes once for parallel requests and repeats them', async () => {
    let refreshes: string[] = []
    let { store, connection } = await setup(async (url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshes.push(bearer(init))
        await new Promise((resolve) => setTimeout(resolve, 10))
        return Response.json(tokens(2))
      }
      return bearer(init) === 'Bearer access2'
        ? Response.json({ ok: true })
        : Response.json({ detail: 'expired' }, { status: 401 })
    })
    let results = await Promise.all([1, 2, 3].map(() => connection.request('me', 'GET', '/x')))
    assert.equal(results.length, 3)
    assert.deepEqual(refreshes, ['Bearer refresh1'])
    assert.deepEqual(await store.get('me'), tokens(2))
  })

  it('ends the session when the refresh token is rejected', async () => {
    let { store, connection } = await setup(async () => Response.json({}, { status: 401 }))
    await assert.rejects(connection.request('me', 'GET', '/x'), SessionExpiredError)
    assert.equal(await store.get('me'), null)
  })

  it('keeps the session when the API is down during a refresh', async () => {
    let { store, connection } = await setup(async (url) =>
      Response.json({}, { status: url.endsWith('/auth/refresh') ? 500 : 401 }),
    )
    await assert.rejects(connection.request('me', 'GET', '/x'), ApiError)
    assert.deepEqual(await store.get('me'), tokens(1))
  })

  it('normalizes validation errors and hides server errors', async () => {
    let response = Response.json(
      { detail: [{ loc: ['body', 'phone'], msg: 'Bad phone', type: 'x' }] },
      { status: 422 },
    )
    let { connection } = await setup(async () => response)
    let error = await connection.request('me', 'POST', '/x').then(
      () => null,
      (error: ApiError) => error,
    )
    assert.deepEqual(error?.fieldErrors, { phone: 'Bad phone' })

    response = Response.json({ detail: 'SQL secret' }, { status: 500 })
    await assert.rejects(connection.request('me', 'GET', '/x'), /The server had a problem/)
  })
})
