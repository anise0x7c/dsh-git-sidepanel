/**
 * Structured Git failure classification with real repositories.
 *
 * A 17 MiB output, a real timeout, an ordinary non-zero exit and a controlled
 * PATH spawn failure each take their own stable failure code through the
 * shared Host mapping, including callers such as diff and status reads.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { readCommitDiff } from '../src/host/git/diff.ts'
import { gitOrThrow, runGit } from '../src/host/git/exec.ts'
import { readStatus } from '../src/host/git/status.ts'

const execFile = promisify(execFileCallback)
const BIG_BYTES = 17 * 1024 * 1024
let tmpRoot = ''
let baseRepository = ''
let bigRepository = ''
let bigOid = ''

/**
 * Run Git in one fixture directory.
 * @param cwd - fixture directory.
 * @param args - Git arguments.
 * @returns standard output.
 */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/**
 * Create an isolated repository with a fixed identity.
 * @param prefix - temporary-directory prefix.
 * @returns repository root.
 */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Failure Classification Test')
  await git(directory, 'config', 'user.email', 'classification@example.test')
  return directory
}

/**
 * Assert a call rejects with a stable Git failure code and HTTP status.
 * @param call - call expected to reject.
 * @param code - expected stable code.
 * @param status - expected HTTP status.
 * @returns the rejected failure.
 */
async function rejectsWith(
  call: () => Promise<unknown>,
  code: string,
  status: number,
): Promise<GitGraphError> {
  let failure: GitGraphError | undefined
  await assert.rejects(call, (error: unknown) => {
    assert.ok(error instanceof GitGraphError, `expected a GitGraphError, got ${String(error)}`)
    assert.equal(error.code, code)
    assert.equal(error.status, status)
    failure = error
    return true
  })
  assert.ok(failure, `the call did not reject with ${code}`)
  return failure
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-failure-'))
  baseRepository = await createRepository('base-')
  await git(baseRepository, 'commit', '-q', '--allow-empty', '-m', 'base')

  bigRepository = await createRepository('big-')
  const content = `${'a'.repeat(BIG_BYTES)}\n`
  await writeFile(join(bigRepository, 'big.txt'), content)
  await git(bigRepository, 'add', 'big.txt')
  await git(bigRepository, 'commit', '-q', '-m', 'large file')
  bigOid = (await git(bigRepository, 'rev-parse', 'HEAD')).trim()
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-failure-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('17 MiB of Git output is an output-limit failure, not unavailable Git', {
  timeout: 20_000,
}, async () => {
  const result = await runGit(bigRepository, ['show', 'HEAD:big.txt'])
  assert.equal(result.ok, false)
  assert.equal(result.failure, 'output-limit')
  assert.equal(result.timedOut, false)
  assert.equal(result.code, undefined)

  const failure = await rejectsWith(
    () => gitOrThrow(bigRepository, ['show', 'HEAD:big.txt']),
    'git-output-limit',
    409,
  )
  assert.match(failure.message, /produced more output than the Host can accept/)
})

test('a diff read reports an output-limit failure through the shared classification', {
  timeout: 20_000,
}, async () => {
  const failure = await rejectsWith(
    () => readCommitDiff(bigRepository, 'big.txt', bigOid),
    'git-output-limit',
    409,
  )
  assert.match(failure.message, /^git diff-tree /)
})

test('a real timeout reports git-timeout with timeout information', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  const repository = await createRepository('timeout-')
  const hook = join(repository, '.git', 'hooks', 'pre-commit')
  await writeFile(hook, '#!/bin/sh\nsleep 30\n')
  await chmod(hook, 0o755)
  const started = Date.now()
  const failure = await rejectsWith(
    () =>
      gitOrThrow(repository, ['commit', '--allow-empty', '-m', 'slow'], {
        timeout: 300,
      }),
    'git-timeout',
    504,
  )
  assert.match(failure.message, /git commit did not finish in time/)
  assert.ok(Date.now() - started < 10_000, 'the timeout did not answer boundedly')
})

test('an ordinary non-zero exit reports git-command-failed', async () => {
  const result = await runGit(baseRepository, [
    'rev-parse',
    '--verify',
    '--quiet',
    'refs/heads/missing-branch',
  ])
  assert.equal(result.ok, false)
  assert.equal(result.failure, 'exit')
  assert.equal(result.code, 1)
  assert.equal(result.timedOut, false)

  const failure = await rejectsWith(
    () =>
      gitOrThrow(baseRepository, ['rev-parse', '--verify', '--quiet', 'refs/heads/missing-branch']),
    'git-command-failed',
    409,
  )
  assert.equal(failure.message, 'git rev-parse failed')
})

test('a spawn failure reports git-unavailable, including from status reads', async () => {
  const emptyPath = await mkdtemp(join(tmpRoot, 'empty-path-'))
  const saved = process.env.PATH
  process.env.PATH = emptyPath
  try {
    const result = await runGit(baseRepository, ['status', '--porcelain'])
    assert.equal(result.ok, false)
    assert.equal(result.failure, 'spawn')
    assert.equal(result.timedOut, false)
    assert.equal(typeof result.code, 'string')

    const failure = await rejectsWith(
      () => gitOrThrow(baseRepository, ['status', '--porcelain']),
      'git-unavailable',
      503,
    )
    assert.equal(failure.message, 'Git could not be run on the Host.')

    await rejectsWith(() => readStatus(baseRepository), 'git-unavailable', 503)
  } finally {
    if (saved === undefined) delete process.env.PATH
    else process.env.PATH = saved
  }
})
