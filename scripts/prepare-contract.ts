#!/usr/bin/env node
/**
 * Install one locked DSH contract profile into the ignored scratch tree.
 *
 * Each profile has committed `package.json` and `package-lock.json` templates
 * under `scripts/contract/<profile>/`. This script copies those templates and
 * runs `npm ci`, so it never re-resolves a version or rewrites the lockfile.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CONTRACT_PROFILE_IDS,
  contractRoot,
  contractTemplateDir,
  resolveContractProfile,
} from './contract-profiles.ts'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const WORKSPACE = resolve(SCRIPT_DIR, '..')
const SCRATCH = join(WORKSPACE, '.temp')

/** Print a concise diagnostic and preserve a failing exit status. */
function fail(message: string): never {
  console.error(`prepare-contract: ${message}`)
  process.exit(1)
}

/** Parse `--profile <id>` / `--profile=<id>`, defaulting to the shipped profile. */
function parseProfile(argv: string[]): string | undefined {
  let profile: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') {
      console.log(
        `Usage: prepare-contract.ts [--profile <${CONTRACT_PROFILE_IDS.join('|')}>]\n` +
          'Copies scripts/contract/<profile>/ into .temp/dsh-contract/<profile> and runs npm ci.',
      )
      process.exit(0)
    }
    if (argument === '--profile') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) fail('--profile requires a profile name')
      if (profile !== undefined) fail('--profile may only be given once')
      profile = value
      index += 1
      continue
    }
    if (argument?.startsWith('--profile=')) {
      if (profile !== undefined) fail('--profile may only be given once')
      profile = argument.slice('--profile='.length)
      if (profile === '') fail('--profile requires a profile name')
      continue
    }
    fail(`unknown argument "${argument ?? ''}"; usage: prepare-contract.ts [--profile <id>]`)
  }
  return profile
}

/** Install one locked profile from its committed templates. */
function main(): void {
  const profile = resolveContractProfile(parseProfile(process.argv.slice(2)))
  const root = contractRoot(WORKSPACE, profile.id)
  // The profile id comes from the closed enum above; keep the containment
  // assertion so a future path change cannot delete outside the scratch tree.
  if (!root.startsWith(`${SCRATCH}${sep}`)) fail(`unexpected contract root ${root}`)
  const template = contractTemplateDir(WORKSPACE, profile.id)
  for (const name of ['package.json', 'package-lock.json']) {
    if (!existsSync(join(template, name)))
      fail(`locked template ${name} is missing from ${template}`)
  }
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  cpSync(join(template, 'package.json'), join(root, 'package.json'))
  cpSync(join(template, 'package-lock.json'), join(root, 'package-lock.json'))
  const cache = join(SCRATCH, 'cache', 'npm')
  mkdirSync(cache, { recursive: true })
  console.log(
    `prepare-contract: profile ${profile.id} (DSH ${profile.dshVersion}, React ${profile.reactVersion}, ReactDOM ${profile.reactDomVersion})`,
  )
  console.log(`prepare-contract: copied locked template ${template} -> ${root}`)
  const result = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['ci', '--prefix', root, '--cache', cache, '--no-audit', '--no-fund', '--ignore-scripts'],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, npm_config_cache: cache },
    },
  )
  if (result.error !== undefined) fail(`could not run npm: ${result.error.message}`)
  if (result.status !== 0) fail(`npm ci exited with status ${result.status ?? 'unknown'}`)
  console.log(`prepare-contract: installed profile ${profile.id} at ${root}`)
  console.log(`  DSH_ROOT="${root}" pnpm verify:contract --profile ${profile.id}`)
}

try {
  main()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
