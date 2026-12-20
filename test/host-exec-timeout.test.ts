/**
 * Timeout cleanup for real Git invocations.
 *
 * A hook can leave descendants holding the command's standard streams open.
 * These tests use real Git repositories and hooks to prove that a timeout
 * answers within a bounded time, reports the timeout accurately, and stops the
 * whole process group; an output-limit failure must not read as a timeout.
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { runGit } from '../src/host/git/exec.ts'
import { readOutput, resetOutput, runWithOutputSession } from '../src/host/output.ts'

const execFileAsync = promisify(execFile)
const tmpRoot = await mkdtemp(join(tmpdir(), 'git-sidepanel-timeout-'))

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
 * Create an isolated repository with one commit and a fixed identity.
 * @param prefix - temporary-directory prefix.
 * @returns repository root.
 */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Timeout Test')
  await git(directory, 'config', 'user.email', 'timeout@example.test')
  await git(directory, 'commit', '-q', '--allow-empty', '-m', 'base')
  return directory
}

/**
 * Install one executable hook into a repository.
 * @param repository - repository root.
 * @param name - hook name.
 * @param script - shell script body.
 */
async function installHook(repository: string, name: string, script: string): Promise<void> {
  const hook = join(repository, '.git', 'hooks', name)
  await writeFile(hook, script)
  await chmod(hook, 0o755)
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
 * Whether a process id still names a running process.
 * @param pid - process id to inspect.
 * @returns false once the process is gone or already a zombie.
 */
async function processAlive(pid: number): Promise<boolean> {
  try {
    process.kill(pid, 0)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw error
  }
  if (process.platform === 'linux') {
    try {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8')
      if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) return false
    } catch {
      return false
    }
  }
  return true
}

/**
 * Wait briefly for a killed process to be reaped.
 * @param pid - process id that must not survive the timeout.
 */
async function assertProcessGone(pid: number): Promise<void> {
  const deadline = Date.now() + 2000
  while (await processAlive(pid)) {
    if (Date.now() >= deadline) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(await processAlive(pid), false, `process ${pid} is still running`)
}

test('a finished command keeps its output and success fields', async () => {
  const repository = await createRepository('success-')
  const result = await runGit(repository, ['rev-parse', '--is-inside-work-tree'])
  assert.equal(result.ok, true)
  assert.equal(result.timedOut, false)
  assert.equal(result.failure, undefined)
  assert.equal(result.code, undefined)
  assert.equal(result.stdout.trim(), 'true')
})

test('a timed-out hook returns boundedly and stops a grandchild holding stdio', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  const repository = await createRepository('hook-timeout-')
  const pidFile = join(tmpRoot, 'hook-grandchild.pid')
  await installHook(
    repository,
    'pre-commit',
    [
      '#!/bin/sh',
      "trap '' TERM",
      'sleep 30 &',
      `echo "$!" > ${shellQuote(pidFile)}`,
      'wait',
      '',
    ].join('\n'),
  )
  await writeFile(join(repository, 'staged.txt'), 'staged\n')
  await git(repository, 'add', 'staged.txt')

  const timeoutMs = 1000
  const started = Date.now()
  const result = await runGit(repository, ['commit', '-m', 'hooked'], { timeout: timeoutMs })
  const elapsed = Date.now() - started

  assert.equal(result.timedOut, true)
  assert.equal(result.failure, 'timeout')
  assert.equal(result.ok, false)
  assert.ok(elapsed >= timeoutMs, `the command returned before its timeout (${elapsed}ms)`)
  assert.ok(elapsed < timeoutMs + 4000, `the timeout did not answer boundedly (${elapsed}ms)`)
  const pid = Number.parseInt((await readFile(pidFile, 'utf8')).trim(), 10)
  assert.ok(Number.isInteger(pid) && pid > 0, 'the hook did not report a grandchild pid')
  await assertProcessGone(pid)
})

test('output beyond maxBuffer is not reported as a timeout', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  const repository = await createRepository('max-buffer-')
  await installHook(repository, 'pre-commit', '#!/bin/sh\nhead -c 17000000 /dev/zero\n')

  const result = await runGit(repository, ['hook', 'run', 'pre-commit'], { timeout: 5000 })

  assert.equal(result.ok, false)
  assert.equal(result.timedOut, false)
  assert.equal(result.failure, 'output-limit')
  assert.equal(result.code, undefined)
})

