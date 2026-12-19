/**
 * Host-half tests for the Source Control menu operations.
 *
 * Every operation runs through the real loopback route against real Git
 * fixtures, so argument vectors, reference validation, worktree metadata and
 * error mapping are exercised exactly as the browser reaches them.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type {
  GitGraphOperation,
  GitGraphRpcValues,
  RepositoryStatus,
  StatusResult,
} from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

/** Run Git in one directory and return its standard output. */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/** Create an isolated repository with one commit and a fixed identity. */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'SCM Test')
  await git(directory, 'config', 'user.email', 'scm@example.test')
  await writeFile(join(directory, 'file.txt'), 'base\n')
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', 'base commit')
  return directory
}

/** Create an isolated bare repository to act as a local-path remote. */
async function createBareRemote(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '--bare', '-b', 'main')
  return directory
}

/** Commit one file change in a fixture. */
async function commitFile(
  directory: string,
  path: string,
  contents: string,
  message: string,
): Promise<string> {
  await writeFile(join(directory, path), contents)
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', message)
  return (await git(directory, 'rev-parse', 'HEAD')).trim()
}

/** Read a ref's object id, or null when the ref does not exist. */
async function refValue(directory: string, ref: string): Promise<string | null> {
  try {
    return (await git(directory, 'rev-parse', '--verify', ref)).trim()
  } catch {
    return null
  }
}

/** Read the repository summary of a status result that must have one. */
function requireRepo(status: StatusResult): RepositoryStatus {
  assert.ok(status.repo !== null, 'the directory should be inside a repository')
  return status.repo
}

/** One RPC reply plus the HTTP status the test server answered. */
interface CallResult<T> {
  status: number
  body: RpcReply<T>
}

/** Post one operation to a test server with the trust header. */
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
  return {
    status: response.status,
    body: (await response.json()) as RpcReply<GitGraphRpcValues[Operation]>,
  }
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-scm-'))
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('tags list, create, delete locally and on a remote', async () => {
  const local = await createRepository('tags-local-')
  const bare = await createBareRemote('tags-bare-')
  await git(local, 'remote', 'add', 'origin', bare)
  const first = (await git(local, 'rev-parse', 'HEAD')).trim()
  const second = await commitFile(local, 'second.txt', 'second\n', 'second commit')

  await withSessionServer(local, async (baseUrl) => {
    const empty = await callAt(baseUrl, 'tags')
    assert.equal(empty.status, 200)
    assert.deepEqual(empty.body.value.tags, [])

    await callAt(baseUrl, 'create-tag', { oid: first, name: 'v1' })
    await callAt(baseUrl, 'create-tag', { oid: second, name: 'v2', message: 'release two' })
    const listed = await callAt(baseUrl, 'tags')
    assert.deepEqual(listed.body.value.tags, ['v1', 'v2'])

    const pushed = await callAt(baseUrl, 'push-tags')
    assert.equal(pushed.status, 200)
    assert.equal(pushed.body.ok, true)
    assert.equal(await refValue(bare, 'refs/tags/v1'), first)
    assert.equal(await refValue(bare, 'refs/tags/v2^{commit}'), second)

    const remoteDeleted = await callAt(baseUrl, 'delete-remote-tag', {
      remote: 'origin',
      tag: 'v1',
    })
    assert.equal(remoteDeleted.body.ok, true)
    assert.equal(await refValue(bare, 'refs/tags/v1'), null)
    assert.equal(await refValue(local, 'refs/tags/v1'), first, 'the local tag remains')

    const localDeleted = await callAt(baseUrl, 'delete-tag', { tag: 'v1' })
    assert.equal(localDeleted.body.ok, true)
    assert.deepEqual((await callAt(baseUrl, 'tags')).body.value.tags, ['v2'])

    const missing = await callAt(baseUrl, 'delete-tag', { tag: 'v1' })
    assert.equal(missing.status, 409)
    assert.equal(missing.body.error.code, 'git-command-failed')

    const unknownRemote = await callAt(baseUrl, 'delete-remote-tag', {
      remote: 'missing',
      tag: 'v2',
    })
    assert.equal(unknownRemote.status, 404)
    assert.equal(unknownRemote.body.error.code, 'unknown-remote')

    const optionTag = await callAt(baseUrl, 'delete-tag', { tag: '--all' })
    assert.equal(optionTag.status, 400)
    assert.equal(optionTag.body.error.code, 'bad-request')
  })
})

