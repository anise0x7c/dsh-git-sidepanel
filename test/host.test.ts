/**
 * Host-flow tests over the real loopback RPC route and real temporary Git
 * repositories.
 */
import assert from 'node:assert/strict'
import { lstat, mkdir, readFile, realpath, rm, stat, symlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { after, before, test } from 'node:test'
import type { ChangeEntry, WorkingTreeDiff } from '../src/shared/git.ts'
import { git, makeTempDir, makeTempRoot, removeTempRoot, write } from './support/git-repo.ts'
import { call, type RpcResult, withHost } from './support/host.ts'

let tmpRoot = ''

before(async () => {
  tmpRoot = await makeTempRoot('dsh-git-sidepanel-host')
})

after(async () => {
  if (tmpRoot !== '') await removeTempRoot(tmpRoot)
})

async function initRepoAt(directory: string, files: Record<string, string> = {}): Promise<string> {
  await mkdir(directory, { recursive: true })
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Host Flow Test')
  await git(directory, 'config', 'user.email', 'host-flow@example.test')
  const entries = Object.entries(files)
  if (entries.length > 0) {
    for (const [path, content] of entries) await write(directory, path, content)
    await git(directory, 'add', '-A')
    await git(directory, 'commit', '-q', '-m', 'initial commit')
  }
  return directory
}

async function createRepo(name: string, files: Record<string, string> = {}): Promise<string> {
  return initRepoAt(await makeTempDir(tmpRoot, name), files)
}

async function createConflictRepo(name: string): Promise<{ repo: string; beforeMerge: string }> {
  const repo = await createRepo(name, { 'conflict.txt': 'base\n', 'other.txt': 'other\n' })
  await git(repo, 'checkout', '-q', '-b', 'side')
  await write(repo, 'conflict.txt', 'side\n')
  await git(repo, 'commit', '-q', '-am', 'side change')
  await git(repo, 'checkout', '-q', 'main')
  await write(repo, 'conflict.txt', 'main\n')
  await git(repo, 'commit', '-q', '-am', 'main change')
  const beforeMerge = await head(repo)
  await assert.rejects(git(repo, 'merge', 'side'))
  return { repo, beforeMerge }
}

async function createBare(name: string): Promise<string> {
  const directory = await makeTempDir(tmpRoot, name)
  await git(directory, 'init', '-q', '--bare', '-b', 'main')
  return directory
}

async function head(directory: string): Promise<string> {
  return (await git(directory, 'rev-parse', 'HEAD')).trim()
}

async function refValue(directory: string, ref: string): Promise<string | null> {
  try {
    return (await git(directory, 'rev-parse', '--verify', ref)).trim()
  } catch {
    return null
  }
}

function changed(files: readonly ChangeEntry[], path: string): ChangeEntry {
  const file = files.find((entry) => entry.path === path)
  assert.ok(file, `status did not report ${path}`)
  return file
}

function ok<T>(reply: RpcResult<T>): T {
  if (!reply.body.ok) {
    assert.fail(`${reply.status} ${reply.body.error.code}: ${reply.body.error.message}`)
  }
  return reply.body.value
}

async function readWorkingDiff(base: string, path: string): Promise<WorkingTreeDiff> {
  const diff = ok(await call(base, 'diff', { path }))
  if ('commit' in diff) throw new Error('expected a working-tree diff')
  return diff
}

function expectFailure(reply: RpcResult<unknown>, status: number, code: string): string {
  assert.equal(reply.status, status)
  assert.equal(reply.body.ok, false)
  if (reply.body.ok) assert.fail('expected a failure envelope')
  assert.equal(reply.body.error.code, code)
  return reply.body.error.message
}

async function createPeer(bare: string, name: string): Promise<string> {
  const peer = await makeTempDir(tmpRoot, name)
  await git(peer, 'clone', '-q', bare, '.')
  await git(peer, 'config', 'user.name', 'Peer')
  await git(peer, 'config', 'user.email', 'peer@example.test')
  return peer
}

test('discovery and status report the containing repository and changed files', async () => {
  const repo = await createRepo('discovery', { 'tracked.txt': 'base\n' })
  const session = join(repo, 'work')
  await write(repo, 'work/notes.txt', 'draft\n')
  const nested = await initRepoAt(join(session, 'nested'), { 'nested.txt': 'nested\n' })
  await write(repo, 'tracked.txt', 'base\nchanged\n')
  const repoReal = await realpath(repo)

  await withHost(session, async (base) => {
    const listed = ok(await call(base, 'repositories'))
    assert.equal(await realpath(listed.sessionDirectory), await realpath(session))
    assert.equal(listed.truncated, false)
    assert.deepEqual(
      listed.repositories.map((entry) => entry.relativePath),
      ['..', 'nested'],
    )
    const containing = listed.repositories[0]
    assert.ok(containing)
    assert.equal(containing.root, repoReal)
    assert.equal(containing.name, basename(repo))
    assert.equal(containing.containsSession, true)
    assert.ok(!containing.repoId.includes(repoReal))
    const nestedEntry = listed.repositories[1]
    assert.ok(nestedEntry)
    assert.equal(nestedEntry.root, await realpath(nested))
    assert.equal(nestedEntry.containsSession, false)

    const status = ok(await call(base, 'status', { repoId: containing.repoId }))
    assert.equal(status.repo.root, repoReal)
    assert.equal(status.repo.cwd, session)
    assert.equal(status.repo.branch, 'main')
    assert.equal(status.repo.detached, false)
    assert.equal(status.repo.unborn, false)
    const tracked = changed(status.files, 'tracked.txt')
    assert.equal(tracked.x, '.')
    assert.equal(tracked.y, 'M')
    assert.equal(changed(status.files, 'work/notes.txt').untracked, true)
  })
})

test('discovery classifies linked worktrees and submodules through Git', async () => {
  const session = await makeTempDir(tmpRoot, 'discovery-kinds')
  const source = await createRepo('discovery-submodule-source', { 'source.txt': 'source\n' })
  const base = await initRepoAt(join(session, 'base'), { 'base.txt': 'base\n' })
  const linked = join(session, 'linked')
  await git(base, 'worktree', 'add', '-q', linked, '-b', 'linked-branch')
  await git(base, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'sm')

  await withHost(session, async (baseUrl) => {
    const listed = ok(await call(baseUrl, 'repositories'))
    assert.equal(listed.truncated, false)
    assert.deepEqual(
      listed.repositories.map((entry) => [entry.relativePath, entry.kind]),
      [
        ['base', 'repository'],
        ['base/sm', 'submodule'],
        ['linked', 'worktree'],
      ],
    )
    for (const entry of listed.repositories) assert.equal(entry.containsSession, false)
  })
})

test('discovery ignores candidates whose Git metadata is not usable', async () => {
  const session = await makeTempDir(tmpRoot, 'discovery-broken')
  const valid = await initRepoAt(join(session, 'valid'), { 'valid.txt': 'valid\n' })
  await mkdir(join(session, 'empty-git', '.git'), { recursive: true })
  await write(session, 'bad-file/.git', 'gitdir: /nonexistent/repository\n')

  await withHost(session, async (baseUrl) => {
    const listed = ok(await call(baseUrl, 'repositories'))
    assert.deepEqual(
      listed.repositories.map((entry) => entry.relativePath),
      ['valid'],
    )
    assert.equal(listed.repositories[0]?.root, await realpath(valid))
    assert.equal(listed.repositories[0]?.kind, 'repository')
  })
})

test('discovery skips stale submodule working trees no longer listed by HEAD', async () => {
  const session = await makeTempDir(tmpRoot, 'discovery-stale-submodule')
  const source = await createRepo('discovery-stale-source', { 'source.txt': 'source\n' })
  const base = await initRepoAt(join(session, 'base'), { 'base.txt': 'base\n' })
  await git(base, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'sm')
  await git(base, 'commit', '-q', '-m', 'add submodule')
  await git(base, 'reset', '-q', '--hard', 'HEAD~1')
  await stat(join(base, 'sm', '.git'))

  await withHost(session, async (baseUrl) => {
    const listed = ok(await call(baseUrl, 'repositories'))
    assert.deepEqual(
      listed.repositories.map((entry) => [entry.relativePath, entry.kind]),
      [['base', 'repository']],
    )
  })
})

test('stage, unstage, commit, and undo-commit keep the index and HEAD coherent', async () => {
  const repo = await createRepo('changes', { 'alpha.txt': 'one\ntwo\n' })
  const initial = await head(repo)
  await write(repo, 'alpha.txt', 'one\nTWO\n')
  await write(repo, 'beta.txt', 'new\n')

  await withHost(repo, async (base) => {
    let status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'alpha.txt').y, 'M')
    assert.equal(changed(status.files, 'beta.txt').untracked, true)

    ok(await call(base, 'stage', { entries: [{ path: 'alpha.txt' }] }))
    status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'alpha.txt').x, 'M')
    assert.equal(changed(status.files, 'alpha.txt').y, '.')
    const stagedDiff = ok(await call(base, 'diff', { path: 'alpha.txt', staged: true }))
    assert.equal(stagedDiff.additions, 1)
    assert.equal(stagedDiff.deletions, 1)

    ok(await call(base, 'unstage', { entries: [{ path: 'alpha.txt' }] }))
    status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'alpha.txt').x, '.')
    assert.equal(changed(status.files, 'alpha.txt').y, 'M')

    ok(await call(base, 'commit', { message: 'change alpha and add beta', stageAll: true }))
    assert.equal((await git(repo, 'log', '-1', '--format=%s')).trim(), 'change alpha and add beta')
    assert.notEqual(await head(repo), initial)
    assert.deepEqual(ok(await call(base, 'status')).files, [])

    ok(await call(base, 'undo-commit'))
    assert.equal(await head(repo), initial)
    status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'alpha.txt').x, 'M')
    assert.equal(changed(status.files, 'beta.txt').x, 'A')
    assert.equal(await readFile(join(repo, 'beta.txt'), 'utf8'), 'new\n')
  })
})

