/**
 * Playwright configuration for the merged real-DSH suite.
 *
 * Playwright drives both the HTTP-level real Host tests (`*.test.ts`) and the
 * Chromium UI specs (`*.spec.ts`); every file shares the same dedicated DSH
 * installation and provision from DSH_TEST_INSTALL_DIR and DSH_TEST_HOME
 * (validated in the global setup). Each UI spec starts its own dedicated real
 * DSH Web instance against temporary Git repositories and drives it with
 * Chromium. `scripts/dsh-test/run.ts` rebuilds the artifacts before starting
 * Playwright. Browser binaries and reports stay under the ignored `.temp/`
 * folder.
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const root = path.dirname(fileURLToPath(import.meta.url))

// Resolve the workspace-local browser cache unless the caller chose another
// location explicitly. This keeps writes out of the user's HOME cache.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(root, '.temp', 'cache', 'ms-playwright')

export default defineConfig({
  testDir: './test/dsh',
  testMatch: /.*\.(spec|test)\.ts$/,
  fullyParallel: false,
  // Four workers keep local file parallelism; CI runs two to avoid load-driven
  // timing jitter in the dedicated real-DSH instances.
  workers: process.env.CI === 'true' ? 2 : 4,
  retries: 0,
  forbidOnly: process.env.CI === 'true',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: '.temp/dsh-test/artifacts',
  globalSetup: './test/dsh/support/global-setup.ts',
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