test('stash pushes plain, untracked and staged changes, then lists and restores them', async () => {
  const repo = await createRepository('stash-repo-')
  await commitFile(repo, 'other.txt', 'other base\n', 'other base')

  await withSessionServer(repo, async (baseUrl) => {
    const initial = await callAt(baseUrl, 'stashes')
    assert.deepEqual(initial.body.value.stashes, [])

    await writeFile(join(repo, 'file.txt'), 'plain change\n')
    const plain = await callAt(baseUrl, 'stash')
    assert.equal(plain.status, 200)
    assert.equal(plain.body.ok, true)
    let status = (await callAt(baseUrl, 'status')).body.value
    assert.deepEqual(status.files, [], 'a plain stash cleans the work tree')
    const stashes = (await callAt(baseUrl, 'stashes')).body.value.stashes
    assert.equal(stashes.length, 1)
    const entry = stashes[0]
    assert.ok(entry, 'the plain stash is listed')
    assert.equal(entry.ref, 'stash@{0}')
    assert.match(entry.oid, /^[0-9a-f]{40}$/)
    assert.equal(entry.author, 'SCM Test')
    assert.ok(entry.authoredAt > 0)
    assert.match(entry.message, /^WIP on main: /)

    const applied = await callAt(baseUrl, 'stash-apply')
    assert.equal(applied.body.ok, true)
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'plain change\n')
    assert.equal(
      (await callAt(baseUrl, 'stashes')).body.value.stashes.length,
      1,
      'apply keeps the entry',
    )
    await git(repo, 'checkout', '--', 'file.txt')

    const popped = await callAt(baseUrl, 'stash-pop')
    assert.equal(popped.body.ok, true)
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'plain change\n')
    assert.deepEqual((await callAt(baseUrl, 'stashes')).body.value.stashes, [])
    await git(repo, 'checkout', '--', 'file.txt')

    await writeFile(join(repo, 'file.txt'), 'untracked change\n')
    await writeFile(join(repo, 'new-file.txt'), 'new\n')
    const untracked = await callAt(baseUrl, 'stash', { includeUntracked: true })
    assert.equal(untracked.body.ok, true)
    status = (await callAt(baseUrl, 'status')).body.value
    assert.deepEqual(status.files, [], 'including untracked files cleans both groups')
    const restored = await callAt(baseUrl, 'stash-pop')
    assert.equal(restored.body.ok, true)
    assert.equal(await readFile(join(repo, 'new-file.txt'), 'utf8'), 'new\n')
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'untracked change\n')
    await git(repo, 'checkout', '--', 'file.txt')
    await rm(join(repo, 'new-file.txt'))

    await writeFile(join(repo, 'file.txt'), 'staged change\n')
    await git(repo, 'add', 'file.txt')
    await writeFile(join(repo, 'other.txt'), 'worktree change\n')
    const staged = await callAt(baseUrl, 'stash', { staged: true })
    assert.equal(staged.body.ok, true)
    status = (await callAt(baseUrl, 'status')).body.value
    const entryAfterStaged = status.files.find((file) => file.path === 'other.txt')
    assert.ok(entryAfterStaged, 'the work-tree change remains after a staged stash')
    assert.equal(entryAfterStaged.x, '.')
    assert.equal(entryAfterStaged.y, 'M')
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'base\n')
    assert.equal(await readFile(join(repo, 'other.txt'), 'utf8'), 'worktree change\n')
    assert.equal((await callAt(baseUrl, 'stashes')).body.value.stashes.length, 1)

    const combined = await callAt(baseUrl, 'stash', {
      includeUntracked: true,
      staged: true,
    })
    assert.equal(combined.status, 400)
    assert.equal(combined.body.error.code, 'bad-request')

    const dropped = await callAt(baseUrl, 'stash-drop', { ref: 'stash@{0}' })
    assert.equal(dropped.body.ok, true)
    assert.deepEqual((await callAt(baseUrl, 'stashes')).body.value.stashes, [])
    await git(repo, 'checkout', '--', 'file.txt', 'other.txt')

    await writeFile(join(repo, 'file.txt'), 'first stash\n')
    await callAt(baseUrl, 'stash')
    await writeFile(join(repo, 'file.txt'), 'second stash\n')
    await callAt(baseUrl, 'stash')
    assert.equal((await callAt(baseUrl, 'stashes')).body.value.stashes.length, 2)
    const cleared = await callAt(baseUrl, 'stash-drop-all')
    assert.equal(cleared.body.ok, true)
    assert.deepEqual((await callAt(baseUrl, 'stashes')).body.value.stashes, [])

    for (const ref of ['HEAD', 'stash@{x}', 'stash@{0} ']) {
      const refused = await callAt(baseUrl, 'stash-drop', { ref })
      assert.equal(refused.status, 400, `stash ref ${ref}`)
      assert.equal(refused.body.error.code, 'bad-request')
    }
    const refusedApply = await callAt(baseUrl, 'stash-apply', { ref: 'main' })
    assert.equal(refusedApply.body.error.code, 'bad-request')
    const missing = await callAt(baseUrl, 'stash-drop', { ref: 'stash@{0}' })
    assert.equal(missing.status, 409)
    assert.equal(missing.body.error.code, 'git-command-failed')
  })
})

