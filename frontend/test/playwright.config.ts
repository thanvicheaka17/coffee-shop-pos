import type { PlaywrightTestConfig } from 'playwright/test'

export default {
  // Uses the installed Google Chrome, so no browser download is needed.
  use: { channel: 'chrome', viewport: { width: 1280, height: 900 } },
} satisfies PlaywrightTestConfig
