import * as http from 'node:http'
import * as https from 'node:https'
import type { Duplex } from 'node:stream'
import type { Cookie } from 'remix/cookie'
import type { SessionStorage } from 'remix/session'

import type { ApiConnection } from './api/client.ts'
import { ApiError, SessionExpiredError } from './api/errors.ts'
import { readAuthId } from './middleware/app.ts'
import { LIVE_PATHS } from './ui/public/live-path.ts'

/** The address of each WebSocket here, and the one of the Python API behind it. */
const UPSTREAM = new Map<string | undefined, string>([
  [LIVE_PATHS.dashboard, '/ws/dashboard'],
  [LIVE_PATHS.pos, '/ws/pos'],
])

interface LiveOptions {
  apiUrl: string
  connection: ApiConnection
  cookie: Cookie
  sessions: SessionStorage
}

/**
 * Connects the WebSockets of the dashboard and the POS to those of the Python API. They go through this server, so
 * that the browser needs no access token and no address of the API.
 *
 * Returns a function that closes every open connection.
 */
export function serveLive(server: http.Server | https.Server, options: LiveOptions): () => void {
  let open = new Set<Duplex>()

  server.on('upgrade', (request: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    open.add(socket)
    socket.on('close', () => open.delete(socket))
    socket.on('error', () => socket.destroy())
    connect(request, socket, head, options).catch((error) => {
      if (error instanceof SessionExpiredError) return refuse(socket, 401)
      if (!(error instanceof ApiError)) console.error('Live updates failed', error)
      refuse(socket, 502)
    })
  })

  return () => {
    for (let socket of open) socket.destroy()
  }
}

async function connect(
  request: http.IncomingMessage,
  socket: Duplex,
  head: Buffer,
  { apiUrl, connection, cookie, sessions }: LiveOptions,
) {
  let path = UPSTREAM.get(request.url)
  if (!path) return refuse(socket, 404)
  // Browsers send the cookie with a WebSocket of any site, so other sites are refused here.
  if (!isSameSite(request)) return refuse(socket, 403)
  let session = await sessions.read(await cookie.parse(request.headers.cookie ?? null))
  let authId = readAuthId(session)
  if (!authId) return refuse(socket, 401)
  let token = await connection.accessToken(authId)
  if (socket.destroyed) return

  let url = new URL(apiUrl + path)
  let upstream = (url.protocol === 'https:' ? https : http).request(url, {
    agent: false,
    timeout: 15_000,
    headers: {
      Authorization: `Bearer ${token}`,
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Key': request.headers['sec-websocket-key'] ?? '',
      'Sec-WebSocket-Version': request.headers['sec-websocket-version'] ?? '13',
    },
  })
  socket.on('close', () => upstream.destroy())
  upstream.on('error', () => refuse(socket, 502))
  upstream.on('timeout', () => upstream.destroy(new Error('The API did not answer')))
  upstream.on('response', (response) => {
    response.resume()
    refuse(socket, response.statusCode ?? 502)
  })
  upstream.on('upgrade', (response, api, apiHead) => {
    api.setTimeout(0)
    api.on('error', () => socket.destroy())
    api.on('close', () => socket.destroy())
    socket.on('close', () => api.destroy())
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${response.headers['sec-websocket-accept']}\r\n\r\n`,
    )
    if (apiHead.length > 0) socket.write(apiHead)
    if (head.length > 0) api.write(head)
    api.pipe(socket).pipe(api)
  })
  upstream.end()
}

function isSameSite(request: http.IncomingMessage): boolean {
  let { origin, host } = request.headers
  return origin !== undefined && URL.canParse(origin) && new URL(origin).host === host
}

function refuse(socket: Duplex, status: number) {
  if (socket.destroyed) return
  socket.end(
    `HTTP/1.1 ${status} ${http.STATUS_CODES[status] ?? 'Error'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  )
}
