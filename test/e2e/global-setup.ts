/**
 * Prepare the generated artifacts and the browser harness before Playwright
 * starts its workers. `pnpm build` validates and writes the Host and browser
 * entries; esbuild then bundles the small harness page script into `.temp/`.
 */

import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const outputDirectory = path.join(root, '.temp', 'e2e')

/**
 * Build the artifacts both E2E halves need.
 */
export default async function globalSetup(): Promise<void> {
  await mkdir(outputDirectory, { recursive: true })
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/build.ts'], {
    cwd: root,
    env: { ...process.env },
    stdio: 'inherit',
  })
  await build({
    absWorkingDir: root,
    entryPoints: [path.join(root, 'test/e2e/harness.tsx')],
    outfile: path.join(outputDirectory, 'harness.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    define: { 'process.env.NODE_ENV': '"development"' },
    legalComments: 'none',
    sourcemap: false,
    logLevel: 'silent',
  })
}
