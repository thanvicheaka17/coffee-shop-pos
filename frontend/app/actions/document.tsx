import { statSync } from 'node:fs'

import type { Handle, RemixNode } from 'remix/component'
import { ImportMap } from 'remix/component/server'

import { getScriptEntry } from '../assets.ts'

/** The stylesheet's address changes with its content, so browsers never reuse an old copy. */
function stylesheetHref() {
  let file = statSync('./public/styles.css', { throwIfNoEntry: false })
  return file ? `/styles.css?v=${Math.trunc(file.mtimeMs)}` : '/styles.css'
}

export interface DocumentProps {
  children?: RemixNode
  head?: RemixNode
  title?: string
}

export function Document(handle: Handle<DocumentProps>) {
  return () => {
    let { children, head, title = 'Coffee Shop POS' } = handle.props
    let { href, importMap, preloads } = getScriptEntry()

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="color-scheme" content="light" />
          <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
          <link rel="stylesheet" href={stylesheetHref()} />
          <title>{title}</title>
          {head}
          <ImportMap value={importMap} />
          {preloads.map((preloadHref) => (
            <link key={preloadHref} rel="modulepreload" href={preloadHref} />
          ))}
          <script type="module" src={href}></script>
        </head>
        <body>{children}</body>
      </html>
    )
  }
}