test('an already-aborted signal returns a cancelled result without spawning', async () => {
  const repository = await createRepository('aborted-')
  const controller = new AbortController()
  controller.abort()
  const result = await runGit(repository, ['status'], { signal: controller.signal })
  assert.equal(result.ok, false)
  assert.equal(result.failure, 'cancelled')
  assert.equal(result.cancelled, true)
  assert.equal(result.timedOut, false)
  assert.equal(result.code, undefined)
})

test('aborting a running Git command stops its process group as cancelled', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  const repository = await createRepository('abort-signal-')
  const pidFile = join(tmpRoot, 'abort-grandchild.pid')
  await installHook(
    repository,
    'pre-commit',
    [
      '#!/bin/sh',
      "trap '' TERM",
      'sleep 30 &',
      `echo "$!" > ${shellQuote(pidFile)}`,
      'wait',
      '',
    ].join('\n'),
  )
  await writeFile(join(repository, 'staged.txt'), 'staged\n')
  await git(repository, 'add', 'staged.txt')

  const controller = new AbortController()
  const pending = runGit(repository, ['commit', '-m', 'aborted'], {
    signal: controller.signal,
    timeout: 10_000,
  })
  const deadline = Date.now() + 5_000
  let pid = Number.NaN
  while (Date.now() < deadline) {
    try {
      pid = Number.parseInt((await readFile(pidFile, 'utf8')).trim(), 10)
      if (Number.isInteger(pid) && pid > 0) break
    } catch {
      // The hook has not written its descendant pid yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.ok(Number.isInteger(pid) && pid > 0, 'the hook did not start')

  const abortedAt = Date.now()
  controller.abort()
  const result = await pending
  const elapsed = Date.now() - abortedAt

  assert.equal(result.ok, false)
  assert.equal(result.failure, 'cancelled')
  assert.equal(result.cancelled, true)
  assert.equal(result.timedOut, false)
  assert.equal(result.code, undefined)
  assert.ok(elapsed < 4_000, `cancellation did not answer boundedly (${elapsed}ms)`)
  await assertProcessGone(pid)
})

test('a cancelled command logged from its settle timer keeps the Session context', {
  skip: process.platform === 'win32',
  timeout: 15_000,
}, async () => {
  const binDir = await mkdtemp(join(tmpRoot, 'fake-git-'))
  const pidFile = join(tmpRoot, 'settle-descendant.pid')
  const fakeGit = join(binDir, 'git')
  await writeFile(
    fakeGit,
    [
      '#!/bin/sh',
      'sh -c "trap \'\' TERM; sleep 30" </dev/null >/dev/null 2>&1 &',
      `echo "$!" > ${shellQuote(pidFile)}`,
      'wait',
      '',
    ].join('\n'),
  )
  await chmod(fakeGit, 0o755)
  const savedPath = process.env.PATH
  process.env.PATH = `${binDir}:${savedPath ?? ''}`
  resetOutput()
  let pid = Number.NaN
  try {
    const controller = new AbortController()
    await runWithOutputSession('session-1', async () => {
      const pending = runGit(tmpRoot, ['status'], {
        signal: controller.signal,
        timeout: 10_000,
      })
      const deadline = Date.now() + 5_000
      while (Date.now() < deadline) {
        try {
          pid = Number.parseInt((await readFile(pidFile, 'utf8')).trim(), 10)
          if (Number.isInteger(pid) && pid > 0) break
        } catch {
          // The fake Git has not started its descendant yet.
        }
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      assert.ok(Number.isInteger(pid) && pid > 0, 'the fake Git did not start')
      controller.abort()
      const result = await pending
      assert.equal(result.failure, 'cancelled')
      assert.equal(result.timedOut, false)
    })
    await assertProcessGone(pid)
    const log = readOutput('session-1', 'git', 0)
    assert.ok(
      log.entries.some(
        (entry) => entry.message.includes('git status') && entry.message.includes('(cancelled)'),
      ),
      `the cancellation row did not keep its Session: ${JSON.stringify(log.entries)}`,
    )
    assert.equal(
      log.entries.some((entry) => entry.message.includes('(timeout)')),
      false,
    )
  } finally {
    if (Number.isInteger(pid) && pid > 0 && (await processAlive(pid))) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // Best-effort cleanup of a failed run.
      }
    }
    if (savedPath === undefined) delete process.env.PATH
    else process.env.PATH = savedPath
  }
})