test('refused commits report failure and leave HEAD and the worktree unchanged', async () => {
  const repo = await createRepo('commit-refusal', { 'file.txt': 'base\n' })
  const initial = await head(repo)
  await write(repo, 'file.txt', 'changed\n')

  await withHost(repo, async (base) => {
    const empty = await call(base, 'commit', { message: '   ', stageAll: true })
    expectFailure(empty, 400, 'empty-message')
    const unstaged = await call(base, 'commit', { message: 'no staged changes' })
    expectFailure(unstaged, 409, 'nothing-staged')
    assert.equal(await head(repo), initial)
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'changed\n')
  })

  const unborn = await createRepo('amend-unborn')
  await withHost(unborn, async (base) => {
    const amend = await call(base, 'commit', { message: 'amend nothing', amend: true })
    expectFailure(amend, 409, 'nothing-to-amend')
    await assert.rejects(head(unborn))
  })
})

test('unresolved conflicts refuse generic changes without touching the repository', async () => {
  const { repo, beforeMerge } = await createConflictRepo('conflict-guard')
  await write(repo, 'other.txt', 'changed\n')
  const unmerged = await git(repo, 'ls-files', '-u')
  const index = await git(repo, 'ls-files', '--stage')
  const conflictContent = await readFile(join(repo, 'conflict.txt'), 'utf8')
  assert.match(conflictContent, /<<<<<<< /)

  await withHost(repo, async (base) => {
    const status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'conflict.txt').conflict, true)

    expectFailure(
      await call(base, 'stage', { entries: [{ path: 'conflict.txt' }] }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'stage', {
        entries: [{ path: 'other.txt' }, { path: 'conflict.txt' }],
      }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'unstage', { entries: [{ path: 'conflict.txt' }] }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'discard', {
        side: 'worktree',
        entries: [{ path: 'conflict.txt' }],
      }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'commit', { message: 'commit conflict', stageAll: true }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'commit', { message: 'commit conflict' }),
      409,
      'conflict-unresolved',
    )
  })

  assert.equal(await head(repo), beforeMerge)
  assert.equal(await git(repo, 'ls-files', '-u'), unmerged)
  assert.equal(await git(repo, 'ls-files', '--stage'), index)
  assert.equal(await readFile(join(repo, 'conflict.txt'), 'utf8'), conflictContent)
  assert.equal(await readFile(join(repo, 'other.txt'), 'utf8'), 'changed\n')
})

