/**
 * Git failures that carry no answer.
 *
 * A negative answer — an absent ref, a detached HEAD, an unborn branch, a
 * directory outside a work tree — is an exit code Git defines. Everything else
 * must surface as a stable failure instead of being read as that answer. These
 * tests use real repositories for the answers and a Host that cannot execute
 * Git for the failures.
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { branchExists } from '../src/host/git/branches.ts'
import { findRepositoryRoot } from '../src/host/git/exec.ts'
import { currentBranch, headExists, upstreamOf } from '../src/host/git/remotes.ts'

const execFileAsync = promisify(execFile)
const tmpRoot = await mkdtemp(join(tmpdir(), 'git-sidepanel-answers-'))

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

/**
 * Run Git in a fixture directory.
 * @param cwd - fixture directory.
 * @param args - Git arguments.
 * @returns standard output.
 */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout
}

/**
 * Create an isolated repository with one commit.
 * @param prefix - temporary-directory prefix.
 * @returns repository root.
 */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Answer Test')
  await git(directory, 'config', 'user.email', 'answers@example.test')
  await git(directory, 'commit', '-q', '--allow-empty', '-m', 'one')
  return directory
}

/**
 * Run one call while PATH finds a Git file the Host cannot execute.
 * @param call - call to run.
 * @returns the call's value.
 */
async function withoutExecutableGit<T>(call: () => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpRoot, 'no-git-'))
  const binary = join(directory, 'git')
  await writeFile(binary, '#!/bin/sh\nexit 0\n')
  await chmod(binary, 0o644)
  const saved = process.env.PATH
  process.env.PATH = directory
  try {
    return await call()
  } finally {
    if (saved === undefined) delete process.env.PATH
    else process.env.PATH = saved
  }
}

/**
 * Assert a call fails with one stable code.
 * @param call - call expected to reject.
 * @param code - expected stable failure code.
 */
async function rejectsWith(call: () => Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(call, (error: unknown) => {
    assert.ok(error instanceof GitGraphError, `expected a GitGraphError, got ${String(error)}`)
    assert.equal(error.code, code)
    return true
  })
}

test('a Host that cannot execute Git fails the lookups instead of answering "no"', async () => {
  const repository = await createRepository('unusable-')
  const plain = await mkdtemp(join(tmpRoot, 'plain-'))
  await withoutExecutableGit(async () => {
    await rejectsWith(() => findRepositoryRoot(plain), 'git-unavailable')
    await rejectsWith(() => branchExists(repository, 'main'), 'git-unavailable')
    await rejectsWith(() => currentBranch(repository), 'git-unavailable')
    await rejectsWith(() => headExists(repository), 'git-unavailable')
    await rejectsWith(() => upstreamOf(repository), 'git-unavailable')
  })
  // The same repository answers again once Git is executable.
  assert.equal(await branchExists(repository, 'main'), true)
})

test('negative answers still come from the exit code Git defines for them', async () => {
  const repository = await createRepository('answers-')
  assert.equal(await branchExists(repository, 'main'), true)
  assert.equal(await branchExists(repository, 'feature/missing'), false)
  assert.equal(await currentBranch(repository), 'main')
  assert.equal(await headExists(repository), true)
  assert.equal(await upstreamOf(repository), null)

  const bare = await mkdtemp(join(tmpRoot, 'origin-'))
  await git(bare, 'init', '-q', '--bare', '-b', 'main')
  await git(repository, 'remote', 'add', 'origin', bare)
  await git(repository, 'config', 'branch.main.remote', 'origin')
  await git(repository, 'config', 'branch.main.merge', 'refs/heads/main')
  assert.equal(await upstreamOf(repository), 'origin/main')

  await git(repository, 'checkout', '-q', '--detach')
  assert.equal(await currentBranch(repository), null)
  assert.equal(await upstreamOf(repository), null)

  const unborn = await mkdtemp(join(tmpRoot, 'unborn-'))
  await git(unborn, 'init', '-q', '-b', 'main')
  assert.equal(await headExists(unborn), false)

  const outside = await mkdtemp(join(tmpRoot, 'outside-'))
  assert.equal(await findRepositoryRoot(outside), null)
  assert.equal(await findRepositoryRoot(repository), await realpath(repository))
})
