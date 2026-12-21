/**
 * Playwright configuration for the real-browser E2E specs.
 *
 * Each spec file starts its own dedicated real DSH Web instance against
 * temporary Git repositories and drives it with Chromium. The dedicated DSH
 * installation and data directory come from DSH_TEST_INSTALL_DIR and
 * DSH_TEST_HOME (validated in the global setup); `scripts/e2e.ts` rebuilds the
 * artifacts before starting Playwright. Browser binaries and reports stay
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
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: '.temp/e2e/artifacts',
  globalSetup: './test/e2e/global-setup.ts',
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    // Pin the real DSH Web UI to English so its labels and the plugin's
    // English dictionary stay deterministic regardless of the host locale.
    locale: 'en-US',
    colorScheme: 'light',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
})
