/**
 * Host Git environment isolation, fsmonitor disabling and retained hook policy.
 *
 * Every fixture is a real repository under a module-level temporary root, and
 * tests restore any inherited process environment they change.
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { stagePaths } from '../src/host/git/changes.ts'
import { runGit } from '../src/host/git/exec.ts'
import { commitChanges } from '../src/host/git/mutations.ts'
import { readStatus } from '../src/host/git/status.ts'

const execFileAsync = promisify(execFile)
const tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-env-'))

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

/**
 * Run Git to prepare one fixture.
 * @param cwd - fixture directory.
 * @param args - Git arguments.
 * @returns standard output.
 */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout
}

/**
 * Create an isolated repository with a fixed identity and no commits.
 * @param prefix - temporary-directory prefix.
 * @returns repository root.
 */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Environment Test')
  await git(directory, 'config', 'user.email', 'env@example.test')
  return directory
}

/**
 * Whether a path exists.
 * @param path - absolute path to check.
 * @returns true when the path exists.
 */
async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

/**
 * Quote one value for a POSIX shell script.
 * @param value - literal value.
 * @returns single-quoted shell word.
 */
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/**
 * Write an executable marker script that also answers like an fsmonitor hook.
 * @param scriptPath - script file to create.
 * @param markerPath - file the script creates when it runs.
 */
async function writeMarkerScript(scriptPath: string, markerPath: string): Promise<void> {
  await writeFile(
    scriptPath,
    `#!/bin/sh\nprintf 'ran\\n' > ${shellQuote(markerPath)}\nprintf 'token\\n'\n`,
  )
  await chmod(scriptPath, 0o755)
}

/**
 * Set environment variables for one call and restore them afterwards.
 * @param overrides - variables to set.
 * @param call - asynchronous work using the variables.
 * @returns the call's result.
 */
