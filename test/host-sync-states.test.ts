/**
 * Repository row sync states: lightweight branch metadata queries, a short
 * cache invalidated by real repository changes and plugin writes, bounded
 * concurrency, and correct adaptive actions for real Git edge states.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { existsSync, constants as fsConstants } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { clearSyncStateCache, readSyncState } from '../src/host/git/sync-state.ts'
import type { GitGraphOperation, GitGraphRpcValues } from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''
let logCounter = 0

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

async function fixture(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Sync State Test')
  await git(directory, 'config', 'user.email', 'sync-state@example.test')
  return directory
}

async function commitEmpty(repo: string, message: string): Promise<void> {
  await git(repo, 'commit', '-q', '--allow-empty', '-m', message)
}

async function bareRemote(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '--bare', '-b', 'main')
  return directory
}

async function callAt<Operation extends GitGraphOperation>(
  baseUrl: string,
  op: Operation,
  payload: Record<string, unknown> = {},
): Promise<{ status: number; body: RpcReply<GitGraphRpcValues[Operation]> }> {
  const requestPayload = await withRepositoryId(baseUrl, 'session-1', op, payload)
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: 'session-1', op, ...requestPayload }),
  })
  return { status: response.status, body: (await response.json()) as RpcReply<never> }
}

/**
 * Find the real Git binary through the current PATH before a test shadows PATH.
 * @returns absolute Git executable path.
 */
async function findGitBinary(): Promise<string> {
  const names = process.platform === 'win32' ? ['git.exe', 'git'] : ['git']
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (directory === '') continue
    for (const name of names) {
      const candidate = join(directory, name)
      if (!existsSync(candidate)) continue
      try {
        await access(candidate, fsConstants.X_OK)
        return candidate
      } catch {
        // A non-executable candidate is not the Git binary.
      }
    }
  }
  throw new Error('Git was not found on PATH for the wrapper test')
}

/** A PATH wrapper that logs every Git invocation and its start/end time. */
interface GitWrapper {
  readonly realGit: string
  readonly logFile: string
  restore(): void
  calls(): Promise<
    Array<{ readonly args: string; readonly started: bigint; readonly ended: bigint }>
  >
}

async function wrapGit(): Promise<GitWrapper> {
  const realGit = await findGitBinary()
  const binDir = await mkdtemp(join(tmpRoot, 'git-bin-'))
  logCounter += 1
  const logFile = join(tmpRoot, `git-log-${logCounter}.log`)
  const script = [
    '#!/bin/sh',
    'start=$(date +%s%N)',
    'printf \'S %s %s %s\\n\' "$$" "$start" "$*" >> "$TEST_GIT_LOG"',
    'sleep 0.05',
    '"$TEST_REAL_GIT" "$@"',
    'status=$?',
    'end=$(date +%s%N)',
    'printf \'E %s %s %s\\n\' "$$" "$end" "$*" >> "$TEST_GIT_LOG"',
    'exit $status',
    '',
  ].join('\n')
  await writeFile(join(binDir, 'git'), script)
  await chmod(join(binDir, 'git'), 0o755)
  const savedPath = process.env.PATH
  const savedLog = process.env.TEST_GIT_LOG
  const savedReal = process.env.TEST_REAL_GIT
  process.env.PATH = `${binDir}${delimiter}${savedPath ?? ''}`
  process.env.TEST_GIT_LOG = logFile
  process.env.TEST_REAL_GIT = realGit
  return {
    realGit,
    logFile,
    restore(): void {
      if (savedPath === undefined) delete process.env.PATH
      else process.env.PATH = savedPath
      if (savedLog === undefined) delete process.env.TEST_GIT_LOG
      else process.env.TEST_GIT_LOG = savedLog
      if (savedReal === undefined) delete process.env.TEST_REAL_GIT
      else process.env.TEST_REAL_GIT = savedReal
    },
    async calls() {
      let text = ''
      try {
        text = await (await import('node:fs/promises')).readFile(logFile, 'utf8')
      } catch {
        return []
      }
      const starts = new Map<string, bigint>()
      const result: Array<{ args: string; started: bigint; ended: bigint }> = []
      for (const line of text.split('\n')) {
        if (line === '') continue
        const match = /^([SE]) (\d+) (\d+) (.*)$/.exec(line)
        if (match === null) continue
        const kind = match[1]
        const pid = match[2] ?? ''
        const time = BigInt(match[3] ?? '0')
        const args = match[4] ?? ''
        if (kind === 'S') {
          starts.set(pid, time)
          continue
        }
        const started = starts.get(pid)
        if (started === undefined) continue
        starts.delete(pid)
        result.push({ args, started, ended: time })
      }
      return result
    },
  }
}

/**
 * Maximum number of overlapping calls from logged start/end intervals.
 * @param calls - logged Git invocations.
 * @returns peak concurrency.
 */
