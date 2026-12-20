/**
 * Real Git regressions for discard side semantics and rename-aware file actions.
 *
 * Every test builds an isolated repository under a module-level temporary root
 * and drives the real RPC route, so index and worktree contents are asserted
 * against Git itself.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type { ChangeEntry, GitGraphOperation, GitGraphRpcValues } from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/** Create one initialized repository with a deterministic identity. */
async function fixture(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Changes Test')
  await git(directory, 'config', 'user.email', 'changes@example.test')
  return directory
}

/** Commit all files in the repository. */
async function commitAll(repo: string, message = 'base'): Promise<void> {
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', message)
}

interface CallResult<T> {
  status: number
  body: RpcReply<T>
}

async function callAt<Operation extends GitGraphOperation>(
  baseUrl: string,
  op: Operation,
  payload: Record<string, unknown> = {},
): Promise<CallResult<GitGraphRpcValues[Operation]>> {
  const requestPayload = await withRepositoryId(baseUrl, 'session-1', op, payload)
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: 'session-1', op, ...requestPayload }),
  })
  return { status: response.status, body: (await response.json()) as RpcReply<never> }
}

async function filesAt(baseUrl: string): Promise<readonly ChangeEntry[]> {
  const status = await callAt(baseUrl, 'status')
  assert.equal(status.body.ok, true)
  if (!status.body.ok) return []
  return status.body.value.files
}

function entry(files: readonly ChangeEntry[], path: string): ChangeEntry {
  const file = files.find((candidate) => candidate.path === path)
  assert.ok(file, `the status did not report ${path}`)
  return file
}

async function indexContent(repo: string, path: string): Promise<string> {
  return git(repo, 'show', `:${path}`)
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-changes-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-changes-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('discarding unstaged changes restores from the index and keeps staged content', async () => {
  const repo = await fixture('partial')
  await writeFile(join(repo, 'note.txt'), 'v1\n')
  await commitAll(repo)
  await writeFile(join(repo, 'note.txt'), 'v1\nstaged\n')
  await git(repo, 'add', 'note.txt')
  await writeFile(join(repo, 'note.txt'), 'v1\nstaged\nworktree\n')

  await withSessionServer(repo, async (baseUrl) => {
    const before = entry(await filesAt(baseUrl), 'note.txt')
    assert.equal(before.x, 'M')
    assert.equal(before.y, 'M')

    const discarded = await callAt(baseUrl, 'discard', {
      side: 'worktree',
      entries: [{ path: 'note.txt' }],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'note.txt'), 'utf8'), 'v1\nstaged\n')
    assert.equal(await indexContent(repo, 'note.txt'), 'v1\nstaged\n')
    const after = entry(await filesAt(baseUrl), 'note.txt')
    assert.equal(after.x, 'M')
    assert.equal(after.y, '.')
  })
})

