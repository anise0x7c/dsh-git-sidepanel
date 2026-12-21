/**
 * Contract profile definitions, locked templates and CLI guards.
 *
 * The full prepare + verify run needs network access for the first install and
 * runs in the dedicated contract CI job for the 0.3 profile. These tests keep
 * the profile pins, lockfile integrity and argument/path safety in the portable
 * gate without network access.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CONTRACT_PROFILE_IDS,
  CONTRACT_PROFILES,
  contractRoot,
  contractTemplateDir,
  DEFAULT_CONTRACT_PROFILE,
  resolveContractProfile,
} from '../scripts/contract-profiles.ts'

const root = fileURLToPath(new URL('..', import.meta.url))

interface TemplateManifest {
  name?: string
  private?: boolean
  dependencies?: Record<string, string>
}
interface LockEntry {
  version?: string
  resolved?: string
  integrity?: string
  dependencies?: Record<string, string>
}
interface Lockfile {
  name?: string
  lockfileVersion?: number
  packages?: Record<string, LockEntry>
}

/** Run one contract tooling script from the workspace. */
function runScript(script: string, args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: root,
    env: { ...process.env, NODE_OPTIONS: '' },
    encoding: 'utf8',
  })
}

test('the contract profiles cover the supported DSH 0.3 line and lock every direct pin', async () => {
  assert.deepEqual(CONTRACT_PROFILE_IDS, ['0.3'])
  assert.equal(DEFAULT_CONTRACT_PROFILE, '0.3')
  assert.equal(resolveContractProfile(undefined).dshVersion, '0.3.0-rc.4')
  assert.equal(resolveContractProfile('0.3').reactVersion, '19.3.1')
  assert.throws(() => resolveContractProfile('9.9'), /unknown contract profile "9\.9"/)
  assert.throws(() => resolveContractProfile('0.2.2'), /unknown contract profile "0\.2\.2"/)

  for (const id of CONTRACT_PROFILE_IDS) {
    const profile = CONTRACT_PROFILES[id]
    const directory = contractTemplateDir(root, id)
    assert.equal(directory, path.join(root, 'scripts', 'contract', id))
    assert.equal(contractRoot(root, id), path.join(root, '.temp', 'dsh-contract', id))
    const manifest = JSON.parse(
      await readFile(path.join(directory, 'package.json'), 'utf8'),
    ) as TemplateManifest
    assert.equal(manifest.private, true)
    assert.deepEqual(manifest.dependencies, {
      '@deepseek-ai/dsh-client-ui-context-menu': profile.dshVersion,
      '@deepseek-ai/dsh-client-ui-sidebar-right': profile.dshVersion,
      react: profile.reactVersion,
      'react-dom': profile.reactDomVersion,
      zod: profile.zodVersion,
    })

    const lock = JSON.parse(
      await readFile(path.join(directory, 'package-lock.json'), 'utf8'),
    ) as Lockfile
    assert.equal(lock.lockfileVersion, 3)
    assert.equal(lock.name, manifest.name)
    const rootPackage = lock.packages?.['']
    assert.ok(rootPackage, `${id} lockfile carries the root package`)
    assert.equal(rootPackage.dependencies?.react, profile.reactVersion)
    for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
      const entry = lock.packages?.[`node_modules/${name}`]
      assert.ok(entry, `${id} lockfile pins ${name}`)
      assert.equal(entry.version, version, `${id} locks ${name} to its declared pin`)
      assert.match(entry.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//)
      assert.match(entry.integrity ?? '', /^sha512-/)
    }
    for (const [entryName, entry] of Object.entries(lock.packages ?? {})) {
      if (entryName === '') continue
      assert.match(entry.integrity ?? '', /^sha512-/, `${id} locks an integrity for ${entryName}`)
      assert.match(entry.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//)
    }
  }
})

test('prepare-contract rejects malformed arguments and unknown or traversing profiles', () => {
  const cases: Array<{ args: string[]; message: RegExp }> = [
    { args: ['--profile', '9.9'], message: /unknown contract profile "9\.9"/ },
    { args: ['--profile', '0.2.2'], message: /unknown contract profile "0\.2\.2"/ },
    { args: ['--profile', '../0.3'], message: /unknown contract profile "\.\.\/0\.3"/ },
    { args: ['--profile'], message: /--profile requires a profile name/ },
    { args: ['--profile='], message: /--profile requires a profile name/ },
    {
      args: ['--profile', '0.3', '--profile', '0.3'],
      message: /--profile may only be given once/,
    },
    { args: ['--unknown'], message: /unknown argument "--unknown"/ },
  ]
  for (const { args, message } of cases) {
    const result = runScript('scripts/prepare-contract.ts', args)
    assert.equal(result.status, 1, `prepare-contract ${args.join(' ')} fails`)
    assert.match(result.stderr, message)
  }
  assert.equal(existsSync(path.join(root, '.temp', 'dsh-contract', '9.9')), false)

  const help = runScript('scripts/prepare-contract.ts', ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /scripts\/contract\/<profile>/)
  assert.equal(existsSync(path.join(root, '.temp', 'dsh-contract', '9.9')), false)
})

test('verify-contract rejects unsupported profiles and mismatched installed versions', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsh-git-sidepanel-contract-profile-'))
  try {
    const scope = path.join(directory, 'node_modules', '@deepseek-ai')
    for (const [name, version] of [
      ['dsh-client-ui-context-menu', '0.3.0-rc.3'],
      ['dsh-client-ui-sidebar-right', '0.3.0-rc.3'],
    ] as const) {
      const packageDirectory = path.join(scope, name)
      await mkdir(path.join(packageDirectory, 'lib'), { recursive: true })
      await writeFile(path.join(packageDirectory, 'lib', 'client.js'), '')
      await writeFile(
        path.join(packageDirectory, 'package.json'),
        `${JSON.stringify({ name, version })}\n`,
      )
    }
    await writeFile(path.join(directory, 'package.json'), '{}\n')

    const unknown = runScript('scripts/verify-contract.ts', [
      '--dsh-root',
      directory,
      '--profile',
      '9.9',
    ])
    assert.equal(unknown.status, 1)
    assert.match(unknown.stderr, /unknown contract profile "9\.9"/)

    const dropped = runScript('scripts/verify-contract.ts', [
      '--dsh-root',
      directory,
      '--profile',
      '0.2.2',
    ])
    assert.equal(dropped.status, 1)
    assert.match(dropped.stderr, /unknown contract profile "0\.2\.2"/)

    const mismatch = runScript('scripts/verify-contract.ts', [
      '--dsh-root',
      directory,
      '--profile',
      '0.3',
    ])
    assert.equal(mismatch.status, 1)
    assert.match(
      mismatch.stderr,
      /dsh-client-ui-context-menu is 0\.3\.0-rc\.3 at .*, but profile 0\.3 requires 0\.3\.0-rc\.4/,
    )
    assert.match(mismatch.stderr, /prepare-contract\.ts --profile 0\.3/)
  } finally {
    assert.equal(path.dirname(directory), tmpdir())
    assert.ok(path.basename(directory).startsWith('dsh-git-sidepanel-contract-profile-'))
    await rm(directory, { recursive: true, force: true })
  }
})