test('merge integrates another branch and refuses the current branch', async () => {
  const repo = await createRepository('merge-repo-')
  await git(repo, 'switch', '-q', '-c', 'feature')
  const feature = await commitFile(repo, 'feature.txt', 'feature\n', 'feature work')
  await git(repo, 'switch', '-q', 'main')
  await commitFile(repo, 'main.txt', 'main\n', 'main work')

  await withSessionServer(repo, async (baseUrl) => {
    const merged = await callAt(baseUrl, 'merge', { ref: 'feature' })
    assert.equal(merged.status, 200)
    assert.equal(merged.body.ok, true)
    const parents = (await git(repo, 'rev-list', '--parents', '-n', '1', 'HEAD')).trim().split(' ')
    assert.equal(parents.length, 3, 'the merge created a merge commit')
    assert.ok(parents.includes(feature))
    assert.equal(await readFile(join(repo, 'feature.txt'), 'utf8'), 'feature\n')
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).state, 'idle')

    const current = await callAt(baseUrl, 'merge', { ref: 'main' })
    assert.equal(current.status, 400)
    assert.equal(current.body.error.code, 'bad-request')

    const unknown = await callAt(baseUrl, 'merge', { ref: 'no-such-ref' })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.body.error.code, 'unknown-ref')

    const option = await callAt(baseUrl, 'merge', { ref: '--no-ff' })
    assert.equal(option.status, 400)
    assert.equal(option.body.error.code, 'bad-request')
  })
})

