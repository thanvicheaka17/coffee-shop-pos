import * as fs from 'node:fs/promises'
import * as path from 'node:path'

import type { Tokens } from './types.ts'

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export interface TokenStore {
  get(id: string): Promise<Tokens | null>
  set(id: string, tokens: Tokens): Promise<void>
  delete(id: string): Promise<void>
}

export function createMemoryTokenStore(): TokenStore {
  let tokens = new Map<string, Tokens>()
  return {
    get: async (id) => tokens.get(id) ?? null,
    set: async (id, value) => void tokens.set(id, value),
    delete: async (id) => void tokens.delete(id),
  }
}

/**
 * Keeps API tokens on the server, outside the session data. Refresh tokens work only once, so a
 * slow request that saves its older copy of the session must never bring back a used token.
 */
export function createFsTokenStore(directory: string): TokenStore {
  let root = path.resolve(directory)
  let file = (id: string) => {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid token id')
    return path.join(root, `${id}.json`)
  }

  async function removeOld() {
    for (let name of await fs.readdir(root)) {
      if (!/^[0-9a-f-]{36}\.json$/.test(name)) continue
      let target = path.join(root, name)
      let stats = await fs.stat(target).catch(() => null)
      if (stats && Date.now() - stats.mtimeMs > MAX_AGE_MS) await fs.rm(target, { force: true })
    }
  }

  return {
    async get(id) {
      try {
        return JSON.parse(await fs.readFile(file(id), 'utf-8')) as Tokens
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },
    async set(id, tokens) {
      let target = file(id)
      await fs.mkdir(root, { recursive: true, mode: 0o700 })
      let temporary = `${target}.${crypto.randomUUID()}.tmp`
      await fs.writeFile(temporary, JSON.stringify(tokens), { mode: 0o600 })
      await fs.rename(temporary, target)
      await removeOld()
    },
    async delete(id) {
      await fs.rm(file(id), { force: true })
    },
  }
}
