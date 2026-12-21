/**
 * Playwright configuration for the real-browser E2E smoke.
 *
 * These tests run the built Host and browser artifacts in Chromium against
 * temporary Git repositories. They are kept out of `pnpm check` because they
 * need a downloaded browser; `pnpm test:e2e` runs the same build and harness
 * preparation before starting Playwright. Browser binaries and reports stay
 * under the ignored `.temp/` folder.
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = path.dirname(fileURLToPath(import.meta.url))

// Resolve the workspace-local browser cache unless the caller chose another
// location explicitly. This keeps writes out of the user's HOME cache.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, '.temp', 'cache', 'ms-playwright')

export default defineConfig({
  testDir: './test/e2e',
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: process.env.CI === 'true',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: '.temp/e2e/artifacts',
  globalSetup: './test/e2e/global-setup.ts',
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
})
