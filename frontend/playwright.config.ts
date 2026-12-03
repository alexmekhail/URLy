import { defineConfig } from '@playwright/test'

const port = 3187
const baseURL = `http://localhost:${port}`
const apiOrigin = process.env.URLY_TEST_API_ORIGIN ?? 'http://localhost:5187'

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL,
    channel: process.env.URLY_TEST_BROWSER_CHANNEL,
  },
  webServer: {
    command: `npm run dev -- --hostname localhost --port ${port}`,
    url: baseURL,
    env: { NEXT_PUBLIC_API_URL: apiOrigin, NEXT_TELEMETRY_DISABLED: '1' },
    reuseExistingServer: false,
  },
})
