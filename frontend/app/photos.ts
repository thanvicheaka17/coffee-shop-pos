import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ApiError } from './api/errors.ts'
import { config } from './config.ts'

const FOLDER = 'product-photos'
const MAX_BYTES = 5 * 1024 * 1024

/** Saves an uploaded photo and returns its address on this site. */
export async function savePhoto(request: Request): Promise<string> {
  let tooLarge = new ApiError(413, 'This photo is too large. Use one under 5 MB.')
  // Checked before reading, so that a huge upload never fills the memory.
  let length = Number(request.headers.get('Content-Length') ?? Number.NaN)
  if (!(length <= MAX_BYTES)) throw tooLarge
  let bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.length > MAX_BYTES) throw tooLarge

  let extension = photoType(bytes)
  if (!extension) throw new ApiError(415, 'Use a JPG, PNG or WebP photo.')
  // Named after its content: the same photo is stored once, and its address never changes meaning.
  let name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${extension}`
  let folder = join(config.uploadDir, FOLDER)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, name), bytes)
  return `/${FOLDER}/${name}`
}

/** The type by the first bytes. The name and type the browser sends cannot be trusted. */
function photoType(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  let text = String.fromCharCode(...bytes.subarray(0, 12))
  if (text.startsWith('\xff\xd8\xff')) return 'jpg'
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'webp'
  return null
}