test('rebase replays commits, reports its state and aborts a conflicted rebase', async () => {
  const repo = await createRepository('rebase-repo-')
  const base = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'switch', '-q', '-c', 'feature')
  const feature = await commitFile(repo, 'feature.txt', 'feature\n', 'feature work')
  await git(repo, 'switch', '-q', 'main')
  await commitFile(repo, 'main.txt', 'main\n', 'main work')

  await withSessionServer(repo, async (baseUrl) => {
    const rebased = await callAt(baseUrl, 'rebase', { ref: 'feature' })
    assert.equal(rebased.status, 200)
    assert.equal(rebased.body.ok, true)
    assert.equal(
      (await git(repo, 'rev-list', '--merges', '--count', 'HEAD')).trim(),
      '0',
      'the rebase produced no merge commit',
    )
    assert.equal(
      (await git(repo, 'rev-parse', 'HEAD~1')).trim(),
      feature,
      'the replayed commit sits on the target branch',
    )

    await git(repo, 'switch', '-q', '-c', 'conflict', base)
    await commitFile(repo, 'file.txt', 'conflict\n', 'conflict work')
    await git(repo, 'switch', '-q', 'main')
    await commitFile(repo, 'file.txt', 'main again\n', 'conflict on main')

    const refused = await callAt(baseUrl, 'rebase', { ref: 'conflict' })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'git-command-failed')
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).state, 'rebase')

    const aborted = await callAt(baseUrl, 'rebase-abort')
    assert.equal(aborted.body.ok, true)
    const status = requireRepo((await callAt(baseUrl, 'status')).body.value)
    assert.equal(status.state, 'idle')
    assert.equal(status.branch, 'main')
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'main again\n')

    const again = await callAt(baseUrl, 'rebase-abort')
    assert.equal(again.status, 409)
    assert.equal(again.body.error.code, 'git-command-failed')
  })
})

test('status detects an in-progress merge, cherry-pick and revert', async () => {
  const mergeRepo = await createRepository('state-merge-')
  await git(mergeRepo, 'switch', '-q', '-c', 'feature')
  await commitFile(mergeRepo, 'file.txt', 'feature\n', 'feature work')
  await git(mergeRepo, 'switch', '-q', 'main')
  await commitFile(mergeRepo, 'file.txt', 'main\n', 'main work')
  await assert.rejects(git(mergeRepo, 'merge', 'feature'))
  await withSessionServer(mergeRepo, async (baseUrl) => {
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).state, 'merge')
  })

  const pickRepo = await createRepository('state-pick-')
  await git(pickRepo, 'switch', '-q', '-c', 'side')
  const side = await commitFile(pickRepo, 'file.txt', 'side\n', 'side work')
  await git(pickRepo, 'switch', '-q', 'main')
  await commitFile(pickRepo, 'file.txt', 'main\n', 'main work')
  await assert.rejects(git(pickRepo, 'cherry-pick', side))
  await withSessionServer(pickRepo, async (baseUrl) => {
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).state, 'cherry-pick')
  })

  const revertRepo = await createRepository('state-revert-')
  await commitFile(revertRepo, 'file.txt', 'A\n', 'commit A')
  await commitFile(revertRepo, 'file.txt', 'B\n', 'commit B')
  await assert.rejects(git(revertRepo, 'revert', '--no-edit', 'HEAD~1'))
  await withSessionServer(revertRepo, async (baseUrl) => {
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).state, 'revert')
  })
})

test('undo-commit keeps the changes staged and commit signs off when asked', async () => {
  const repo = await createRepository('undo-repo-')
  await commitFile(repo, 'second.txt', 'second\n', 'second commit')
  const first = (await git(repo, 'rev-parse', 'HEAD~1')).trim()

  await withSessionServer(repo, async (baseUrl) => {
    const undone = await callAt(baseUrl, 'undo-commit')
    assert.equal(undone.status, 200)
    assert.equal(undone.body.ok, true)
    assert.equal((await git(repo, 'rev-parse', 'HEAD')).trim(), first)
    const status = (await callAt(baseUrl, 'status')).body.value
    const staged = status.files.find((file) => file.path === 'second.txt')
    assert.ok(staged, 'the undone commit changes are staged')
    assert.equal(staged.x, 'A')

    const signed = await callAt(baseUrl, 'commit', {
      message: 'signed commit',
      stageAll: true,
      signoff: true,
    })
    assert.equal(signed.body.ok, true)
    assert.match(
      await git(repo, 'log', '-1', '--format=%B'),
      /Signed-off-by: SCM Test <scm@example\.test>/,
    )
  })

  const unborn = await mkdtemp(join(tmpRoot, 'undo-unborn-'))
  await git(unborn, 'init', '-q', '-b', 'main')
  await withSessionServer(unborn, async (baseUrl) => {
    const refused = await callAt(baseUrl, 'undo-commit')
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'unborn-branch')
  })
})

