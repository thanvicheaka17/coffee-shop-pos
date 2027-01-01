import { clientEntry, on, ref, type Handle } from 'remix/component'

import { routes } from '../../../routes.ts'
import { Icon } from '../../../ui/public/icon.tsx'

const MAX_SIDE = 1000

/** Drop a photo or choose one. It is uploaded right away, and the form sends its address. */
export const PhotoField = clientEntry(
  import.meta.url,
  function PhotoField(handle: Handle<{ csrf: string; value: string; error?: string }>) {
    let url = handle.props.value
    let error = handle.props.error
    let uploading = false
    let dragging = false
    let input: HTMLInputElement | undefined
    // Only the newest upload counts. Closing the pop-up cancels it.
    let current = 0

    handle.queueTask(() => {
      document.addEventListener(
        'reset',
        (event) => {
          if (event.target !== input?.form) return
          change(handle.props.value)
        },
        { signal: handle.signal },
      )
    })

    function change(next: string) {
      current++
      url = next
      error = undefined
      setUploading(false)
    }

    function setUploading(next: boolean) {
      uploading = next
      // The form cannot be saved without the photo that is still on its way.
      input?.setCustomValidity(next ? 'Wait until the photo is uploaded.' : '')
      handle.update()
    }

    async function upload(file: File | undefined) {
      if (!file) return
      let id = ++current
      error = undefined
      setUploading(true)
      let saved: string | undefined
      let problem: string | undefined
      try {
        let photo = await shrink(file)
        if (!photo) problem = 'This file cannot be opened as a photo. Use JPG, PNG or WebP.'
        else {
          let response = await fetch(routes.products.uploadPhoto.href(), {
            method: 'POST',
            body: photo,
            headers: { Accept: 'application/json', 'X-Csrf-Token': handle.props.csrf },
          })
          let body = (await response.json().catch(() => ({}))) as { url?: string; error?: string }
          saved = body.url
          if (!saved) problem = body.error ?? 'The photo could not be uploaded. Try again.'
        }
      } catch {
        problem = 'No connection. Please try again.'
      }
      if (id !== current) return
      if (saved) url = saved
      error = problem
      setUploading(false)
    }

    return () => (
      <div class="grid gap-1.5">
        <span class="text-sm font-semibold">Photo</span>
        <input type="hidden" name="image_url" value={url} />
        <div
          class={`relative rounded-xl border-2 border-dashed transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600 ${
            dragging
              ? 'border-brand-600 bg-brand-50'
              : 'border-ink-300 bg-ink-50 hover:border-ink-500'
          }`}
          mix={[
            on('dragover', (event) => {
              if (!event.dataTransfer?.types.includes('Files')) return
              event.preventDefault()
              if (dragging) return
              dragging = true
              handle.update()
            }),
            on('dragleave', (event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
              dragging = false
              handle.update()
            }),
            on('drop', (event) => {
              event.preventDefault()
              dragging = false
              handle.update()
              void upload(event.dataTransfer?.files[0])
            }),
          ]}
        >
          <label class="flex min-h-28 cursor-pointer items-center gap-4 p-3">
            <input
              class="sr-only"
              type="file"
              accept="image/*"
              aria-label="Photo"
              aria-describedby={error ? `${handle.id}-error` : undefined}
              mix={[
                ref((node) => {
                  input = node as HTMLInputElement
                }),
                on('change', (event) => {
                  let file = event.currentTarget.files?.[0]
                  // The same file can be chosen again.
                  event.currentTarget.value = ''
                  void upload(file)
                }),
              ]}
            />
            {url ? (
              <img class="size-22 shrink-0 rounded-lg bg-ink-100 object-cover" src={url} alt="" />
            ) : (
              <span class="grid size-22 shrink-0 place-items-center rounded-lg bg-white text-ink-500 ring-1 ring-ink-200">
                <Icon name="photo" class="size-8" />
              </span>
            )}
            <span class={`min-w-0 text-sm text-ink-600 ${url ? 'pr-10' : ''}`} aria-live="polite">
              {uploading ? (
                'Uploading…'
              ) : dragging ? (
                'Let go to add the photo'
              ) : (
                <>
                  <span class="font-semibold text-brand-700">
                    {url ? 'Replace the photo' : 'Choose a photo'}
                  </span>{' '}
                  or drag one here
                </>
              )}
            </span>
          </label>
          {url && (
            <button
              class="icon-btn absolute top-2 right-2 hover:bg-red-50 hover:text-red-700"
              type="button"
              aria-label="Remove photo"
              title="Remove photo"
              mix={on('click', () => change(''))}
            >
              <Icon name="trash" />
            </button>
          )}
        </div>
        {error && (
          <p id={`${handle.id}-error`} role="alert" class="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    )
  },
)

/** A smaller copy, so the POS stays fast. It also drops hidden data such as the location. */
async function shrink(file: File): Promise<Blob | null> {
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    return null
  }
  let scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  let canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
}