test('discarding unstaged changes on a newly staged file keeps it staged and in the worktree', async () => {
  const repo = await fixture('staged-new')
  await writeFile(join(repo, 'base.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'fresh.txt'), 'fresh\n')
  await git(repo, 'add', 'fresh.txt')
  await writeFile(join(repo, 'fresh.txt'), 'fresh\nmore\n')

  await withSessionServer(repo, async (baseUrl) => {
    const before = entry(await filesAt(baseUrl), 'fresh.txt')
    assert.equal(before.x, 'A')
    assert.equal(before.y, 'M')

    const discarded = await callAt(baseUrl, 'discard', {
      side: 'worktree',
      entries: [{ path: 'fresh.txt', untracked: false }],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'fresh.txt'), 'utf8'), 'fresh\n')
    assert.equal(await indexContent(repo, 'fresh.txt'), 'fresh\n')
    const after = entry(await filesAt(baseUrl), 'fresh.txt')
    assert.equal(after.x, 'A')
    assert.equal(after.y, '.')
  })
})

test('discarding unstaged changes on a modified staged rename keeps the rename staged', async () => {
  const repo = await fixture('staged-rename-modified')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await git(repo, 'mv', 'old.txt', 'new.txt')
  await writeFile(join(repo, 'new.txt'), 'old\nmodified\n')

  await withSessionServer(repo, async (baseUrl) => {
    const before = entry(await filesAt(baseUrl), 'new.txt')
    assert.equal(before.kind, 'renamed')
    assert.equal(before.origPath, 'old.txt')
    assert.equal(before.x, 'R')
    assert.equal(before.y, 'M')

    const discarded = await callAt(baseUrl, 'discard', {
      side: 'worktree',
      entries: [{ path: 'new.txt', origPath: 'old.txt' }],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'old\n')
    await assert.rejects(lstat(join(repo, 'old.txt')))
    const after = await filesAt(baseUrl)
    assert.equal(after.length, 1)
    const renamed = entry(after, 'new.txt')
    assert.equal(renamed.kind, 'renamed')
    assert.equal(renamed.origPath, 'old.txt')
    assert.equal(renamed.x, 'R')
    assert.equal(renamed.y, '.')
  })
})

test('discard all applies each worktree target with its own semantics across mixed changes', async () => {
  const repo = await fixture('discard-all-mixed')
  await writeFile(join(repo, 'partial.txt'), 'base\n')
  await writeFile(join(repo, 'plain.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'partial.txt'), 'base\nstaged\n')
  await git(repo, 'add', 'partial.txt')
  await writeFile(join(repo, 'partial.txt'), 'base\nstaged\nunstaged\n')
  await writeFile(join(repo, 'plain.txt'), 'base\nchanged\n')
  await writeFile(join(repo, 'fresh.txt'), 'fresh\n')
  await git(repo, 'add', 'fresh.txt')
  await writeFile(join(repo, 'fresh.txt'), 'fresh\nmore\n')
  await writeFile(join(repo, 'temp.txt'), 'temporary\n')

  await withSessionServer(repo, async (baseUrl) => {
    const discarded = await callAt(baseUrl, 'discard', {
      side: 'worktree',
      entries: [
        { path: 'partial.txt', untracked: false },
        { path: 'plain.txt', untracked: false },
        { path: 'fresh.txt', untracked: false },
        { path: 'temp.txt', untracked: true },
      ],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'partial.txt'), 'utf8'), 'base\nstaged\n')
    assert.equal(await readFile(join(repo, 'plain.txt'), 'utf8'), 'base\n')
    assert.equal(await readFile(join(repo, 'fresh.txt'), 'utf8'), 'fresh\n')
    await assert.rejects(lstat(join(repo, 'temp.txt')))
    const files = await filesAt(baseUrl)
    assert.equal(entry(files, 'partial.txt').x, 'M')
    assert.equal(entry(files, 'partial.txt').y, '.')
    assert.equal(entry(files, 'fresh.txt').x, 'A')
    assert.equal(entry(files, 'fresh.txt').y, '.')
    assert.equal(
      files.some((file) => file.path === 'plain.txt' || file.path === 'temp.txt'),
      false,
    )
  })
})

test('a discard batch continues after a failed item, reports discard-partial and keeps completed work', async () => {
  const repo = await fixture('discard-partial-failure')
  await writeFile(join(repo, 'tracked.txt'), 'base\n')
  await writeFile(join(repo, 'staged.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'tracked.txt'), 'base\nchanged\n')
  await writeFile(join(repo, 'staged.txt'), 'base\nstaged\n')
  await git(repo, 'add', 'staged.txt')
  await writeFile(join(repo, 'temp.txt'), 'temporary\n')

  await withSessionServer(repo, async (baseUrl) => {
    const discarded = await callAt(baseUrl, 'discard', {
      side: 'worktree',
      entries: [
        { path: 'tracked.txt', untracked: false },
        { path: 'staged.txt', untracked: true },
        { path: 'temp.txt', untracked: true },
      ],
    })
    assert.equal(discarded.body.ok, false)
    assert.equal(discarded.body.error?.code, 'discard-partial')
    assert.equal(await readFile(join(repo, 'tracked.txt'), 'utf8'), 'base\n')
    assert.equal(await readFile(join(repo, 'staged.txt'), 'utf8'), 'base\nstaged\n')
    assert.equal(await indexContent(repo, 'staged.txt'), 'base\nstaged\n')
    await assert.rejects(lstat(join(repo, 'temp.txt')))
    const files = await filesAt(baseUrl)
    const staged = entry(files, 'staged.txt')
    assert.equal(staged.x, 'M')
    assert.equal(staged.y, '.')
    assert.equal(
      files.some((file) => file.path === 'tracked.txt'),
      false,
    )
  })
})

test('unstaging a modified staged rename restores both paths without a staged deletion', async () => {
  const repo = await fixture('unstage-rename')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await git(repo, 'mv', 'old.txt', 'new.txt')
  await writeFile(join(repo, 'new.txt'), 'old\nmodified\n')

  await withSessionServer(repo, async (baseUrl) => {
    const before = entry(await filesAt(baseUrl), 'new.txt')
    assert.equal(before.kind, 'renamed')
    assert.equal(before.origPath, 'old.txt')

    const unstaged = await callAt(baseUrl, 'unstage', {
      entries: [{ path: 'new.txt', origPath: 'old.txt' }],
    })
    assert.equal(unstaged.body.ok, true)
    const files = await filesAt(baseUrl)
    const old = entry(files, 'old.txt')
    assert.equal(old.x, '.')
    assert.equal(old.y, 'D')
    const renamed = entry(files, 'new.txt')
    assert.equal(renamed.kind, 'untracked')
    assert.equal(renamed.untracked, true)
    assert.equal(
      files.some((file) => file.x === 'D'),
      false,
      'no staged deletion remains after unstaging the rename',
    )
    assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'old\nmodified\n')
    assert.equal(await indexContent(repo, 'old.txt'), 'old\n')
  })
})

test('discarding staged content restores the index and keeps the working file', async () => {
  const repo = await fixture('discard-index-rename')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await git(repo, 'mv', 'old.txt', 'new.txt')
  await writeFile(join(repo, 'new.txt'), 'old\nmodified\n')

  await withSessionServer(repo, async (baseUrl) => {
    const discarded = await callAt(baseUrl, 'discard', {
      side: 'index',
      entries: [{ path: 'new.txt', origPath: 'old.txt' }],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'old\nmodified\n')
    await assert.rejects(lstat(join(repo, 'old.txt')))
    const files = await filesAt(baseUrl)
    const old = entry(files, 'old.txt')
    assert.equal(old.x, '.')
    assert.equal(old.y, 'D')
    const renamed = entry(files, 'new.txt')
    assert.equal(renamed.kind, 'untracked')
    assert.equal(renamed.untracked, true)
    assert.equal(
      files.some((file) => file.x === 'D' || file.x === 'R'),
      false,
    )
    assert.equal(await indexContent(repo, 'old.txt'), 'old\n')
  })
})

test('discarding staged content of a newly added file leaves its worktree content untracked', async () => {
  const repo = await fixture('discard-index-new')
  await writeFile(join(repo, 'base.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'added.txt'), 'one\n')
  await git(repo, 'add', 'added.txt')
  await writeFile(join(repo, 'added.txt'), 'one\ntwo\n')

  await withSessionServer(repo, async (baseUrl) => {
    const discarded = await callAt(baseUrl, 'discard', {
      side: 'index',
      entries: [{ path: 'added.txt' }],
    })
    assert.equal(discarded.body.ok, true)
    assert.equal(await readFile(join(repo, 'added.txt'), 'utf8'), 'one\ntwo\n')
    const files = await filesAt(baseUrl)
    const added = entry(files, 'added.txt')
    assert.equal(added.kind, 'untracked')
    assert.equal(added.untracked, true)
  })
})

test('staging an unstaged rename stages both the old and new paths', async () => {
  const repo = await fixture('stage-unstaged-rename')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await rename(join(repo, 'old.txt'), join(repo, 'moved.txt'))
  await git(repo, 'add', '-N', 'moved.txt')

  await withSessionServer(repo, async (baseUrl) => {
    const before = entry(await filesAt(baseUrl), 'moved.txt')
    assert.equal(before.kind, 'renamed')
    assert.equal(before.origPath, 'old.txt')
    assert.equal(before.x, '.')
    assert.equal(before.y, 'R')

    const staged = await callAt(baseUrl, 'stage', {
      entries: [{ path: 'moved.txt', origPath: 'old.txt' }],
    })
    assert.equal(staged.body.ok, true)
    const files = await filesAt(baseUrl)
    assert.equal(files.length, 1)
    const renamed = entry(files, 'moved.txt')
    assert.equal(renamed.kind, 'renamed')
    assert.equal(renamed.origPath, 'old.txt')
    assert.equal(renamed.x, 'R')
    assert.equal(renamed.y, '.')
    assert.equal(await indexContent(repo, 'moved.txt'), 'old\n')
  })
})

test('staging a modified staged rename updates the index and keeps the deletion staged', async () => {
  const repo = await fixture('stage-staged-rename')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await git(repo, 'mv', 'old.txt', 'new.txt')
  await writeFile(join(repo, 'new.txt'), 'old\nmodified\n')

  await withSessionServer(repo, async (baseUrl) => {
    const staged = await callAt(baseUrl, 'stage', {
      entries: [{ path: 'new.txt', origPath: 'old.txt' }],
    })
    assert.equal(staged.body.ok, true)
    assert.equal(await indexContent(repo, 'new.txt'), 'old\nmodified\n')
    const files = await filesAt(baseUrl)
    const added = entry(files, 'new.txt')
    assert.equal(added.x, 'A')
    assert.equal(added.y, '.')
    const removed = entry(files, 'old.txt')
    assert.equal(removed.x, 'D')
    assert.equal(removed.y, '.')
  })
})

test('staging a staged rename leaves a recreated old path untracked', async () => {
  const repo = await fixture('stage-staged-rename-recreated')
  await writeFile(join(repo, 'old.txt'), 'old\n')
  await commitAll(repo)
  await git(repo, 'mv', 'old.txt', 'new.txt')
  await writeFile(join(repo, 'new.txt'), 'old\nmodified\n')
  await writeFile(join(repo, 'old.txt'), 'recreated\n')

  await withSessionServer(repo, async (baseUrl) => {
    const staged = await callAt(baseUrl, 'stage', {
      entries: [{ path: 'new.txt', origPath: 'old.txt' }],
    })
    assert.equal(staged.body.ok, true)
    assert.equal(await indexContent(repo, 'new.txt'), 'old\nmodified\n')
    await assert.rejects(git(repo, 'ls-files', '--error-unmatch', '--', 'old.txt'))
    const files = await filesAt(baseUrl)
    const renamed = entry(files, 'new.txt')
    assert.equal(renamed.x, 'A')
    assert.equal(renamed.y, '.')
    const oldEntries = files.filter((file) => file.path === 'old.txt')
    assert.equal(oldEntries.length, 2)
    assert.ok(oldEntries.some((file) => file.x === 'D' && file.y === '.'))
    assert.ok(oldEntries.some((file) => file.kind === 'untracked' && file.untracked))
    assert.equal(await readFile(join(repo, 'old.txt'), 'utf8'), 'recreated\n')
  })
})

test('file action wire validation rejects malformed entries, sides and rename sources before writing', async () => {
  const repo = await fixture('action-validation')
  await writeFile(join(repo, 'staged.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'staged.txt'), 'base\nstaged\n')
  await git(repo, 'add', 'staged.txt')
  await writeFile(join(repo, 'temp.txt'), 'temporary\n')

  await withSessionServer(repo, async (baseUrl) => {
    for (const payload of [
      { entries: [{ path: 'staged.txt' }] },
      { side: 'other', entries: [{ path: 'staged.txt' }] },
      { side: 'worktree', entries: [] },
      { side: 'worktree', entries: [{ path: 'staged.txt', origPath: 42 }] },
    ]) {
      const refused = await callAt(baseUrl, 'discard', payload)
      assert.equal(refused.body.ok, false)
      assert.equal(refused.body.error?.code, 'bad-request')
    }
    const escaped = await callAt(baseUrl, 'stage', {
      entries: [{ path: 'staged.txt', origPath: '../outside.txt' }],
    })
    assert.equal(escaped.body.ok, false)
    assert.equal(escaped.body.error?.code, 'path-outside-repository')
    const optionShaped = await callAt(baseUrl, 'unstage', {
      entries: [{ path: 'staged.txt', origPath: '--keep.txt' }],
    })
    assert.equal(optionShaped.body.ok, false)
    assert.equal(optionShaped.body.error?.code, 'bad-request')
    const badIndexBatch = await callAt(baseUrl, 'discard', {
      side: 'index',
      entries: [{ path: 'staged.txt' }, { path: 'temp.txt', untracked: true }],
    })
    assert.equal(badIndexBatch.body.ok, false)
    assert.equal(badIndexBatch.body.error?.code, 'bad-request')
    assert.equal(await indexContent(repo, 'staged.txt'), 'base\nstaged\n')
    const files = await filesAt(baseUrl)
    assert.equal(entry(files, 'staged.txt').x, 'M')
    assert.equal(entry(files, 'temp.txt').untracked, true)
  })
})
