// The project has one .env, in the parent folder. In Docker, docker-compose.yml passes the values.
try {
  process.loadEnvFile('../.env')
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const isProduction = process.env.NODE_ENV === 'production'

if (isProduction && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET is required in production')
}

export const config = {
  apiUrl: (process.env.API_URL || 'http://localhost:8101/api').replace(/\/+$/, ''),
  sessionSecret: process.env.SESSION_SECRET || 'development-only-secret',
  sessionDir: process.env.SESSION_DIR || './node_modules/.cache/sessions',
  /** Product photos. */
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  trustProxy: process.env.TRUST_PROXY === '1',
}
