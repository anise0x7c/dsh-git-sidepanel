/**
 * Request-cancellation behavior of the real Host route: a browser abort or
 * disconnect stops the Git process group the request started, logs it as
 * cancelled instead of a timeout, and leaves the server healthy for later
 * requests.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type { GitGraphRpcValues } from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'

const execFile = promisify(execFileCallback)
const SESSION_ID = 'session-1'
let tmpRoot = ''

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dshgg-request-cancel-'))
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/**
 * Create a repository with one staged file and a long-running pre-commit hook
 * that ignores SIGTERM and leaves a descendant writing its pid to a file.
 * @returns repository directory and descendant pid file path.
 */
async function createHookedRepository(): Promise<{ directory: string; pidFile: string }> {
  const directory = await mkdtemp(join(tmpRoot, 'repo-'))
  const pidFile = join(tmpRoot, `hook-${Date.now()}-${Math.random().toString(16).slice(2)}.pid`)
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Cancel Test')
  await git(directory, 'config', 'user.email', 'cancel@example.test')
  await writeFile(join(directory, 'staged.txt'), 'staged\n')
  await git(directory, 'add', 'staged.txt')
  const hook = join(directory, '.git', 'hooks', 'pre-commit')
  const quoted = `'${pidFile.replaceAll("'", "'\\''")}'`
  await writeFile(
    hook,
    ['#!/bin/sh', "trap '' TERM", 'sleep 30 &', `echo "$!" > ${quoted}`, 'wait', ''].join('\n'),
  )
  await chmod(hook, 0o755)
  return { directory, pidFile }
}

/**
 * Wait for a pid file the hook writes.
 * @param pidFile - file containing the descendant pid.
 * @param timeoutMs - how long to wait.
 * @returns parsed pid.
 */
async function waitForPid(pidFile: string, timeoutMs = 5_000): Promise<number> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const pid = Number.parseInt((await readFile(pidFile, 'utf8')).trim(), 10)
      if (Number.isInteger(pid) && pid > 0) return pid
    } catch {
      // The hook has not started yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.fail('the hooked Git process did not start')
}

/** Whether a process still exists, ignoring an already reaped zombie. */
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

/** Assert a process stops within a short grace period. */
async function assertProcessGone(pid: number): Promise<void> {
  const deadline = Date.now() + 2_000
  while (await processAlive(pid)) {
    if (Date.now() >= deadline) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(await processAlive(pid), false, `process ${pid} is still running`)
}

/** POST one JSON RPC request to the real test route. */
async function post(
  base: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(`${base}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  })
}

test('a disconnected request cancels its Git process group and leaves the Host usable', {
  skip: process.platform === 'win32',
  timeout: 30_000,
}, async () => {
  const { directory, pidFile } = await createHookedRepository()
  await withSessionServer(directory, async (base) => {
    const payload = await withRepositoryId(base, SESSION_ID, 'commit', { message: 'hooked' })
    const controller = new AbortController()
    const pending = post(
      base,
      { sessionId: SESSION_ID, op: 'commit', ...payload },
      controller.signal,
    ).catch(() => undefined)
    const pid = await waitForPid(pidFile)
    controller.abort()
    await pending
    await assertProcessGone(pid)

    const deadline = Date.now() + 5_000
    let messages: string[] = []
    while (Date.now() < deadline) {
      const response = await post(base, { sessionId: SESSION_ID, op: 'output', channel: 'git' })
      const body = (await response.json()) as {
        ok?: boolean
        value?: GitGraphRpcValues['output']
      }
      messages = (body.value?.entries ?? []).map((entry) => entry.message)
      if (
        messages.some(
          (message) => message.includes('git commit') && message.includes('(cancelled)'),
        )
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.ok(
      messages.some((message) => message.includes('git commit') && message.includes('(cancelled)')),
      `the Git log did not record the cancellation: ${JSON.stringify(messages)}`,
    )
    assert.equal(
      messages.some((message) => message.includes('(timeout)')),
      false,
      'cancellation is not reported as a timeout',
    )
    const history = await post(base, {
      sessionId: SESSION_ID,
      op: 'history',
      repoId: payload.repoId,
    })
    assert.equal(history.status, 200)
    const historyBody = (await history.json()) as { ok?: boolean }
    assert.equal(historyBody.ok, true, 'the server still serves normal requests')
  })
})

test('a normal response completion never cancels later work', async () => {
  const { directory } = await createHookedRepository()
  // Remove the hook so a plain commit completes normally.
  await rm(join(directory, '.git', 'hooks', 'pre-commit'))
  await withSessionServer(directory, async (base) => {
    const payload = await withRepositoryId(base, SESSION_ID, 'commit', { message: 'normal' })
    const response = await post(base, { sessionId: SESSION_ID, op: 'commit', ...payload })
    const body = (await response.json()) as { ok?: boolean }
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)

    const status = await post(base, {
      sessionId: SESSION_ID,
      op: 'status',
      repoId: payload.repoId,
    })
    assert.equal(status.status, 200)
    const output = await post(base, { sessionId: SESSION_ID, op: 'output', channel: 'git' })
    const outputBody = (await output.json()) as {
      value?: GitGraphRpcValues['output']
    }
    assert.equal(
      (outputBody.value?.entries ?? []).some((entry) => entry.message.includes('(cancelled)')),
      false,
      'a normal response is not cancelled by the request lifecycle',
    )
  })
})