test('unresolved conflicts block commits but still allow staging other files', async () => {
  const { repo } = await createConflictRepo('conflict-other')
  await write(repo, 'other.txt', 'changed\n')

  await withHost(repo, async (base) => {
    ok(await call(base, 'stage', { entries: [{ path: 'other.txt' }] }))
    const status = ok(await call(base, 'status'))
    assert.equal(changed(status.files, 'other.txt').x, 'M')
    assert.equal(changed(status.files, 'conflict.txt').conflict, true)
    expectFailure(
      await call(base, 'commit', { message: 'still conflicted' }),
      409,
      'conflict-unresolved',
    )
    expectFailure(
      await call(base, 'commit', { message: 'still conflicted', stageAll: true }),
      409,
      'conflict-unresolved',
    )
  })

  assert.equal(await git(repo, 'log', '-1', '--format=%s').then((out) => out.trim()), 'main change')
})

test('an externally resolved conflict no longer blocks plugin commits', async () => {
  const { repo } = await createConflictRepo('conflict-resolved')
  await write(repo, 'conflict.txt', 'resolved\n')
  await git(repo, 'add', '--', 'conflict.txt')

  await withHost(repo, async (base) => {
    ok(await call(base, 'commit', { message: 'resolved conflict', stageAll: true }))
  })

  assert.equal((await git(repo, 'show', 'HEAD:conflict.txt')).trim(), 'resolved')
})

test('conflict resolution takes either side or the working copy and unblocks commits', async () => {
  for (const [resolution, expected] of [
    ['ours', 'main\n'],
    ['theirs', 'side\n'],
    ['worktree', 'resolved\n'],
  ] as const) {
    const { repo, beforeMerge } = await createConflictRepo(`conflict-resolve-${resolution}`)
    if (resolution === 'worktree') await write(repo, 'conflict.txt', expected)

    await withHost(repo, async (base) => {
      ok(
        await call(base, 'resolve-conflict', {
          path: 'conflict.txt',
          resolution,
        }),
      )
      assert.equal(await git(repo, 'ls-files', '-u'), '')
      const status = ok(await call(base, 'status'))
      assert.equal(
        status.files.some((entry) => entry.conflict),
        false,
      )
      if (resolution !== 'ours') {
        const resolved = changed(status.files, 'conflict.txt')
        assert.equal(resolved.conflict, false)
      }
      assert.equal(status.repo.state, 'merge')
      assert.equal(await readFile(join(repo, 'conflict.txt'), 'utf8'), expected)

      expectFailure(
        await call(base, 'resolve-conflict', {
          path: 'conflict.txt',
          resolution: 'ours',
        }),
        409,
        'not-unmerged',
      )
      expectFailure(
        await call(base, 'resolve-conflict', {
          path: 'conflict.txt',
          resolution: 'other',
        }),
        400,
        'bad-request',
      )
      ok(await call(base, 'commit', { message: `resolved with ${resolution}` }))
    })

    const parents = (await git(repo, 'rev-list', '--parents', '-n', '1', 'HEAD')).trim().split(' ')
    assert.equal(parents.length, 3)
    assert.equal(parents[1], beforeMerge)
    assert.equal((await git(repo, 'show', 'HEAD:conflict.txt')).trim(), expected.trim())
  }
})

