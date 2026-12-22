#!/usr/bin/env node
/**
 * Run or install the merged real-DSH Playwright suite without writing to HOME.
 *
 * The suite drives the HTTP-level Host tests and the Chromium UI specs against
 * the same dedicated DSH installation. The wrapper rebuilds the Host and
 * browser artifacts before running Playwright, keeps the browser binary and
 * Playwright cache under the ignored `.temp/cache/` directory, lets the config
 * place output in `.temp/dsh-test/artifacts`, reports a missing browser
 * clearly instead of skipping silently, and forwards any extra arguments to
 * Playwright.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const cache = path.join(root, '.temp', 'cache')
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(cache, 'ms-playwright')
const runtime = path.join(cache, 'runtime')
const env: NodeJS.ProcessEnv = {
  ...process.env,
  PLAYWRIGHT_BROWSERS_PATH: browsers,
  XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? path.join(cache, 'xdg-cache'),
  XDG_STATE_HOME: process.env.XDG_STATE_HOME ?? path.join(cache, 'xdg-state'),
}
const args = process.argv.slice(2)
const install = args.includes('--install')
const cli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js')

async function browserInstalled(): Promise<boolean> {
  if (!existsSync(browsers)) return false
  const entries = await readdir(browsers).catch(() => [])
  return entries.some(
    (entry) => entry.startsWith('chromium-') || entry.startsWith('chromium_headless_shell-'),
  )
}

async function main(): Promise<number> {
  await mkdir(runtime, { recursive: true, mode: 0o700 })
  env.XDG_RUNTIME_DIR = runtime
  if (install) {
    const requested = args.filter((arg) => arg !== '--install')
    const result = spawnSync(
      process.execPath,
      [cli, 'install', ...(requested.length === 0 ? ['chromium'] : requested)],
      { cwd: root, env, stdio: 'inherit' },
    )
    return result.status ?? 1
  }
  if (!(await browserInstalled())) {
    console.error(
      [
        `test:dsh: Playwright Chromium is not installed in ${browsers}.`,
        'Run `pnpm test:dsh:install` once (network required) to download the pinned browser into',
        'the ignored .temp/cache/ms-playwright directory, or set PLAYWRIGHT_BROWSERS_PATH to',
        'an existing Playwright browser installation.',
      ].join('\n'),
    )
    return 1
  }
  const build = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/build.ts'], {
    cwd: root,
    env,
    stdio: 'inherit',
  })
  if (build.status !== 0) {
    console.error(
      'test:dsh: building the Host and browser artifacts failed; Playwright did not run.',
    )
    return build.status ?? 1
  }
  const result = spawnSync(process.execPath, [cli, 'test', ...args], {
    cwd: root,
    env,
    stdio: 'inherit',
  })
  return result.status ?? 1
}

process.exitCode = await main()