async function withEnvironment<T>(
  overrides: Readonly<Record<string, string>>,
  call: () => Promise<T>,
): Promise<T> {
  const saved = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(overrides)) {
    saved.set(key, process.env[key])
    process.env[key] = value
  }
  try {
    return await call()
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('status reads do not run a repository-configured fsmonitor command', {
  skip: process.platform === 'win32',
}, async () => {
  const repository = await createRepository('fsmonitor-')
  await writeFile(join(repository, 'tracked.txt'), 'base\n')
  await git(repository, 'add', 'tracked.txt')
  await git(repository, 'commit', '-q', '-m', 'base')

  const marker = join(tmpRoot, 'fsmonitor-ran')
  const hook = join(tmpRoot, 'fsmonitor.sh')
  await writeMarkerScript(hook, marker)
  await git(repository, 'config', 'core.fsmonitor', hook)

  // Prove the fixture's fsmonitor configuration is active without the plugin.
  await git(repository, 'status', '--porcelain=v2')
  assert.equal(await exists(marker), true, 'the fixture fsmonitor did not run')
  await rm(marker, { force: true })

  const status = await readStatus(repository)
  assert.equal(status.repo.branch, 'main')
  assert.deepEqual(status.files, [])
  assert.equal(await exists(marker), false, 'plugin status ran the fsmonitor command')
})

test('inherited Git targeting variables cannot redirect plugin status or staging', async () => {
  const target = await createRepository('target-')
  await writeFile(join(target, 'base.txt'), 'base\n')
  await git(target, 'add', 'base.txt')
  await git(target, 'commit', '-q', '-m', 'base')
  await writeFile(join(target, 'local.txt'), 'local\n')

  const foreign = await createRepository('foreign-')
  await writeFile(join(foreign, 'foreign.txt'), 'foreign\n')
  await git(foreign, 'add', 'foreign.txt')
  await git(foreign, 'commit', '-q', '-m', 'foreign base')
  await git(foreign, 'checkout', '-q', '-b', 'other')
  await writeFile(join(foreign, 'foreign-staged.txt'), 'foreign staged\n')
  await git(foreign, 'add', 'foreign-staged.txt')
  const foreignHead = (await git(foreign, 'rev-parse', 'HEAD')).trim()
  const foreignIndex = await git(foreign, 'ls-files', '--stage')

  await withEnvironment(
    {
      GIT_DIR: join(foreign, '.git'),
      GIT_WORK_TREE: foreign,
      GIT_INDEX_FILE: join(foreign, '.git', 'index'),
      GIT_OBJECT_DIRECTORY: join(foreign, '.git', 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: join(foreign, '.git', 'objects'),
      GIT_COMMON_DIR: join(foreign, '.git'),
    },
    async () => {
      const status = await readStatus(target)
      assert.equal(status.repo.branch, 'main')
      assert.deepEqual(
        status.files.map((file) => file.path),
        ['local.txt'],
      )
      await stagePaths(target, [{ path: 'local.txt' }])
    },
  )

  assert.equal((await git(target, 'diff', '--cached', '--name-only')).trim(), 'local.txt')
  assert.equal((await git(foreign, 'symbolic-ref', '--short', 'HEAD')).trim(), 'other')
  assert.equal((await git(foreign, 'rev-parse', 'HEAD')).trim(), foreignHead)
  assert.equal(await git(foreign, 'ls-files', '--stage'), foreignIndex)
  assert.equal(await readFile(join(foreign, 'foreign.txt'), 'utf8'), 'foreign\n')
})

test('inherited Git configuration injection variables are ignored', {
  skip: process.platform === 'win32',
}, async () => {
  const repository = await createRepository('config-env-')
  await writeFile(join(repository, 'tracked.txt'), 'base\n')
  await git(repository, 'add', 'tracked.txt')
  await git(repository, 'commit', '-q', '-m', 'base')
  const marker = join(tmpRoot, 'injected-fsmonitor-ran')
  const hook = join(tmpRoot, 'injected-fsmonitor.sh')
  await writeMarkerScript(hook, marker)

  await withEnvironment(
    {
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'core.bare',
      GIT_CONFIG_VALUE_0: 'true',
      GIT_CONFIG_KEY_1: 'core.fsmonitor',
      GIT_CONFIG_VALUE_1: hook,
    },
    async () => {
      const status = await readStatus(repository)
      assert.equal(status.repo.branch, 'main')
      assert.deepEqual(status.files, [])
      assert.equal(await exists(marker), false, 'injected fsmonitor configuration ran')
    },
  )
})

test('runGit discards inherited Git-specific variables and sets controlled values', {
  skip: process.platform === 'win32',
}, async () => {
  const fakeDirectory = await mkdtemp(join(tmpRoot, 'fake-git-'))
  const dump = join(tmpRoot, 'env-dump.txt')
  const fakeGit = join(fakeDirectory, 'git')
  await writeFile(fakeGit, `#!/bin/sh\n/usr/bin/env > ${shellQuote(dump)}\nexit 1\n`)
  await chmod(fakeGit, 0o755)

  const injected = {
    GIT_DIR: '/foreign/.git',
    GIT_WORK_TREE: '/foreign',
    GIT_INDEX_FILE: '/foreign/index',
    GIT_OBJECT_DIRECTORY: '/foreign/objects',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '/foreign/objects',
    GIT_COMMON_DIR: '/foreign/.git',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.bare',
    GIT_CONFIG_VALUE_0: 'true',
    GIT_CONFIG_GLOBAL: '/foreign/global',
    GIT_CONFIG_SYSTEM: '/foreign/system',
    GIT_SSH_COMMAND: 'false',
    GIT_SSH: 'false',
    GIT_ASKPASS: '/bin/false',
    GIT_EXTERNAL_DIFF: '/bin/false',
    git_dir: '/foreign-lower/.git',
    DSH_SIDEPANEL_ENV_PROBE: 'keep',
  }
  const savedPath = process.env.PATH
  const pathValue = savedPath === undefined ? fakeDirectory : `${fakeDirectory}:${savedPath}`
  const result = await withEnvironment({ ...injected, PATH: pathValue }, () =>
    runGit(tmpRoot, ['status']),
  )
  assert.equal(result.ok, false)
  assert.equal(result.code, 1)

  const entries = new Map<string, string>()
  for (const line of (await readFile(dump, 'utf8')).split('\n')) {
    const separator = line.indexOf('=')
    if (separator > 0) entries.set(line.slice(0, separator), line.slice(separator + 1))
  }
  assert.equal(entries.get('DSH_SIDEPANEL_ENV_PROBE'), 'keep')
  for (const key of entries.keys()) {
    if (!key.toUpperCase().startsWith('GIT_')) continue
    assert.ok(
      ['GIT_MERGE_AUTOEDIT', 'GIT_OPTIONAL_LOCKS', 'GIT_PAGER', 'GIT_TERMINAL_PROMPT'].includes(
        key.toUpperCase(),
      ),
      `inherited ${key} reached Git`,
    )
  }
  assert.equal(entries.get('GIT_TERMINAL_PROMPT'), '0')
  assert.equal(entries.get('GIT_MERGE_AUTOEDIT'), 'no')
  assert.equal(entries.get('GIT_OPTIONAL_LOCKS'), '0')
  assert.equal(entries.get('GIT_PAGER'), 'cat')
  assert.equal(entries.get('LC_ALL'), 'C')
  assert.equal(entries.get('LANG'), 'C')
})

test('configured Git hooks still run for plugin commit operations', {
  skip: process.platform === 'win32',
}, async () => {
  const repository = await createRepository('hooks-')
  await writeFile(join(repository, 'base.txt'), 'base\n')
  await git(repository, 'add', 'base.txt')
  await git(repository, 'commit', '-q', '-m', 'base')
  const marker = join(tmpRoot, 'pre-commit-ran')
  const preCommit = join(repository, '.git', 'hooks', 'pre-commit')
  await writeFile(preCommit, `#!/bin/sh\nprintf 'ran\\n' > ${shellQuote(marker)}\nexit 0\n`)
  await chmod(preCommit, 0o755)
  await writeFile(join(repository, 'base.txt'), 'changed\n')
  await stagePaths(repository, [{ path: 'base.txt' }])
  const head = await commitChanges(repository, 'hooked', false)
  assert.ok(head !== null && head !== '', 'the commit did not produce a new HEAD')
  assert.equal(await exists(marker), true, 'the configured pre-commit hook did not run')
})