test('checkout-ref switches attached for branches and detaches for tags and commits', async () => {
  const repo = await createRepository('checkout-ref-')
  const base = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'branch', 'other')
  await git(repo, 'tag', 'v1')

  await withSessionServer(repo, async (baseUrl) => {
    const branch = await callAt(baseUrl, 'checkout-ref', { ref: 'other' })
    assert.equal(branch.body.ok, true)
    assert.equal(branch.body.value.branch, 'other')
    assert.equal(branch.body.value.detached, false)
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).branch, 'other')

    const tag = await callAt(baseUrl, 'checkout-ref', { ref: 'v1' })
    assert.equal(tag.body.ok, true)
    assert.equal(tag.body.value.branch, null)
    assert.equal(tag.body.value.detached, true)
    let status = requireRepo((await callAt(baseUrl, 'status')).body.value)
    assert.equal(status.detached, true)
    assert.equal(status.headOid, base)

    const commit = await callAt(baseUrl, 'checkout-ref', { ref: base.slice(0, 8) })
    assert.equal(commit.body.ok, true)
    assert.equal(commit.body.value.detached, true)
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).headOid, base)

    const back = await callAt(baseUrl, 'checkout-ref', { ref: 'main' })
    assert.equal(back.body.value.branch, 'main')
    assert.equal(back.body.value.detached, false)
    status = requireRepo((await callAt(baseUrl, 'status')).body.value)
    assert.equal(status.branch, 'main')
    assert.equal(status.detached, false)

    const option = await callAt(baseUrl, 'checkout-ref', { ref: '--detach' })
    assert.equal(option.status, 400)
    assert.equal(option.body.error.code, 'bad-request')
    const unknown = await callAt(baseUrl, 'checkout-ref', { ref: 'no-such-ref' })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.body.error.code, 'unknown-ref')
    const spaced = await callAt(baseUrl, 'checkout-ref', { ref: 'main tag' })
    assert.equal(spaced.status, 400)
    assert.equal(spaced.body.error.code, 'bad-request')
  })
})

test('create-branch-from and rename-branch keep the worktree on the requested name', async () => {
  const repo = await createRepository('branch-from-')
  const base = (await git(repo, 'rev-parse', 'HEAD')).trim()
  await git(repo, 'tag', 'v1')

  await withSessionServer(repo, async (baseUrl) => {
    const created = await callAt(baseUrl, 'create-branch-from', {
      source: 'v1',
      name: 'from-tag',
    })
    assert.equal(created.status, 200)
    assert.equal(created.body.ok, true)
    assert.equal(created.body.value.branch, 'from-tag')
    const status = requireRepo((await callAt(baseUrl, 'status')).body.value)
    assert.equal(status.branch, 'from-tag')
    assert.equal(status.headOid, base)

    const renamed = await callAt(baseUrl, 'rename-branch', { name: 'renamed' })
    assert.equal(renamed.body.ok, true)
    assert.equal(renamed.body.value.branch, 'renamed')
    assert.equal(requireRepo((await callAt(baseUrl, 'status')).body.value).branch, 'renamed')

    const unknownSource = await callAt(baseUrl, 'create-branch-from', {
      source: 'no-such-ref',
      name: 'nope',
    })
    assert.equal(unknownSource.status, 404)
    assert.equal(unknownSource.body.error.code, 'unknown-ref')
    const badName = await callAt(baseUrl, 'create-branch-from', {
      source: 'v1',
      name: '--bad',
    })
    assert.equal(badName.status, 400)
    assert.equal(badName.body.error.code, 'bad-request')

    const detach = await callAt(baseUrl, 'checkout-ref', { ref: base })
    assert.equal(detach.body.value.detached, true)
    const detachedRename = await callAt(baseUrl, 'rename-branch', { name: 'cannot' })
    assert.equal(detachedRename.status, 409)
    assert.equal(detachedRename.body.error.code, 'no-current-branch')
  })
})