function peakConcurrency(
  calls: ReadonlyArray<{ readonly started: bigint; readonly ended: bigint }>,
): number {
  const events: Array<{ readonly time: bigint; readonly delta: number }> = []
  for (const call of calls) {
    events.push({ time: call.started, delta: 1 })
    events.push({ time: call.ended, delta: -1 })
  }
  events.sort((left, right) => {
    if (left.time < right.time) return -1
    if (left.time > right.time) return 1
    return left.delta - right.delta
  })
  let active = 0
  let peak = 0
  for (const event of events) {
    active += event.delta
    peak = Math.max(peak, active)
  }
  return peak
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-sync-states-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-sync-states-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('sync states cover real ahead/behind, no remote, unborn, detached and local upstream', async () => {
  const local = await fixture('states')
  const remote = await bareRemote('states-remote')
  await commitEmpty(local, 'base')
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(local), { action: 'none', ahead: 0, behind: 0 })

  await git(local, 'remote', 'add', 'origin', remote)
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(local), { action: 'publish', ahead: 0, behind: 0 })

  await git(local, 'push', '-q', '-u', 'origin', 'main')
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(local), { action: 'sync', ahead: 0, behind: 0 })

  const peer = join(tmpRoot, 'states-peer')
  await execFile('git', ['clone', '-q', remote, peer])
  await git(peer, 'config', 'user.name', 'Peer')
  await git(peer, 'config', 'user.email', 'peer@example.test')
  await commitEmpty(peer, 'remote ahead')
  await git(peer, 'push', '-q', 'origin', 'main')
  await commitEmpty(local, 'local ahead')
  await git(local, 'fetch', '-q', 'origin')
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(local), { action: 'sync', ahead: 1, behind: 1 })

  await git(local, 'checkout', '-q', '--detach')
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(local), { action: 'none', ahead: 0, behind: 0 })

  await git(local, 'checkout', '-q', 'main')
  await git(local, 'branch', '--no-track', 'local-upstream', 'main')
  await git(local, 'branch', '--set-upstream-to=main', 'local-upstream')
  await git(local, 'checkout', '-q', 'local-upstream')
  clearSyncStateCache()
  assert.deepEqual(
    await readSyncState(local),
    { action: 'none', ahead: 0, behind: 0 },
    'a branch tracking another local branch has no usable remote action',
  )

  const unborn = await fixture('unborn')
  await git(unborn, 'remote', 'add', 'origin', remote)
  clearSyncStateCache()
  assert.deepEqual(await readSyncState(unborn), { action: 'none', ahead: 0, behind: 0 })
})

test('row state reads one ref command, reuses the cache and invalidates after real changes', async (t) => {
  if (process.platform === 'win32') {
    t.skip('the PATH wrapper test uses a POSIX shell script')
    return
  }
  const repo = await fixture('cache')
  const remote = await bareRemote('cache-remote')
  await commitEmpty(repo, 'base')
  await git(repo, 'remote', 'add', 'origin', remote)
  await git(repo, 'push', '-q', '-u', 'origin', 'main')
  clearSyncStateCache()
  const wrapper = await wrapGit()
  try {
    await withSessionServer(repo, async (baseUrl) => {
      const listed = await callAt(baseUrl, 'repositories')
      const repoId = listed.body.value.repositories[0]?.repoId
      assert.ok(repoId)
      const stateOf = async () => {
        const result = await callAt(baseUrl, 'repository-sync-states', { repoIds: [repoId] })
        assert.equal(result.status, 200)
        return result.body.value.actions[0]
      }

      const first = await stateOf()
      assert.deepEqual(
        { action: first?.action, ahead: first?.ahead, behind: first?.behind },
        { action: 'sync', ahead: 0, behind: 0 },
      )
      let calls = await wrapper.calls()
      assert.equal(
        calls.length,
        1,
        'a tracked branch needs one for-each-ref and no remote or status call',
      )
      assert.match(calls[0]?.args ?? '', /for-each-ref/)
      assert.equal(
        calls.some((call) => call.args.includes('status')),
        false,
      )
      assert.equal(
        calls.some((call) => call.args.includes('remote -v')),
        false,
      )

      const cached = await stateOf()
      assert.equal(cached?.action, 'sync')
      calls = await wrapper.calls()
      assert.equal(calls.length, 1, 'the short cache answers without another Git process')

      await execFile(wrapper.realGit, ['commit', '-q', '--allow-empty', '-m', 'ahead'], {
        cwd: repo,
      })
      const changed = await stateOf()
      assert.equal(changed?.action, 'sync')
      assert.equal(changed?.ahead, 1, 'an external ref change invalidates the cached answer')
      calls = await wrapper.calls()
      assert.equal(calls.length, 2)
    })
  } finally {
    wrapper.restore()
  }
})

