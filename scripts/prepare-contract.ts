#!/usr/bin/env node
/** Install the published DSH client registries the contract check drives. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const WORKSPACE = resolve(SCRIPT_DIR, '..')
const SCRATCH = join(WORKSPACE, '.temp')
const CONTRACT_ROOT = join(SCRATCH, 'dsh-contract')
/** The published DSH line whose client registries the contract check exercises. */
const DSH_VERSION = '0.3.0-rc.4'
/** React and Zod come from the Host; install the versions a real DSH carries. */
const PACKAGES = {
  '@deepseek-ai/dsh-client-ui-context-menu': DSH_VERSION,
  '@deepseek-ai/dsh-client-ui-sidebar-right': DSH_VERSION,
  react: '19.3.1',
  zod: '4.6.6',
}

/** Print a concise diagnostic and preserve a failing exit status. */
function fail(message: string): never {
  console.error(`prepare-contract: ${message}`)
  process.exit(1)
}

/** Install the published DSH packages into an ignored scratch root. */
function main(): void {
  if (!CONTRACT_ROOT.startsWith(`${SCRATCH}${sep}`))
    fail(`unexpected contract root ${CONTRACT_ROOT}`)
  rmSync(CONTRACT_ROOT, { recursive: true, force: true })
  mkdirSync(CONTRACT_ROOT, { recursive: true })
  writeFileSync(
    join(CONTRACT_ROOT, 'package.json'),
    `${JSON.stringify(
      { name: 'dsh-contract-root', private: true, dependencies: PACKAGES },
      null,
      2,
    )}\n`,
  )
  const result = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    [
      'install',
      '--prefix',
      CONTRACT_ROOT,
      '--package-lock=false',
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
    ],
    {
      cwd: CONTRACT_ROOT,
      stdio: 'inherit',
      env: { ...process.env, npm_config_cache: join(SCRATCH, 'cache', 'npm') },
    },
  )
  if (result.error !== undefined) fail(`could not run npm: ${result.error.message}`)
  if (result.status !== 0) fail(`npm install exited with status ${result.status ?? 'unknown'}`)
  console.log(`prepare-contract: installed DSH ${DSH_VERSION} registries at ${CONTRACT_ROOT}`)
  console.log(`  DSH_ROOT="${CONTRACT_ROOT}" pnpm verify:contract`)
}

try {
  main()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