test('pull-from merges a chosen remote branch and push-to publishes a local branch', async () => {
  const local = await createRepository('pull-from-local-')
  const bare = await createBareRemote('pull-from-bare-')
  await git(local, 'remote', 'add', 'origin', bare)
  await git(local, 'push', '-q', '-u', 'origin', 'main')
  const peer = await mkdtemp(join(tmpRoot, 'pull-from-peer-'))
  await git(peer, 'clone', '-q', bare, '.')
  await git(peer, 'config', 'user.name', 'Peer')
  await git(peer, 'config', 'user.email', 'peer@example.test')
  await commitFile(peer, 'remote.txt', 'remote\n', 'remote commit')
  await git(peer, 'push', '-q', 'origin', 'main')
  await commitFile(local, 'local.txt', 'local\n', 'local commit')

  await withSessionServer(local, async (baseUrl) => {
    const pulled = await callAt(baseUrl, 'pull-from', { remote: 'origin', branch: 'main' })
    assert.equal(pulled.status, 200)
    assert.equal(pulled.body.ok, true)
    const parents = (await git(local, 'rev-list', '--parents', '-n', '1', 'HEAD')).trim().split(' ')
    assert.equal(parents.length, 3, 'pull-from merged the remote branch')
    assert.equal(await readFile(join(local, 'remote.txt'), 'utf8'), 'remote\n')

    const unknown = await callAt(baseUrl, 'pull-from', { remote: 'missing', branch: 'main' })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.body.error.code, 'unknown-remote')
    const optionBranch = await callAt(baseUrl, 'pull-from', {
      remote: 'origin',
      branch: '--upload-pack=bad',
    })
    assert.equal(optionBranch.status, 400)
    assert.equal(optionBranch.body.error.code, 'bad-request')
    const missingBranch = await callAt(baseUrl, 'pull-from', {
      remote: 'origin',
      branch: 'ghost',
    })
    assert.equal(missingBranch.status, 409)
    assert.equal(missingBranch.body.error.code, 'git-command-failed')

    await git(local, 'switch', '-q', '-c', 'topic')
    const topic = await commitFile(local, 'topic.txt', 'topic\n', 'topic work')
    const pushed = await callAt(baseUrl, 'push-to', { remote: 'origin' })
    assert.equal(pushed.status, 200)
    assert.equal(pushed.body.ok, true)
    assert.equal(await refValue(bare, 'refs/heads/topic'), topic)
    const status = requireRepo((await callAt(baseUrl, 'status')).body.value)
    assert.equal(status.upstream, 'origin/topic')

    const unknownPush = await callAt(baseUrl, 'push-to', { remote: 'missing' })
    assert.equal(unknownPush.status, 404)
    assert.equal(unknownPush.body.error.code, 'unknown-remote')
    const optionRemote = await callAt(baseUrl, 'push-to', { remote: '--all' })
    assert.equal(optionRemote.status, 400)
    assert.equal(optionRemote.body.error.code, 'bad-request')
  })
})