test('a plugin write invalidates the cached row state and publish flips it to sync', async (t) => {
  if (process.platform === 'win32') {
    t.skip('the PATH wrapper test uses a POSIX shell script')
    return
  }
  const repo = await fixture('write')
  const remote = await bareRemote('write-remote')
  await commitEmpty(repo, 'base')
  await git(repo, 'remote', 'add', 'origin', remote)
  clearSyncStateCache()
  const wrapper = await wrapGit()
  try {
    await withSessionServer(repo, async (baseUrl) => {
      const listed = await callAt(baseUrl, 'repositories')
      const repoId = listed.body.value.repositories[0]?.repoId
      assert.ok(repoId)
      const stateOf = async () => {
        const result = await callAt(baseUrl, 'repository-sync-states', { repoIds: [repoId] })
        assert.equal(result.status, 200)
        return result.body.value.actions[0]
      }
      const before = await stateOf()
      assert.equal(before?.action, 'publish')
      let calls = await wrapper.calls()
      assert.equal(calls.length, 2, 'publish classification reads refs plus remote names')
      assert.equal(
        calls.some((call) => call.args.includes('status')),
        false,
      )
      assert.equal(
        calls.some((call) => call.args.includes('remote -v')),
        false,
      )
      const publishCall = await callAt(baseUrl, 'publish')
      assert.equal(publishCall.status, 200)
      const after = await stateOf()
      assert.equal(
        after?.action,
        'sync',
        'the write cleared the entry and the new upstream is read',
      )
      const afterPublish = await wrapper.calls()
      const refCalls = afterPublish.filter((call) => call.args.includes('for-each-ref'))
      assert.equal(refCalls.length, 2, 'the cache was invalidated by the write')
      calls = afterPublish
      assert.ok(calls.length > 2)
    })
  } finally {
    wrapper.restore()
  }
})

test('the row-state cache expires after its TTL even when nothing changed', async (t) => {
  if (process.platform === 'win32') {
    t.skip('the PATH wrapper test uses a POSIX shell script')
    return
  }
  const repo = await fixture('ttl')
  await commitEmpty(repo, 'base')
  clearSyncStateCache()
  const wrapper = await wrapGit()
  try {
    let clock = 0
    const now = (): number => clock
    const first = await readSyncState(repo, { ttlMs: 1000, now })
    assert.equal(first.action, 'none')
    assert.equal((await wrapper.calls()).length, 2)
    clock += 500
    await readSyncState(repo, { ttlMs: 1000, now })
    assert.equal((await wrapper.calls()).length, 2, 'inside the TTL the cached answer is reused')
    clock += 1000
    await readSyncState(repo, { ttlMs: 1000, now })
    assert.equal((await wrapper.calls()).length, 4, 'after the TTL the repository is read again')
  } finally {
    wrapper.restore()
  }
})

test('a batch of repositories limits concurrent Git processes and uses only light commands', async (t) => {
  if (process.platform === 'win32') {
    t.skip('the PATH wrapper test uses a POSIX shell script')
    return
  }
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'batch-'))
  const repositoryCount = 6
  for (let index = 0; index < repositoryCount; index += 1) {
    const repo = join(sessionDirectory, `repo-${index}`)
    await mkdir(repo)
    await git(repo, 'init', '-q', '-b', 'main')
    await git(repo, 'config', 'user.name', 'Batch Test')
    await git(repo, 'config', 'user.email', 'batch@example.test')
    await commitEmpty(repo, 'base')
  }
  clearSyncStateCache()
  const wrapper = await wrapGit()
  try {
    await withSessionServer(sessionDirectory, async (baseUrl) => {
      const listed = await callAt(baseUrl, 'repositories')
      const repoIds = listed.body.value.repositories.map((entry) => entry.repoId)
      assert.equal(repoIds.length, repositoryCount)
      const result = await callAt(baseUrl, 'repository-sync-states', { repoIds })
      assert.equal(result.status, 200)
      assert.deepEqual(
        result.body.value.actions.map((entry) => entry.action),
        Array.from({ length: repositoryCount }, () => 'none'),
      )
      const calls = await wrapper.calls()
      assert.equal(
        calls.length,
        repositoryCount * 2,
        'each untracked row reads refs and remote names',
      )
      assert.equal(
        calls.some((call) => call.args.includes('status')),
        false,
      )
      assert.equal(
        calls.some((call) => call.args.includes('remote -v')),
        false,
      )
      const peak = peakConcurrency(calls)
      assert.ok(peak <= 4, `peak Git concurrency ${peak} exceeded the batch bound`)
      assert.ok(peak >= 2, `the wrapper must observe real overlap, saw ${peak}`)
    })
  } finally {
    wrapper.restore()
  }
})
