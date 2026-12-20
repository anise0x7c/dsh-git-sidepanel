/**
 * Bounded history paging: the Host caps the total commits it will return,
 * reports the cap on the wire with `hasMore: false`, skips Git for offsets at
 * or beyond the cap, and still keeps real merge topology order inside the cap.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { readHistory } from '../src/host/git/history.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

async function fixture(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'History Limit Test')
  await git(directory, 'config', 'user.email', 'history-limit@example.test')
  return directory
}

async function rpcHistory(
  baseUrl: string,
  payload: Record<string, unknown> = {},
): Promise<{ status: number; body: RpcReply<Record<string, unknown>> }> {
  const requestPayload = await withRepositoryId(baseUrl, 'session-1', 'history', payload)
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: 'session-1', op: 'history', ...requestPayload }),
  })
  return {
    status: response.status,
    body: (await response.json()) as RpcReply<Record<string, unknown>>,
  }
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-history-limit-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-history-limit-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('history caps the total across pages, reports truncated and rejects deeper offsets', async () => {
  const repo = await fixture('capped')
  for (let index = 0; index < 62; index += 1) {
    await git(repo, 'commit', '--allow-empty', '-m', `commit ${index}`)
  }

  const first = await readHistory(repo, 0, { maxCommits: 61 })
  assert.equal(first.commits.length, 60)
  assert.equal(first.commits[0]?.subject, 'commit 61')
  assert.equal(first.hasMore, true)
  assert.equal(first.truncated, false)
  assert.equal(first.limit, 61)

  const second = await readHistory(repo, 60, { maxCommits: 61 })
  assert.equal(second.commits.length, 1)
  assert.equal(second.commits[0]?.subject, 'commit 1')
  assert.equal(second.hasMore, false, 'the cap stops paging rather than offering more')
  assert.equal(second.truncated, true, 'the response states that older commits were not loaded')
  assert.equal(second.limit, 61)

  for (const offset of [61, 600, 100_000]) {
    const tail = await readHistory(repo, offset, { maxCommits: 61 })
    assert.deepEqual(tail.commits, [], `offset ${offset}`)
    assert.equal(tail.hasMore, false)
    assert.equal(tail.truncated, true)
    assert.equal(tail.limit, 61)
  }

  const small = await readHistory(repo, 0, { maxCommits: 3 })
  assert.equal(small.commits.length, 3)
  assert.equal(small.commits[0]?.subject, 'commit 61')
  assert.equal(small.commits[2]?.subject, 'commit 59')
  assert.equal(small.hasMore, false)
  assert.equal(small.truncated, true)
  assert.equal(small.limit, 3)
})

test('a bounded page preserves real merge topology order', async () => {
  const repo = await fixture('merge')
  await writeFile(join(repo, 'root.txt'), 'root\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'root')
  await writeFile(join(repo, 'main.txt'), 'main\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'main work')
  await git(repo, 'checkout', '-q', '-b', 'feature')
  await writeFile(join(repo, 'feature.txt'), 'feature\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'feature work')
  await git(repo, 'checkout', '-q', 'main')
  await git(repo, 'merge', '-q', '--no-ff', 'feature', '-m', 'merge feature')

  const all = await readHistory(repo, 0, { maxCommits: 10 })
  assert.equal(all.commits.length, 4)
  assert.equal(all.hasMore, false)
  assert.equal(all.truncated, false)
  assert.equal(all.commits[0]?.subject, 'merge feature')
  assert.equal(all.commits[0]?.parents.length, 2)

  const bounded = await readHistory(repo, 0, { maxCommits: 3 })
  assert.equal(bounded.commits.length, 3)
  assert.equal(bounded.hasMore, false)
  assert.equal(bounded.truncated, true)
  const positions = new Map(bounded.commits.map((commit, index) => [commit.oid, index]))
  for (const [index, commit] of bounded.commits.entries()) {
    for (const parent of commit.parents) {
      const parentIndex = positions.get(parent)
      if (parentIndex !== undefined) {
        assert.ok(parentIndex > index, 'a loaded parent never appears before its child')
      }
    }
  }
})

test('the history RPC reports the default limit and truncation fields', async () => {
  const repo = await fixture('rpc')
  for (let index = 0; index < 62; index += 1) {
    await git(repo, 'commit', '--allow-empty', '-m', `commit ${index}`)
  }

  await withSessionServer(repo, async (baseUrl) => {
    const first = await rpcHistory(baseUrl)
    assert.equal(first.status, 200)
    assert.equal(first.body.ok, true)
    assert.equal(first.body.value.limit, 600)
    assert.equal(first.body.value.truncated, false)
    assert.equal(first.body.value.hasMore, true)
    assert.equal((first.body.value.commits as unknown[]).length, 60)

    const last = await rpcHistory(baseUrl, { offset: 61 })
    assert.equal(last.status, 200)
    assert.equal(last.body.value.hasMore, false)
    assert.equal(last.body.value.truncated, false)
    assert.equal((last.body.value.commits as unknown[]).length, 1)

    for (const offset of [600, 10_000]) {
      const beyond = await rpcHistory(baseUrl, { offset })
      assert.equal(beyond.status, 200, `offset ${offset}`)
      assert.equal(beyond.body.ok, true)
      assert.deepEqual(beyond.body.value.commits, [])
      assert.equal(beyond.body.value.hasMore, false)
      assert.equal(beyond.body.value.truncated, true)
      assert.equal(beyond.body.value.limit, 600)
    }
  })
})