test('conflict resolution stages deletion when the chosen side deleted the file', async () => {
  const repo = await createRepo('conflict-delete', { 'keep.txt': 'base\n', 'gone.txt': 'base\n' })
  await git(repo, 'checkout', '-q', '-b', 'side')
  await write(repo, 'keep.txt', 'side\n')
  await git(repo, 'rm', '-q', '--', 'gone.txt')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'side change')
  await git(repo, 'checkout', '-q', 'main')
  await write(repo, 'keep.txt', 'main\n')
  await write(repo, 'gone.txt', 'main\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'main change')
  await assert.rejects(git(repo, 'merge', 'side'))

  await withHost(repo, async (base) => {
    ok(
      await call(base, 'resolve-conflict', {
        path: 'gone.txt',
        resolution: 'theirs',
      }),
    )
    ok(
      await call(base, 'resolve-conflict', {
        path: 'keep.txt',
        resolution: 'ours',
      }),
    )
    const status = ok(await call(base, 'status'))
    assert.equal(
      status.files.some((entry) => entry.conflict),
      false,
    )
    await assert.rejects(stat(join(repo, 'gone.txt')))
    ok(await call(base, 'commit', { message: 'deleted gone.txt' }))
  })

  await assert.rejects(stat(join(repo, 'gone.txt')))
  assert.equal((await git(repo, 'ls-tree', '--name-only', 'HEAD', '--', 'gone.txt')).trim(), '')
  assert.equal((await git(repo, 'show', 'HEAD:keep.txt')).trim(), 'main')
})

test('conflict diffs label each line with its conflict side and block', async () => {
  const { repo } = await createConflictRepo('conflict-diff')

  await withHost(repo, async (base) => {
    const diff = await readWorkingDiff(base, 'conflict.txt')
    assert.ok(diff.additions > 0)
    assert.ok(diff.hunks.length > 0)
    assert.equal(diff.conflictBlocks?.length, 1)
    const block = diff.conflictBlocks?.[0]
    assert.ok(block)
    assert.equal(block.index, 0)
    assert.equal(block.startLine, 1)
    assert.equal(block.marker, '<<<<<<< HEAD')
    assert.deepEqual(
      diff.hunks
        .flatMap((hunk) => hunk.lines)
        .filter((line) => line.conflict !== undefined)
        .map((line) => [line.text, line.conflict?.role, line.conflict?.marker]),
      [
        ['<<<<<<< HEAD', 'marker', 'open'],
        ['main', 'ours', undefined],
        ['=======', 'marker', 'separator'],
        ['side', 'theirs', undefined],
        ['>>>>>>> side', 'marker', 'close'],
      ],
    )
  })
})