test('delete-remote-branch removes the branch on the configured remote', async () => {
  const local = await createRepository('delete-remote-')
  const bare = await createBareRemote('delete-remote-bare-')
  await git(local, 'remote', 'add', 'origin', bare)
  await git(local, 'push', '-q', 'origin', 'main')
  const main = (await git(local, 'rev-parse', 'HEAD')).trim()
  await git(local, 'push', '-q', 'origin', 'main:refs/heads/topic')
  assert.equal(await refValue(bare, 'refs/heads/topic'), main)

  await withSessionServer(local, async (baseUrl) => {
    const removed = await callAt(baseUrl, 'delete-remote-branch', {
      remote: 'origin',
      branch: 'topic',
    })
    assert.equal(removed.status, 200)
    assert.equal(removed.body.ok, true)
    assert.equal(await refValue(bare, 'refs/heads/topic'), null)
    assert.equal(await refValue(bare, 'refs/heads/main'), main)

    const unknownRemote = await callAt(baseUrl, 'delete-remote-branch', {
      remote: 'missing',
      branch: 'topic',
    })
    assert.equal(unknownRemote.status, 404)
    assert.equal(unknownRemote.body.error.code, 'unknown-remote')
    const missing = await callAt(baseUrl, 'delete-remote-branch', {
      remote: 'origin',
      branch: 'ghost',
    })
    assert.equal(missing.status, 409)
    assert.equal(missing.body.error.code, 'git-command-failed')
    const option = await callAt(baseUrl, 'delete-remote-branch', {
      remote: 'origin',
      branch: '--force',
    })
    assert.equal(option.status, 400)
    assert.equal(option.body.error.code, 'bad-request')
  })
})

test('fetch variants split plain, prune, every remote and every remote with prune', async () => {
  const local = await createRepository('fetch-variants-')
  const originBare = await createBareRemote('fetch-variants-origin-')
  const upstreamBare = await createBareRemote('fetch-variants-upstream-')
  await git(local, 'remote', 'add', 'origin', originBare)
  await git(local, 'remote', 'add', 'upstream', upstreamBare)
  await git(local, 'push', '-q', '-u', 'origin', 'main')
  await git(local, 'push', '-q', 'upstream', 'main')
  await git(local, 'fetch', '-q', 'origin')
  await git(local, 'fetch', '-q', 'upstream')
  const originPeer = await mkdtemp(join(tmpRoot, 'fetch-variants-origin-peer-'))
  await git(originPeer, 'clone', '-q', originBare, '.')
  await git(originPeer, 'config', 'user.name', 'Origin Peer')
  await git(originPeer, 'config', 'user.email', 'origin-peer@example.test')
  const upstreamPeer = await mkdtemp(join(tmpRoot, 'fetch-variants-upstream-peer-'))
  await git(upstreamPeer, 'clone', '-q', upstreamBare, '.')
  await git(upstreamPeer, 'config', 'user.name', 'Upstream Peer')
  await git(upstreamPeer, 'config', 'user.email', 'upstream-peer@example.test')
  const originHead = await commitFile(originPeer, 'origin.txt', 'origin\n', 'origin advance')
  await git(originPeer, 'push', '-q', 'origin', 'main')
  const upstreamHead = await commitFile(
    upstreamPeer,
    'upstream.txt',
    'upstream\n',
    'upstream advance',
  )
  await git(upstreamPeer, 'push', '-q', 'origin', 'main')

  await withSessionServer(local, async (baseUrl) => {
    const plain = await callAt(baseUrl, 'fetch')
    assert.equal(plain.body.ok, true)
    assert.equal(await refValue(local, 'refs/remotes/origin/main'), originHead)
    assert.notEqual(
      await refValue(local, 'refs/remotes/upstream/main'),
      upstreamHead,
      'a plain fetch keeps the other remote untouched',
    )

    const all = await callAt(baseUrl, 'fetch-all')
    assert.equal(all.body.ok, true)
    assert.equal(await refValue(local, 'refs/remotes/upstream/main'), upstreamHead)

    await git(originPeer, 'push', '-q', 'origin', 'main:refs/heads/topic')
    await callAt(baseUrl, 'fetch')
    assert.equal(
      await refValue(local, 'refs/remotes/origin/topic'),
      originHead,
      'a plain fetch creates a new remote-tracking branch',
    )
    await git(originBare, 'branch', '-D', 'topic')
    await callAt(baseUrl, 'fetch-all')
    assert.notEqual(
      await refValue(local, 'refs/remotes/origin/topic'),
      null,
      'fetch-all does not prune',
    )
    const pruned = await callAt(baseUrl, 'fetch-all-prune')
    assert.equal(pruned.body.ok, true)
    assert.equal(await refValue(local, 'refs/remotes/origin/topic'), null)

    await git(originPeer, 'push', '-q', 'origin', 'main:refs/heads/topic')
    await callAt(baseUrl, 'fetch')
    await git(originBare, 'branch', '-D', 'topic')
    const plainPruned = await callAt(baseUrl, 'fetch-prune')
    assert.equal(plainPruned.body.ok, true)
    assert.equal(await refValue(local, 'refs/remotes/origin/topic'), null)
    assert.equal(
      await refValue(local, 'refs/remotes/origin/main'),
      originHead,
      'fetch-prune still updates the remote',
    )
  })
})

