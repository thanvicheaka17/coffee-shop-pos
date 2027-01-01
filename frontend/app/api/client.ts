import { ApiError, readApiError, SessionExpiredError } from './errors.ts'
import type { TokenStore } from './token-store.ts'
import type { Tokens } from './types.ts'

const TIMEOUT_MS = 15_000

export type QueryValue = string | number | boolean | null | undefined

export interface RequestOptions {
  query?: Record<string, QueryValue>
  body?: unknown
  headers?: Record<string, string>
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface ApiConnection {
  login(username: string, password: string): Promise<string>
  logout(authId: string): Promise<void>
  /** A token that works now, for a connection that is not a normal request. */
  accessToken(authId: string): Promise<string>
  request<T>(authId: string, method: string, path: string, options?: RequestOptions): Promise<T>
}

/** The only place that talks to FastAPI: adds tokens, refreshes them and normalizes errors. */
export function createApiConnection(
  baseUrl: string,
  tokens: TokenStore,
  fetchApi: Fetch = fetch,
): ApiConnection {
  // Using a refresh token twice ends the session, so parallel requests share one refresh.
  let refreshes = new Map<string, Promise<Tokens>>()

  async function send(method: string, path: string, token?: string, options: RequestOptions = {}) {
    let url = new URL(baseUrl + path)
    for (let [key, value] of Object.entries(options.query ?? {})) {
      if (value != null && value !== '') url.searchParams.set(key, String(value))
    }
    let headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
    if (token) headers.Authorization = `Bearer ${token}`
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    try {
      return await fetchApi(url.href, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      console.error(`API request failed: ${method} ${path}`, error)
      throw new ApiError(503, 'The server cannot be reached. Please try again.')
    }
  }

  async function refresh(authId: string, used: string): Promise<Tokens> {
    let current = await tokens.get(authId)
    if (!current) throw new SessionExpiredError()
    if (current.access_token !== used) return current // Another request already refreshed.

    let response = await send('POST', '/auth/refresh', current.refresh_token)
    if (response.status === 401) {
      await tokens.delete(authId)
      throw new SessionExpiredError()
    }
    if (!response.ok) throw await readApiError(response)
    let { access_token, refresh_token } = (await response.json()) as Tokens
    let next = { access_token, refresh_token }
    await tokens.set(authId, next)
    return next
  }

  function refreshOnce(authId: string, used: string): Promise<Tokens> {
    let running = refreshes.get(authId)
    if (!running) {
      running = refresh(authId, used).finally(() => refreshes.delete(authId))
      refreshes.set(authId, running)
    }
    return running
  }

  async function request<T>(
    authId: string,
    method: string,
    path: string,
    options?: RequestOptions,
  ): Promise<T> {
    let current = await tokens.get(authId)
    if (!current) throw new SessionExpiredError()
    let response = await send(method, path, current.access_token, options)
    if (response.status === 401) {
      current = await refreshOnce(authId, current.access_token)
      response = await send(method, path, current.access_token, options)
      if (response.status === 401) {
        await tokens.delete(authId)
        throw new SessionExpiredError()
      }
    }
    if (!response.ok) throw await readApiError(response)
    return (response.status === 204 ? undefined : await response.json()) as T
  }

  return {
    request,
    async accessToken(authId) {
      await request(authId, 'GET', '/auth/me') // Refreshes the token when it has expired.
      let current = await tokens.get(authId)
      if (!current) throw new SessionExpiredError()
      return current.access_token
    },
    async login(username, password) {
      let response = await send('POST', '/auth/login', undefined, { body: { username, password } })
      if (!response.ok) throw await readApiError(response)
      let { access_token, refresh_token } = (await response.json()) as Tokens
      let authId = crypto.randomUUID()
      await tokens.set(authId, { access_token, refresh_token })
      return authId
    },
    async logout(authId) {
      try {
        await request(authId, 'POST', '/auth/logout')
      } catch (error) {
        // The browser is signed out either way.
        if (!(error instanceof SessionExpiredError || error instanceof ApiError)) throw error
      } finally {
        await tokens.delete(authId)
      }
    },
  }
}
