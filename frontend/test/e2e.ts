import { createTestServer } from 'remix/node-fetch-server/test'
import { createMemorySessionStorage } from 'remix/session-storage/memory'
import type { TestContext } from 'remix/test'

import { createApiConnection } from '../app/api/client.ts'
import { createMemoryTokenStore } from '../app/api/token-store.ts'
import { createAppRouter } from '../app/router.ts'

// The tests create real records. Point them at a backend with a throwaway database.
const { E2E_API_URL, E2E_USERNAME, E2E_PASSWORD } = process.env
if (!E2E_API_URL || !E2E_USERNAME || !E2E_PASSWORD) {
  throw new Error('Set E2E_API_URL, E2E_USERNAME and E2E_PASSWORD. See README.md.')
}
const apiUrl = E2E_API_URL
export const USERNAME = E2E_USERNAME
export const PASSWORD = E2E_PASSWORD

export async function openApp(t: TestContext) {
  let connection = createApiConnection(apiUrl, createMemoryTokenStore())
  let router = createAppRouter(connection, createMemorySessionStorage())
  let page = await t.serve(await createTestServer(router.fetch))
  page.setDefaultTimeout(4000)
  let problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  return {
    page,
    problems,
    /** The open pop-up. Closed ones are not in the accessibility tree. */
    dialog: page.getByRole('dialog'),
    button: (name: string | RegExp) => page.getByRole('button', { name }),
    status: (text: string) => page.getByRole('status').filter({ hasText: text }).waitFor(),
  }
}
