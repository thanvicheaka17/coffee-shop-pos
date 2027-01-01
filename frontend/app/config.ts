import { randomBytes } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The project has one .env, in the parent folder. In Docker, docker-compose.yml passes the values.
try {
  process.loadEnvFile('../.env')
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const sessionDir = process.env.SESSION_DIR || './node_modules/.cache/sessions'

export const config = {
  apiUrl: (process.env.API_URL || 'http://localhost:8101/api').replace(/\/+$/, ''),
  sessionSecret: loadSessionSecret(sessionDir),
  sessionDir,
  /** Product photos. */
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  trustProxy: process.env.TRUST_PROXY === '1',
}

/** Signs the session cookie. Created on the first start and kept with the sessions. */
function loadSessionSecret(directory: string): string {
  let file = join(directory, 'secret')
  try {
    return readFileSync(file, 'utf-8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  // Linking a finished file means that processes starting together all end up with the same secret.
  let temporary = `${file}.${randomBytes(8).toString('hex')}`
  writeFileSync(temporary, randomBytes(32).toString('hex'), { mode: 0o600 })
  try {
    linkSync(temporary, file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  } finally {
    rmSync(temporary, { force: true })
  }
  return readFileSync(file, 'utf-8')
}