test('clone creates a repository inside the Session directory and refuses escapes', async () => {
  const source = await createRepository('clone-source-')
  await commitFile(source, 'extra.txt', 'extra\n', 'extra commit')
  const bare = await createBareRemote('clone-bare-')
  await git(source, 'remote', 'add', 'origin', bare)
  await git(source, 'push', '-q', 'origin', 'main')
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'clone-session-'))

  await withSessionServer(sessionDirectory, async (baseUrl) => {
    const before = await callAt(baseUrl, 'repositories', { scope: 'current' })
    assert.ok(before.body.ok)
    assert.deepEqual(before.body.value.repositories, [], 'the Session starts outside a repository')

    const cloned = await callAt(baseUrl, 'clone', { url: bare, path: 'cloned' })
    assert.equal(cloned.status, 200)
    assert.equal(cloned.body.ok, true)
    assert.equal(cloned.body.value.ok, true)
    assert.equal(cloned.body.value.path, 'cloned')
    assert.equal(typeof cloned.body.value.repoId, 'string')
    const after = await callAt(baseUrl, 'repositories', { scope: 'descendants' })
    assert.ok(after.body.ok)
    const discovered = after.body.value.repositories.find(
      (entry) => entry.relativePath === 'cloned',
    )
    assert.ok(discovered, 'the cloned repository is discovered below the Session directory')
    assert.equal(discovered.repoId, cloned.body.value.repoId)
    assert.equal(discovered.containsSession, false)
    assert.equal(await readFile(join(sessionDirectory, 'cloned', 'file.txt'), 'utf8'), 'base\n')
    assert.equal(
      (await git(join(sessionDirectory, 'cloned'), 'rev-parse', '--show-toplevel')).trim(),
      join(sessionDirectory, 'cloned'),
    )

    const existing = await callAt(baseUrl, 'clone', { url: bare, path: 'cloned' })
    assert.equal(existing.status, 409)
    assert.equal(existing.body.error.code, 'clone-target-exists')

    const escapedPath = await callAt(baseUrl, 'clone', { url: bare, path: '../outside' })
    assert.equal(escapedPath.status, 400)
    assert.equal(escapedPath.body.error.code, 'path-outside-repository')
    const absolute = await callAt(baseUrl, 'clone', {
      url: bare,
      path: join(tmpRoot, 'absolute-target'),
    })
    assert.equal(absolute.status, 400)
    assert.equal(absolute.body.error.code, 'bad-request')
    for (const path of ['', '.']) {
      const refused = await callAt(baseUrl, 'clone', { url: bare, path })
      assert.equal(refused.status, 400, `clone path ${path}`)
      assert.equal(refused.body.error.code, 'bad-request')
    }

    const badUrl = await callAt(baseUrl, 'clone', { url: '--upload-pack=bad', path: 'bad-url' })
    assert.equal(badUrl.status, 400)
    assert.equal(badUrl.body.error.code, 'bad-request')
    const missingSource = await callAt(baseUrl, 'clone', {
      url: join(tmpRoot, 'no-such-repository'),
      path: 'broken',
    })
    assert.equal(missingSource.status, 409)
    assert.equal(missingSource.body.error.code, 'git-command-failed')
  })
})