test('resolving a conflict block leaves the index alone and rejects stale selections', async () => {
  const baseLines = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`)
  const sideLines = [...baseLines]
  const mainLines = [...baseLines]
  sideLines[1] = 'side 2'
  mainLines[1] = 'main 2'
  sideLines[12] = 'side 13'
  mainLines[12] = 'main 13'
  sideLines[23] = 'side 24'
  mainLines[23] = 'main 24'
  const baseText = `${baseLines.join('\n')}\n`
  const sideText = `${sideLines.join('\n')}\n`
  const mainText = `${mainLines.join('\n')}\n`
  const repo = await createRepo('conflict-block-resolve', { 'conflict.txt': baseText })
  await git(repo, 'checkout', '-q', '-b', 'side')
  await write(repo, 'conflict.txt', sideText)
  await git(repo, 'commit', '-q', '-am', 'side change')
  await git(repo, 'checkout', '-q', 'main')
  await write(repo, 'conflict.txt', mainText)
  await git(repo, 'commit', '-q', '-am', 'main change')
  await assert.rejects(git(repo, 'merge', 'side'))
  const indexBefore = await git(repo, 'ls-files', '--stage')

  await withHost(repo, async (base) => {
    const first = await readWorkingDiff(base, 'conflict.txt')
    assert.equal(first.conflictBlocks?.length, 3)
    const firstBlock = first.conflictBlocks?.[0]
    assert.ok(firstBlock)
    const original = await readFile(join(repo, 'conflict.txt'), 'utf8')
    expectFailure(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: firstBlock.index,
        startLine: firstBlock.startLine + 1,
        marker: firstBlock.marker,
        choice: 'ours',
      }),
      409,
      'conflict-block-stale',
    )
    assert.equal(await readFile(join(repo, 'conflict.txt'), 'utf8'), original)
    expectFailure(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: firstBlock.index,
        startLine: firstBlock.startLine,
        marker: firstBlock.marker,
        choice: 'current',
      }),
      400,
      'bad-request',
    )

    ok(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: firstBlock.index,
        startLine: firstBlock.startLine,
        marker: firstBlock.marker,
        choice: 'ours',
      }),
    )
    assert.equal(await git(repo, 'ls-files', '--stage'), indexBefore)
    assert.match(await readFile(join(repo, 'conflict.txt'), 'utf8'), /line 1\nmain 2\nline 3/)

    const second = await readWorkingDiff(base, 'conflict.txt')
    assert.equal(second.conflictBlocks?.length, 2)
    const secondBlock = second.conflictBlocks?.[0]
    assert.ok(secondBlock)
    ok(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: secondBlock.index,
        startLine: secondBlock.startLine,
        marker: secondBlock.marker,
        choice: 'theirs',
      }),
    )
    assert.equal(await git(repo, 'ls-files', '--stage'), indexBefore)

    const third = await readWorkingDiff(base, 'conflict.txt')
    assert.equal(third.conflictBlocks?.length, 1)
    const thirdBlock = third.conflictBlocks?.[0]
    assert.ok(thirdBlock)
    ok(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: thirdBlock.index,
        startLine: thirdBlock.startLine,
        marker: thirdBlock.marker,
        choice: 'both',
      }),
    )
    const expectedLines = [...baseLines]
    expectedLines[1] = 'main 2'
    expectedLines[12] = 'side 13'
    expectedLines.splice(23, 1, 'main 24', 'side 24')
    assert.equal(
      await readFile(join(repo, 'conflict.txt'), 'utf8'),
      `${expectedLines.join('\n')}\n`,
    )
    assert.equal(await git(repo, 'ls-files', '--stage'), indexBefore)
    const final = await readWorkingDiff(base, 'conflict.txt')
    assert.equal(final.conflictBlocks, undefined)
    expectFailure(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: 0,
        startLine: 1,
        marker: '<<<<<<< HEAD',
        choice: 'ours',
      }),
      409,
      'conflict-block-stale',
    )

    ok(
      await call(base, 'resolve-conflict', {
        path: 'conflict.txt',
        resolution: 'worktree',
      }),
    )
    expectFailure(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: 0,
        startLine: 1,
        marker: '<<<<<<< HEAD',
        choice: 'ours',
      }),
      409,
      'not-unmerged',
    )
  })
})

test('resolving a conflict block refuses a linked working copy', {
  skip: process.platform === 'win32',
}, async () => {
  const { repo } = await createConflictRepo('conflict-block-symlink')
  const outside = await makeTempDir(tmpRoot, 'conflict-symlink-target')
  await write(outside, 'target.txt', 'outside\n')
  const target = join(outside, 'target.txt')
  await rm(join(repo, 'conflict.txt'))
  await symlink(target, join(repo, 'conflict.txt'))

  await withHost(repo, async (base) => {
    const diff = await readWorkingDiff(base, 'conflict.txt')
    assert.equal(diff.conflictBlocks, undefined)
    expectFailure(
      await call(base, 'resolve-conflict-block', {
        path: 'conflict.txt',
        index: 0,
        startLine: 1,
        marker: '<<<<<<< HEAD',
        choice: 'ours',
      }),
      409,
      'not-a-file',
    )
    assert.equal(await readFile(target, 'utf8'), 'outside\n')
    assert.equal((await lstat(join(repo, 'conflict.txt'))).isSymbolicLink(), true)
  })
})

test('marking a conflict resolved refuses a working copy that still has conflict markers', async () => {
  const { repo } = await createConflictRepo('conflict-markers')
  const index = await git(repo, 'ls-files', '--stage')
  const content = await readFile(join(repo, 'conflict.txt'), 'utf8')

  await withHost(repo, async (base) => {
    expectFailure(
      await call(base, 'resolve-conflict', {
        path: 'conflict.txt',
        resolution: 'worktree',
      }),
      409,
      'conflict-markers',
    )
    assert.equal(await git(repo, 'ls-files', '--stage'), index)
    assert.equal(await readFile(join(repo, 'conflict.txt'), 'utf8'), content)

    await write(repo, 'conflict.txt', 'resolved\n')
    ok(
      await call(base, 'resolve-conflict', {
        path: 'conflict.txt',
        resolution: 'worktree',
      }),
    )
  })

  assert.equal(await git(repo, 'ls-files', '-u'), '')
  assert.equal(await git(repo, 'show', ':conflict.txt'), 'resolved\n')
})

test('aborting a merge clears conflict state and unblocks branch checkout', async () => {
  const { repo, beforeMerge } = await createConflictRepo('conflict-abort')

  await withHost(repo, async (base) => {
    let status = ok(await call(base, 'status'))
    assert.equal(status.repo.state, 'merge')
    assert.equal(status.repo.branch, 'main')
    expectFailure(await call(base, 'checkout', { branch: 'side' }), 409, 'operation-in-progress')
    expectFailure(
      await call(base, 'create-branch', { oid: beforeMerge, name: 'blocked' }),
      409,
      'operation-in-progress',
    )

    ok(
      await call(base, 'resolve-conflict', {
        path: 'conflict.txt',
        resolution: 'theirs',
      }),
    )
    ok(await call(base, 'merge-abort'))
    status = ok(await call(base, 'status'))
    assert.equal(status.repo.state, 'idle')
    assert.deepEqual(status.files, [])
    assert.equal(await head(repo), beforeMerge)
    assert.equal(await readFile(join(repo, 'conflict.txt'), 'utf8'), 'main\n')
    expectFailure(await call(base, 'merge-abort'), 409, 'merge-not-in-progress')

    ok(await call(base, 'checkout', { branch: 'side' }))
    status = ok(await call(base, 'status'))
    assert.equal(status.repo.branch, 'side')
  })
})

test('discard restores tracked files and removes verified untracked files', async () => {
  const repo = await createRepo('discard', { 'tracked.txt': 'base\n' })
  await write(repo, 'tracked.txt', 'changed\n')
  await write(repo, 'untracked.txt', 'temporary\n')

  await withHost(repo, async (base) => {
    ok(await call(base, 'discard', { side: 'worktree', entries: [{ path: 'tracked.txt' }] }))
    assert.equal(await readFile(join(repo, 'tracked.txt'), 'utf8'), 'base\n')
    ok(
      await call(base, 'discard', {
        side: 'worktree',
        entries: [{ path: 'untracked.txt', untracked: true }],
      }),
    )
    await assert.rejects(readFile(join(repo, 'untracked.txt')))
    assert.deepEqual(ok(await call(base, 'status')).files, [])

    const escaped = await call(base, 'discard', {
      side: 'worktree',
      entries: [{ path: '../outside.txt', untracked: true }],
    })
    expectFailure(escaped, 400, 'path-outside-repository')
    assert.equal(await readFile(join(repo, 'tracked.txt'), 'utf8'), 'base\n')
  })
})

test('history, commit details, and diffs reflect commits and working changes', async () => {
  const repo = await createRepo('history', { 'README.md': 'first\n' })
  const first = await head(repo)
  await write(repo, 'README.md', 'first\nsecond\n')
  await write(repo, 'src/new.txt', 'new\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'add second line and file', '-m', 'body text')
  const second = await head(repo)
  await write(repo, 'README.md', 'first\nsecond\nworking\n')
  await write(repo, 'loose.txt', 'loose\n')

  await withHost(repo, async (base) => {
    const history = ok(await call(base, 'history'))
    assert.deepEqual(
      history.commits.map((commit) => commit.subject),
      ['add second line and file', 'initial commit'],
    )
    assert.equal(history.commits[0]?.oid, second)
    assert.deepEqual(history.commits[0]?.parents, [first])
    assert.equal(history.references.current?.name, 'main')
    assert.equal(history.references.current?.revision, second)

    const details = ok(await call(base, 'commit-details', { oid: second }))
    assert.equal(details.commit.oid, second)
    assert.equal(details.commit.author, 'Host Flow Test')
    assert.match(details.commit.body, /body text/)
    assert.deepEqual(details.files.map((file) => [file.letter, file.path]).sort(), [
      ['A', 'src/new.txt'],
      ['M', 'README.md'],
    ])
    assert.equal(details.truncated, false)

    const commitDiff = ok(await call(base, 'diff', { path: 'README.md', commit: second }))
    assert.equal(commitDiff.additions, 1)
    assert.equal(commitDiff.deletions, 0)
    const workingDiff = ok(await call(base, 'diff', { path: 'README.md', staged: false }))
    assert.equal(workingDiff.additions, 1)
    const untrackedDiff = ok(await call(base, 'diff', { path: 'loose.txt', untracked: true }))
    assert.equal(untrackedDiff.additions, 1)
    assert.equal(untrackedDiff.hunks[0]?.lines[0]?.text, 'loose')

    const missing = await call(base, 'commit-details', { oid: 'f'.repeat(40) })
    expectFailure(missing, 404, 'unknown-commit')
  })
})

test('branches, checkout, and tags create, switch, and delete references', async () => {
  const repo = await createRepo('refs', { 'file.txt': 'base\n' })
  const first = await head(repo)
  await write(repo, 'file.txt', 'second\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', 'second commit')
  const second = await head(repo)

  await withHost(repo, async (base) => {
    let branches = ok(await call(base, 'branches'))
    assert.deepEqual(branches.branches, [{ name: 'main', current: true }])

    ok(await call(base, 'create-branch', { oid: first, name: 'feature/side' }))
    branches = ok(await call(base, 'branches'))
    assert.equal(branches.branches.find((branch) => branch.current)?.name, 'feature/side')
    let status = ok(await call(base, 'status'))
    assert.equal(status.repo.branch, 'feature/side')
    assert.equal(status.repo.headOid, first)

    ok(await call(base, 'checkout', { branch: 'main' }))
    status = ok(await call(base, 'status'))
    assert.equal(status.repo.branch, 'main')
    assert.equal(status.repo.headOid, second)

    ok(await call(base, 'delete-branch', { branch: 'feature/side' }))
    assert.equal(await refValue(repo, 'refs/heads/feature/side'), null)

    ok(await call(base, 'create-tag', { oid: first, name: 'v1' }))
    ok(await call(base, 'create-tag', { oid: second, name: 'v2', message: 'release two' }))
    assert.deepEqual(ok(await call(base, 'tags')).tags, ['v1', 'v2'])
    assert.equal(await refValue(repo, 'refs/tags/v1'), first)
    assert.equal((await git(repo, 'cat-file', '-t', 'refs/tags/v2')).trim(), 'tag')
    ok(await call(base, 'delete-tag', { tag: 'v1' }))
    assert.deepEqual(ok(await call(base, 'tags')).tags, ['v2'])

    const refused = await call(base, 'delete-branch', { branch: 'main' })
    expectFailure(refused, 409, 'git-command-failed')
    assert.equal((await git(repo, 'branch', '--show-current')).trim(), 'main')
  })
})

test('stash pushes, lists, applies, pops, and drops working changes', async () => {
  const repo = await createRepo('stash', { 'tracked.txt': 'base\n' })
  await write(repo, 'tracked.txt', 'changed\n')
  await write(repo, 'new.txt', 'new\n')

  await withHost(repo, async (base) => {
    ok(await call(base, 'stash', { includeUntracked: true }))
    assert.deepEqual(ok(await call(base, 'status')).files, [])
    let stashes = ok(await call(base, 'stashes')).stashes
    assert.equal(stashes.length, 1)
    assert.equal(stashes[0]?.ref, 'stash@{0}')
    assert.equal(stashes[0]?.author, 'Host Flow Test')
    assert.match(stashes[0]?.message ?? '', /^WIP on main:/)

    ok(await call(base, 'stash-pop'))
    assert.equal(await readFile(join(repo, 'tracked.txt'), 'utf8'), 'changed\n')
    assert.equal(await readFile(join(repo, 'new.txt'), 'utf8'), 'new\n')
    assert.deepEqual(ok(await call(base, 'stashes')).stashes, [])

    await write(repo, 'tracked.txt', 'second stash\n')
    ok(await call(base, 'stash'))
    stashes = ok(await call(base, 'stashes')).stashes
    assert.equal(stashes.length, 1)
    ok(await call(base, 'stash-apply'))
    assert.equal(await readFile(join(repo, 'tracked.txt'), 'utf8'), 'second stash\n')
    assert.equal(ok(await call(base, 'stashes')).stashes.length, 1)
    ok(await call(base, 'stash-drop', { ref: 'stash@{0}' }))
    assert.deepEqual(ok(await call(base, 'stashes')).stashes, [])
  })
})

test('remotes add, list, and remove configured remotes', async () => {
  const repo = await createRepo('remotes', { 'file.txt': 'base\n' })
  const bare = await createBare('remotes-bare')

  await withHost(repo, async (base) => {
    const added = await call(base, 'add-remote', { name: 'origin', url: bare })
    assert.equal(added.status, 200)
    assert.equal(added.body.ok, true)
    assert.equal((await git(repo, 'remote', 'get-url', 'origin')).trim(), bare)
    assert.deepEqual(ok(await call(base, 'remotes')).remotes, [
      { name: 'origin', fetchUrl: '<path>', pushUrl: '<path>' },
    ])

    expectFailure(
      await call(base, 'add-remote', { name: 'origin', url: bare }),
      409,
      'remote-exists',
    )
    ok(await call(base, 'remove-remote', { name: 'origin' }))
    assert.equal((await git(repo, 'remote')).trim(), '')
    assert.deepEqual(ok(await call(base, 'remotes')).remotes, [])
    expectFailure(await call(base, 'remove-remote', { name: 'origin' }), 404, 'unknown-remote')
  })
})

test('fetch and pull update the branch from a real remote', async () => {
  const local = await createRepo('fetch-local', { 'file.txt': 'base\n' })
  const bare = await createBare('fetch-bare')
  await git(local, 'remote', 'add', 'origin', bare)
  await git(local, 'push', '-q', '-u', 'origin', 'main')
  const peer = await createPeer(bare, 'fetch-peer')
  await write(peer, 'remote.txt', 'from peer\n')
  await git(peer, 'add', '-A')
  await git(peer, 'commit', '-q', '-m', 'remote commit')
  await git(peer, 'push', '-q', 'origin', 'main')
  const remote = await head(peer)

  await withHost(local, async (base) => {
    ok(await call(base, 'fetch'))
    assert.equal((await git(local, 'rev-parse', 'refs/remotes/origin/main')).trim(), remote)
    assert.equal(ok(await call(base, 'status')).repo.behind, 1)

    ok(await call(base, 'pull'))
    assert.equal(await readFile(join(local, 'remote.txt'), 'utf8'), 'from peer\n')
    let status = ok(await call(base, 'status'))
    assert.equal(status.repo.ahead, 0)
    assert.equal(status.repo.behind, 0)

    ok(await call(base, 'create-branch', { oid: remote, name: 'topic' }))
    expectFailure(await call(base, 'pull'), 409, 'no-upstream')
    status = ok(await call(base, 'status'))
    assert.equal(status.repo.branch, 'topic')
  })
})

test('publish, push, and sync move commits to and from the upstream', async () => {
  const local = await createRepo('publish-local', { 'file.txt': 'base\n' })
  const bare = await createBare('publish-bare')
  await git(local, 'remote', 'add', 'origin', bare)
  const initial = await head(local)

  await withHost(local, async (base) => {
    ok(await call(base, 'publish'))
    assert.equal(await refValue(bare, 'refs/heads/main'), initial)
    let status = ok(await call(base, 'status'))
    assert.equal(status.repo.upstream, 'origin/main')
    assert.equal(status.repo.ahead, 0)

    await write(local, 'local.txt', 'local\n')
    ok(await call(base, 'commit', { message: 'local commit', stageAll: true }))
    const localHead = await head(local)
    ok(await call(base, 'push'))
    assert.equal(await refValue(bare, 'refs/heads/main'), localHead)

    const peer = await createPeer(bare, 'publish-peer')
    await write(peer, 'peer.txt', 'peer\n')
    await git(peer, 'add', '-A')
    await git(peer, 'commit', '-q', '-m', 'peer commit')
    await git(peer, 'push', '-q', 'origin', 'main')
    const peerHead = await head(peer)

    ok(await call(base, 'sync'))
    assert.equal(await head(local), peerHead)
    assert.equal(await readFile(join(local, 'peer.txt'), 'utf8'), 'peer\n')
    status = ok(await call(base, 'status'))
    assert.equal(status.repo.ahead, 0)
    assert.equal(status.repo.behind, 0)
  })
})

test('init creates a repository in the Session directory and refuses an existing one', async () => {
  const directory = await makeTempDir(tmpRoot, 'init-empty')
  await write(directory, 'kept.txt', 'keep\n')

  await withHost(directory, async (base) => {
    assert.deepEqual(ok(await call(base, 'repositories')).repositories, [])
    const initialized = ok(await call(base, 'init', { branch: 'main' }))
    assert.equal(initialized.branch, 'main')
    assert.equal(typeof initialized.repoId, 'string')
    assert.equal(await readFile(join(directory, 'kept.txt'), 'utf8'), 'keep\n')

    const discovered = ok(await call(base, 'repositories'))
    assert.equal(discovered.repositories.length, 1)
    assert.equal(discovered.repositories[0]?.repoId, initialized.repoId)
    assert.equal(discovered.repositories[0]?.containsSession, true)

    const status = ok(await call(base, 'status', { repoId: initialized.repoId }))
    assert.equal(status.repo.branch, 'main')
    assert.equal(status.repo.unborn, true)
    assert.equal(changed(status.files, 'kept.txt').untracked, true)

    expectFailure(await call(base, 'init', { branch: 'main' }), 409, 'repository-exists')
  })
})

test('clone copies a remote into the Session directory and refuses unsafe targets', async () => {
  const source = await createRepo('clone-source', { 'file.txt': 'base\n' })
  const session = await makeTempDir(tmpRoot, 'clone-session')

  await withHost(session, async (base) => {
    assert.deepEqual(ok(await call(base, 'repositories')).repositories, [])
    const cloned = ok(await call(base, 'clone', { url: source, path: 'nested/cloned' }))
    assert.equal(cloned.path, 'nested/cloned')
    assert.equal(typeof cloned.repoId, 'string')
    const target = join(session, 'nested', 'cloned')
    assert.equal(await readFile(join(target, 'file.txt'), 'utf8'), 'base\n')

    const discovered = ok(await call(base, 'repositories'))
    const entry = discovered.repositories.find(
      (candidate) => candidate.relativePath === 'nested/cloned',
    )
    assert.ok(entry)
    assert.equal(entry.repoId, cloned.repoId)
    assert.equal(entry.root, await realpath(target))

    expectFailure(
      await call(base, 'clone', { url: source, path: 'nested/cloned' }),
      409,
      'clone-target-exists',
    )
    expectFailure(
      await call(base, 'clone', { url: source, path: '../clone-escape-outside' }),
      400,
      'path-outside-repository',
    )
    await assert.rejects(stat(join(tmpRoot, 'clone-escape-outside')))
  })
})
