/**
 * Real-DSH Host integration for write operations.
 *
 * One isolated DSH Web instance (dedicated install and data root) loads the
 * built plugin bundle. Every test drives the guarded RPC route with a real
 * temporary Git repository and checks the resulting repository state with Git
 * itself, including local bare remotes, clone destinations and initialization.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { test } from '@playwright/test'
import type {
  CheckoutRefResult,
  CheckoutResult,
  CloneResult,
  CommitResult,
  InitResult,
  RemotesResult,
  RepositoriesResult,
  RepositorySyncStatesResult,
  StashesResult,
  StatusResult,
  TagsResult,
} from '../../src/shared/git.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

const execFileAsync = promisify(execFile)
const NULL_CONFIG = process.platform === 'win32' ? 'NUL' : devNull

let dsh: DshTestInstance | undefined
const disposers: Array<() => Promise<void>> = []
const createdPaths: string[] = []

function requireDsh(): DshTestInstance {
  assert.ok(dsh, 'DSH instance is running')
  return dsh
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: NULL_CONFIG,
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  delete env.GIT_INDEX_FILE
  delete env.GIT_OBJECT_DIRECTORY
  delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES
  return env
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: gitEnv(),
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  })
  return stdout
}

async function createRepo(name: string): Promise<GitRepo> {
  const repo = await createGitRepo({ name })
  createdPaths.push(repo.dir)
  disposers.push(() => repo.dispose())
  return repo
}

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `dsh-git-sidepanel-${prefix}-`))
  createdPaths.push(dir)
  disposers.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function createBareRemote(repo: GitRepo, label: string): Promise<string> {
  const bare = join(dirname(repo.dir), `${repo.id}-${label}.git`)
  await mkdir(bare, { recursive: true })
  await git(bare, 'init', '--bare', '-q', '-b', 'main')
  createdPaths.push(bare)
  disposers.push(() => rm(bare, { recursive: true, force: true }))
  return bare
}

async function createClone(bare: string): Promise<string> {
  const parent = await createTempDir('clone-work')
  const dir = join(parent, 'work')
  await git(parent, 'clone', '--quiet', bare, dir)
  await git(dir, 'config', 'user.name', 'Remote Writer')
  await git(dir, 'config', 'user.email', 'remote-writer@example.invalid')
  await git(dir, 'config', 'commit.gpgsign', 'false')
  return dir
}

async function commitAndPush(
  clone: string,
  branch: string,
  fileName: string,
  content: string,
  message: string,
): Promise<string> {
  await git(clone, 'fetch', 'origin')
  await git(clone, 'reset', '--hard', `origin/${branch}`)
  await writeFile(join(clone, fileName), content, 'utf8')
  await git(clone, 'add', '--', fileName)
  await git(clone, 'commit', '-m', message)
  const oid = (await git(clone, 'rev-parse', 'HEAD')).trim()
  await git(clone, 'push', 'origin', branch)
  return oid
}

async function ok<T>(
  op: string,
  sessionId: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return requireDsh().rpcValue<T>(op, { sessionId, ...params })
}

async function expectError(
  op: string,
  sessionId: string,
  params: Record<string, unknown>,
  status: number,
  code: string,
): Promise<{ readonly code: string; readonly message: string }> {
  const response = await requireDsh().rpc(op, { sessionId, ...params })
  assert.equal(response.status, status, `${op} HTTP status`)
  assert.equal(response.body.ok, false, `${op} should fail`)
  if (response.body.ok) assert.fail(`${op} should fail`)
  assert.equal(response.body.error.code, code, `${op} failure code`)
  return response.body.error
}

async function openSession(directory: string): Promise<{ workspaceId: string; sessionId: string }> {
  const instance = requireDsh()
  const workspaceId = await instance.createWorkspace(directory)
  const sessionId = await instance.createSession({ workspaceId })
  return { workspaceId, sessionId }
}

async function openRepoSession(
  repo: GitRepo,
): Promise<{ sessionId: string; repoId: string; root: string }> {
  const { sessionId } = await openSession(repo.dir)
  const root = await realpath(repo.dir)
  const listed = await ok<RepositoriesResult>('repositories', sessionId)
  const entry = listed.repositories.find((candidate) => candidate.root === root)
  assert.ok(entry, `repositories discovers ${root}`)
  return { sessionId, repoId: entry.repoId, root }
}

async function statusOf(sessionId: string, repoId: string): Promise<StatusResult> {
  return ok<StatusResult>('status', sessionId, { repoId })
}

test.beforeAll(async () => {
  dsh = await startDsh()
})

test.afterAll(async () => {
  const instance = dsh
  await instance?.stop()
  if (instance !== undefined) {
    assert.equal(isProcessAlive(instance.pid), false, 'DSH process exited')
    if (process.env.DSH_TEST_KEEP !== '1') {
      assert.equal(existsSync(instance.runDir), false, 'DSH run directory removed')
    }
  }
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  for (const path of createdPaths) {
    assert.equal(existsSync(path), false, `temporary path removed: ${path}`)
  }
})

test('stage, unstage and discard change real index and worktree state', async () => {
  const repo = await createRepo('changes')
  await repo.writeFile('tracked.txt', 'base\n')
  await repo.stage('tracked.txt')
  await repo.commit('add tracked')
  const { sessionId, repoId } = await openRepoSession(repo)

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nchanged\n', 'utf8')
  await repo.writeFile('new.txt', 'new\n')

  await ok('stage', sessionId, {
    repoId,
    entries: [{ path: 'tracked.txt' }, { path: 'new.txt' }],
  })
  assert.equal(await git(repo.dir, 'show', ':tracked.txt'), 'base\nchanged\n')
  assert.equal(await git(repo.dir, 'show', ':new.txt'), 'new\n')

  await ok('unstage', sessionId, { repoId, entries: [{ path: 'new.txt' }] })
  await assert.rejects(git(repo.dir, 'ls-files', '--error-unmatch', 'new.txt'))
  assert.equal(await readFile(join(repo.dir, 'new.txt'), 'utf8'), 'new\n')

  await ok('unstage', sessionId, { repoId, entries: [{ path: 'tracked.txt' }] })
  assert.equal(await git(repo.dir, 'show', ':tracked.txt'), 'base\n')
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\nchanged\n')

  await ok('discard', sessionId, {
    repoId,
    side: 'worktree',
    entries: [
      { path: 'tracked.txt', untracked: false },
      { path: 'new.txt', untracked: true },
    ],
  })
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\n')
  await assert.rejects(lstat(join(repo.dir, 'new.txt')))

  // A partially staged file keeps its staged content when only the unstaged
  // side is discarded; discarding the index side leaves the working copy alone.
  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nstaged\n', 'utf8')
  await ok('stage', sessionId, { repoId, entries: [{ path: 'tracked.txt' }] })
  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nstaged\nunstaged\n', 'utf8')
  await ok('discard', sessionId, {
    repoId,
    side: 'worktree',
    entries: [{ path: 'tracked.txt', untracked: false }],
  })
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\nstaged\n')
  assert.equal(await git(repo.dir, 'show', ':tracked.txt'), 'base\nstaged\n')
  let current = await statusOf(sessionId, repoId)
  const partial = current.files.find((file) => file.path === 'tracked.txt')
  assert.ok(partial)
  assert.equal(partial.x, 'M')
  assert.equal(partial.y, '.')

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nstaged\nunstaged\n', 'utf8')
  await ok('discard', sessionId, {
    repoId,
    side: 'index',
    entries: [{ path: 'tracked.txt' }],
  })
  assert.equal(await git(repo.dir, 'show', ':tracked.txt'), 'base\n')
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\nstaged\nunstaged\n')
  current = await statusOf(sessionId, repoId)
  const unstaged = current.files.find((file) => file.path === 'tracked.txt')
  assert.ok(unstaged)
  assert.equal(unstaged.x, '.')
  assert.equal(unstaged.y, 'M')

  await expectError(
    'stage',
    sessionId,
    { repoId, entries: [{ path: '../outside.txt' }] },
    400,
    'path-outside-repository',
  )
  await expectError('stage', sessionId, { repoId, entries: [] }, 400, 'bad-request')
  await expectError(
    'discard',
    sessionId,
    { repoId, side: 'other', entries: [{ path: 'tracked.txt' }] },
    400,
    'bad-request',
  )
  await expectError(
    'discard',
    sessionId,
    { repoId, side: 'index', entries: [{ path: 'tracked.txt', untracked: true }] },
    400,
    'bad-request',
  )
})

test('rename-aware stage, unstage and discard act on both literal paths', async () => {
  const repo = await createRepo('renames')
  await repo.writeFile('old.txt', 'old\n')
  await repo.stage('old.txt')
  await repo.commit('add old')
  const { sessionId, repoId } = await openRepoSession(repo)

  await rename(join(repo.dir, 'old.txt'), join(repo.dir, 'moved.txt'))
  await git(repo.dir, 'add', '-N', 'moved.txt')
  const before = await statusOf(sessionId, repoId)
  const renameRow = before.files.find((file) => file.path === 'moved.txt')
  assert.ok(renameRow)
  assert.equal(renameRow.kind, 'renamed')
  assert.equal(renameRow.origPath, 'old.txt')

  await ok('stage', sessionId, {
    repoId,
    entries: [{ path: 'moved.txt', origPath: 'old.txt' }],
  })
  assert.match(
    await git(repo.dir, 'diff', '--cached', '--name-status', '-M'),
    /^R\d+\told\.txt\tmoved\.txt/m,
  )
  assert.equal(await git(repo.dir, 'show', ':moved.txt'), 'old\n')

  await writeFile(join(repo.dir, 'moved.txt'), 'old\nchanged\n', 'utf8')
  await ok('discard', sessionId, {
    repoId,
    side: 'worktree',
    entries: [{ path: 'moved.txt', origPath: 'old.txt' }],
  })
  assert.equal(await readFile(join(repo.dir, 'moved.txt'), 'utf8'), 'old\n')
  assert.equal(await git(repo.dir, 'show', ':moved.txt'), 'old\n')
  let current = await statusOf(sessionId, repoId)
  let row = current.files.find((file) => file.path === 'moved.txt')
  assert.ok(row)
  assert.equal(row.x, 'R')
  assert.equal(row.y, '.')

  await writeFile(join(repo.dir, 'moved.txt'), 'old\nchanged\n', 'utf8')
  await ok('unstage', sessionId, {
    repoId,
    entries: [{ path: 'moved.txt', origPath: 'old.txt' }],
  })
  assert.equal(await git(repo.dir, 'show', ':old.txt'), 'old\n')
  await assert.rejects(git(repo.dir, 'ls-files', '--error-unmatch', 'moved.txt'))
  assert.equal((await git(repo.dir, 'diff', '--cached', '--name-only')).trim(), '')
  assert.equal(await readFile(join(repo.dir, 'moved.txt'), 'utf8'), 'old\nchanged\n')
  current = await statusOf(sessionId, repoId)
  row = current.files.find((file) => file.path === 'moved.txt')
  assert.ok(row)
  assert.equal(row.kind, 'untracked')
  assert.equal(row.untracked, true)
  const oldRow = current.files.find((file) => file.path === 'old.txt')
  assert.ok(oldRow)
  assert.equal(oldRow.x, '.')
  assert.equal(oldRow.y, 'D')

  await expectError(
    'stage',
    sessionId,
    { repoId, entries: [{ path: 'moved.txt', origPath: '../escape.txt' }] },
    400,
    'path-outside-repository',
  )
  await expectError(
    'unstage',
    sessionId,
    { repoId, entries: [{ path: 'moved.txt', origPath: '--keep.txt' }] },
    400,
    'bad-request',
  )
})

test('discard continues past a failed item and reports a partial failure', async () => {
  const repo = await createRepo('discard-partial')
  await repo.writeFile('tracked.txt', 'base\n')
  await repo.writeFile('staged.txt', 'base\n')
  await repo.stage()
  await repo.commit('base')
  const { sessionId, repoId } = await openRepoSession(repo)

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nchanged\n', 'utf8')
  await writeFile(join(repo.dir, 'staged.txt'), 'base\nstaged\n', 'utf8')
  await ok('stage', sessionId, { repoId, entries: [{ path: 'staged.txt' }] })
  await repo.writeFile('temp.txt', 'temporary\n')

  const failed = await expectError(
    'discard',
    sessionId,
    {
      repoId,
      side: 'worktree',
      entries: [
        { path: 'tracked.txt', untracked: false },
        { path: 'staged.txt', untracked: true },
        { path: 'temp.txt', untracked: true },
      ],
    },
    409,
    'discard-partial',
  )
  assert.match(failed.message, /1 of 3 changes could not be discarded/)
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\n')
  await assert.rejects(lstat(join(repo.dir, 'temp.txt')))
  assert.equal(await readFile(join(repo.dir, 'staged.txt'), 'utf8'), 'base\nstaged\n')
  assert.equal(await git(repo.dir, 'show', ':staged.txt'), 'base\nstaged\n')
  const files = (await statusOf(sessionId, repoId)).files
  assert.equal(
    files.some((file) => file.path === 'tracked.txt'),
    false,
  )
  const staged = files.find((file) => file.path === 'staged.txt')
  assert.ok(staged)
  assert.equal(staged.x, 'M')
  assert.equal(staged.y, '.')

  await expectError(
    'discard',
    sessionId,
    { repoId, side: 'worktree', entries: [{ path: 'staged.txt', untracked: true }] },
    409,
    'not-untracked',
  )
})

test('ignore appends one literal rule and refuses a symbolic-link .gitignore', async () => {
  const repo = await createRepo('ignore')
  const { sessionId, repoId } = await openRepoSession(repo)
  await repo.writeFile('nested/notes.txt', 'keep file\n')
  await ok('ignore', sessionId, { repoId, path: 'nested/notes.txt' })
  assert.equal(await readFile(join(repo.dir, '.gitignore'), 'utf8'), '/nested/notes.txt\n')
  await ok('ignore', sessionId, { repoId, path: 'nested/notes.txt' })
  assert.equal(await readFile(join(repo.dir, '.gitignore'), 'utf8'), '/nested/notes.txt\n')
  assert.equal(await readFile(join(repo.dir, 'nested/notes.txt'), 'utf8'), 'keep file\n')
  const files = (await statusOf(sessionId, repoId)).files
  assert.equal(
    files.some((file) => file.path === 'nested/notes.txt'),
    false,
  )

  const target = join(dirname(repo.dir), `${repo.id}-ignore-target.txt`)
  createdPaths.push(target)
  disposers.push(() => rm(target, { force: true }))
  await writeFile(target, 'do not change\n', 'utf8')
  await rm(join(repo.dir, '.gitignore'), { force: true })
  await symlink(target, join(repo.dir, '.gitignore'), 'file')
  await expectError(
    'ignore',
    sessionId,
    { repoId, path: 'nested/notes.txt' },
    409,
    'ignore-not-a-file',
  )
  assert.equal(await readFile(target, 'utf8'), 'do not change\n')
})

test('commit variants update real history and reject empty or unstaged commits', async () => {
  const repo = await createRepo('commit')
  const { sessionId, repoId } = await openRepoSession(repo)
  const initial = await repo.head()

  await expectError(
    'commit',
    sessionId,
    { repoId, message: 'nothing staged' },
    409,
    'nothing-staged',
  )
  await expectError('commit', sessionId, { repoId, message: '   ' }, 400, 'empty-message')
  assert.equal(await repo.head(), initial)

  await repo.writeFile('one.txt', 'one\n')
  await ok('stage', sessionId, { repoId, entries: [{ path: 'one.txt' }] })
  const committed = await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: 'first topic commit',
  })
  assert.equal(committed.ok, true)
  assert.equal(committed.commit, (await git(repo.dir, 'rev-parse', '--short', 'HEAD')).trim())
  const first = await repo.head()
  assert.notEqual(first, initial)
  assert.equal((await git(repo.dir, 'log', '-1', '--format=%s')).trim(), 'first topic commit')

  await repo.writeFile('one.txt', 'one\nchanged\n')
  await repo.writeFile('two.txt', 'two\n')
  await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: 'commit all',
    stageAll: true,
  })
  const second = await repo.head()
  assert.equal(await git(repo.dir, 'show', 'HEAD:two.txt'), 'two\n')
  assert.equal((await git(repo.dir, 'status', '--porcelain')).trim(), '')

  await repo.writeFile('signed.txt', 'signed\n')
  await repo.stage('signed.txt')
  await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: 'signed change',
    signoff: true,
  })
  const third = await repo.head()
  assert.equal((await git(repo.dir, 'rev-parse', `${third}~1`)).trim(), second)
  const body = await git(repo.dir, 'log', '-1', '--format=%B')
  assert.match(body, /signed change/)
  assert.match(body, /Signed-off-by: DSH Test <dsh-test@example\.invalid>/)

  await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: 'amended subject',
    amend: true,
  })
  const amended = await repo.head()
  assert.notEqual(amended, third)
  assert.equal((await git(repo.dir, 'rev-parse', `${amended}~1`)).trim(), second)
  assert.equal((await git(repo.dir, 'log', '-1', '--format=%s')).trim(), 'amended subject')

  await ok('undo-commit', sessionId, { repoId })
  assert.equal(await repo.head(), second)
  assert.match(await git(repo.dir, 'diff', '--cached', '--name-only'), /signed\.txt/)
})

test('branches are created, checked out, renamed and deleted with real Git refs', async () => {
  const repo = await createRepo('branches')
  const { sessionId, repoId } = await openRepoSession(repo)
  const base = await repo.head()

  const created = await ok<CheckoutResult>('create-branch', sessionId, {
    repoId,
    oid: base,
    name: 'feature-a',
  })
  assert.deepEqual(created, { ok: true, branch: 'feature-a' })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'feature-a')
  assert.equal(await repo.head(), base)

  await repo.writeFile('a.txt', 'a\n')
  await repo.stage('a.txt')
  await ok('commit', sessionId, { repoId, message: 'branch commit' })
  const branchOid = await repo.head()
  assert.notEqual(branchOid, base)

  const fromSource = await ok<CheckoutResult>('create-branch-from', sessionId, {
    repoId,
    source: 'main',
    name: 'feature-b',
  })
  assert.deepEqual(fromSource, { ok: true, branch: 'feature-b' })
  assert.equal(await repo.head(), base)

  const switched = await ok<CheckoutResult>('checkout', sessionId, {
    repoId,
    branch: 'main',
  })
  assert.deepEqual(switched, { ok: true, branch: 'main' })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'main')
  assert.equal(await repo.head(), base)

  const renamed = await ok<CheckoutResult>('rename-branch', sessionId, {
    repoId,
    name: 'trunk',
  })
  assert.deepEqual(renamed, { ok: true, branch: 'trunk' })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'trunk')
  await assert.rejects(git(repo.dir, 'show-ref', '--verify', 'refs/heads/main'))

  const branches = await ok<{ branches: Array<{ name: string; current: boolean }> }>(
    'branches',
    sessionId,
    { repoId },
  )
  const names = branches.branches.map((branch) => branch.name).sort()
  assert.deepEqual(names, ['feature-a', 'feature-b', 'trunk'])
  assert.equal(branches.branches.find((branch) => branch.name === 'trunk')?.current, true)

  await ok('delete-branch', sessionId, { repoId, branch: 'feature-b' })
  await assert.rejects(git(repo.dir, 'show-ref', '--verify', 'refs/heads/feature-b'))

  const refused = await expectError(
    'delete-branch',
    sessionId,
    { repoId, branch: 'trunk' },
    409,
    'git-command-failed',
  )
  assert.equal(refused.message.includes(repo.dir), false)
  await expectError(
    'delete-branch',
    sessionId,
    { repoId, branch: 'missing' },
    404,
    'unknown-branch',
  )
  await expectError('checkout', sessionId, { repoId, branch: 'missing' }, 404, 'unknown-branch')

  await ok('checkout-detached', sessionId, { repoId, oid: branchOid })
  assert.equal(await repo.head(), branchOid)
  await assert.rejects(git(repo.dir, 'symbolic-ref', '--short', 'HEAD'))
  const detached = await statusOf(sessionId, repoId)
  assert.equal(detached.repo.detached, true)
  assert.equal(detached.repo.branch, null)
  assert.equal(detached.repo.headOid, branchOid)

  await ok('checkout', sessionId, { repoId, branch: 'trunk' })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'trunk')
})

test('tags are created, listed, checked out and deleted through the Host', async () => {
  const repo = await createRepo('tags')
  const { sessionId, repoId } = await openRepoSession(repo)
  const head = await repo.head()

  await ok('create-tag', sessionId, { repoId, oid: head, name: 'v1' })
  assert.equal((await git(repo.dir, 'cat-file', '-t', 'v1')).trim(), 'commit')
  assert.equal((await git(repo.dir, 'rev-parse', 'v1')).trim(), head)

  await ok('create-tag', sessionId, {
    repoId,
    oid: head,
    name: 'v2',
    message: 'release two',
  })
  assert.equal((await git(repo.dir, 'cat-file', '-t', 'v2')).trim(), 'tag')
  assert.equal(
    (await git(repo.dir, 'for-each-ref', 'refs/tags/v2', '--format=%(contents:subject)')).trim(),
    'release two',
  )

  const listed = await ok<TagsResult>('tags', sessionId, { repoId })
  assert.deepEqual(listed.tags, ['v1', 'v2'])

  const duplicate = await expectError(
    'create-tag',
    sessionId,
    { repoId, oid: head, name: 'v1' },
    409,
    'git-command-failed',
  )
  assert.match(duplicate.message, /already exists/i)
  await expectError(
    'create-tag',
    sessionId,
    { repoId, oid: head, name: '--option' },
    400,
    'bad-request',
  )

  const detached = await ok<CheckoutRefResult>('checkout-ref', sessionId, {
    repoId,
    ref: 'v1',
  })
  assert.deepEqual(detached, { ok: true, branch: null, detached: true })
  assert.equal(await repo.head(), head)

  const attached = await ok<CheckoutRefResult>('checkout-ref', sessionId, {
    repoId,
    ref: 'main',
  })
  assert.deepEqual(attached, { ok: true, branch: 'main', detached: false })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'main')

  await expectError('checkout-ref', sessionId, { repoId, ref: 'no-such-ref' }, 404, 'unknown-ref')
  await ok('delete-tag', sessionId, { repoId, tag: 'v1' })
  assert.deepEqual((await ok<TagsResult>('tags', sessionId, { repoId })).tags, ['v2'])
})

test('stash push, list, apply, pop, drop and drop-all operate on real stashes', async () => {
  const repo = await createRepo('stash')
  await repo.writeFile('tracked.txt', 'base\n')
  await repo.stage('tracked.txt')
  await repo.commit('base')
  const { sessionId, repoId } = await openRepoSession(repo)

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\nchange\n', 'utf8')
  await repo.writeFile('untracked.txt', 'u\n')
  await ok('stash', sessionId, { repoId, includeUntracked: true })
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\n')
  await assert.rejects(lstat(join(repo.dir, 'untracked.txt')))
  assert.equal((await git(repo.dir, 'stash', 'list')).trim().split('\n').length, 1)

  let stashes = await ok<StashesResult>('stashes', sessionId, { repoId })
  assert.equal(stashes.stashes.length, 1)
  const entry = stashes.stashes[0]
  assert.ok(entry)
  assert.equal(entry.ref, 'stash@{0}')
  assert.match(entry.oid, /^[0-9a-f]{40}$/)
  assert.equal(entry.author, 'DSH Test')
  assert.ok(entry.authoredAt > 0)
  assert.equal(typeof entry.message, 'string')
  assert.equal((await git(repo.dir, 'rev-parse', 'stash@{0}')).trim(), entry.oid)

  await ok('stash-apply', sessionId, { repoId, ref: 'stash@{0}' })
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\nchange\n')
  assert.equal(await readFile(join(repo.dir, 'untracked.txt'), 'utf8'), 'u\n')
  assert.equal((await ok<StashesResult>('stashes', sessionId, { repoId })).stashes.length, 1)

  await ok('discard', sessionId, {
    repoId,
    side: 'worktree',
    entries: [
      { path: 'tracked.txt', untracked: false },
      { path: 'untracked.txt', untracked: true },
    ],
  })
  await ok('stash-drop', sessionId, { repoId, ref: 'stash@{0}' })
  stashes = await ok<StashesResult>('stashes', sessionId, { repoId })
  assert.deepEqual(stashes.stashes, [])

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\npop\n', 'utf8')
  await repo.writeFile('pop-untracked.txt', 'p\n')
  await ok('stash', sessionId, { repoId, includeUntracked: true })
  await ok('stash-pop', sessionId, { repoId })
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\npop\n')
  assert.equal(await readFile(join(repo.dir, 'pop-untracked.txt'), 'utf8'), 'p\n')
  assert.deepEqual((await ok<StashesResult>('stashes', sessionId, { repoId })).stashes, [])

  await ok('discard', sessionId, {
    repoId,
    side: 'worktree',
    entries: [
      { path: 'tracked.txt', untracked: false },
      { path: 'pop-untracked.txt', untracked: true },
    ],
  })
  await writeFile(join(repo.dir, 'tracked.txt'), 'base\none\n', 'utf8')
  await ok('stash', sessionId, { repoId })
  await writeFile(join(repo.dir, 'tracked.txt'), 'base\ntwo\n', 'utf8')
  await ok('stash', sessionId, { repoId })
  assert.equal((await ok<StashesResult>('stashes', sessionId, { repoId })).stashes.length, 2)
  await ok('stash-drop-all', sessionId, { repoId })
  assert.deepEqual((await ok<StashesResult>('stashes', sessionId, { repoId })).stashes, [])

  await writeFile(join(repo.dir, 'tracked.txt'), 'base\ninvalid\n', 'utf8')
  await expectError(
    'stash',
    sessionId,
    { repoId, includeUntracked: true, staged: true },
    400,
    'bad-request',
  )
  await expectError('stash-drop', sessionId, { repoId, ref: 'HEAD' }, 400, 'bad-request')
  assert.deepEqual((await ok<StashesResult>('stashes', sessionId, { repoId })).stashes, [])
  assert.equal(await readFile(join(repo.dir, 'tracked.txt'), 'utf8'), 'base\ninvalid\n')
})

test('merge and rebase conflicts report in-progress states and abort restores idle', async () => {
  const repo = await createRepo('integrate')
  await repo.writeFile('conflict.txt', 'base\n')
  await repo.stage('conflict.txt')
  await repo.commit('base conflict file')
  const { sessionId, repoId } = await openRepoSession(repo)

  await git(repo.dir, 'checkout', '-b', 'feature')
  await writeFile(join(repo.dir, 'conflict.txt'), 'feature\n', 'utf8')
  await git(repo.dir, 'commit', '-am', 'feature change')
  const featureOid = await repo.head()
  await git(repo.dir, 'checkout', 'main')
  await writeFile(join(repo.dir, 'conflict.txt'), 'main\n', 'utf8')
  await git(repo.dir, 'commit', '-am', 'main change')
  const mainOid = await repo.head()

  await expectError('merge', sessionId, { repoId, ref: 'main' }, 400, 'bad-request')
  await expectError('merge', sessionId, { repoId, ref: 'missing-ref' }, 404, 'unknown-ref')
  await expectError('merge', sessionId, { repoId, ref: '-x' }, 400, 'bad-request')

  const merged = await expectError(
    'merge',
    sessionId,
    { repoId, ref: 'feature' },
    409,
    'git-command-failed',
  )
  assert.match(merged.message, /CONFLICT|conflict/i)
  let current = await statusOf(sessionId, repoId)
  assert.equal(current.repo.state, 'merge')
  const conflict = current.files.find((file) => file.path === 'conflict.txt' && file.conflict)
  assert.ok(conflict)
  assert.equal(conflict.kind, 'unmerged')
  assert.equal((await git(repo.dir, 'rev-parse', 'MERGE_HEAD')).trim(), featureOid)

  await git(repo.dir, 'merge', '--abort')
  assert.equal(await repo.head(), mainOid)
  current = await statusOf(sessionId, repoId)
  assert.equal(current.repo.state, 'idle')

  await git(repo.dir, 'checkout', 'feature')
  await expectError('rebase', sessionId, { repoId, ref: 'main' }, 409, 'git-command-failed')
  current = await statusOf(sessionId, repoId)
  assert.equal(current.repo.state, 'rebase')
  assert.equal(
    existsSync(join(repo.dir, '.git', 'rebase-merge')) ||
      existsSync(join(repo.dir, '.git', 'rebase-apply')),
    true,
  )

  await ok('rebase-abort', sessionId, { repoId })
  current = await statusOf(sessionId, repoId)
  assert.equal(current.repo.state, 'idle')
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'feature')
  assert.equal(await repo.head(), featureOid)
  assert.equal((await git(repo.dir, 'status', '--porcelain')).trim(), '')
})

test('remotes, publish, push, fetch and sync-states work against a local bare remote', async () => {
  const repo = await createRepo('remote-basic')
  const bare = await createBareRemote(repo, 'origin')
  const { sessionId, repoId } = await openRepoSession(repo)

  await expectError('publish', sessionId, { repoId }, 409, 'no-remotes')
  await expectError(
    'add-remote',
    sessionId,
    { repoId, name: 'origin', url: '' },
    400,
    'bad-request',
  )
  await expectError(
    'add-remote',
    sessionId,
    { repoId, name: '--upload-pack=evil', url: bare },
    400,
    'bad-request',
  )
  assert.deepEqual((await ok<RemotesResult>('remotes', sessionId, { repoId })).remotes, [])

  await ok('add-remote', sessionId, { repoId, name: 'origin', url: bare })
  assert.equal((await git(repo.dir, 'remote', 'get-url', 'origin')).trim(), bare)
  const remotes = (await ok<RemotesResult>('remotes', sessionId, { repoId })).remotes
  assert.equal(remotes.length, 1)
  const origin = remotes[0]
  assert.ok(origin)
  assert.equal(origin.name, 'origin')
  assert.equal(origin.fetchUrl.includes(bare), false)
  assert.match(origin.fetchUrl, /<path>/)
  assert.equal(origin.pushUrl, origin.fetchUrl)

  await expectError(
    'add-remote',
    sessionId,
    { repoId, name: 'origin', url: bare },
    409,
    'remote-exists',
  )
  await expectError('remove-remote', sessionId, { repoId, name: 'missing' }, 404, 'unknown-remote')

  let states = await ok<RepositorySyncStatesResult>('repository-sync-states', sessionId, {
    repoIds: [repoId, 'not-a-resolvable-repo-id'],
  })
  assert.equal(states.actions.length, 1)
  assert.deepEqual(states.actions[0], {
    repoId,
    action: 'publish',
    ahead: 0,
    behind: 0,
  })

  await ok('publish', sessionId, { repoId })
  const published = await repo.head()
  assert.equal((await git(bare, 'rev-parse', 'refs/heads/main')).trim(), published)
  assert.equal(
    (await git(repo.dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')).trim(),
    'origin/main',
  )
  states = await ok<RepositorySyncStatesResult>('repository-sync-states', sessionId, {
    repoIds: [repoId],
  })
  assert.deepEqual(states.actions[0], { repoId, action: 'sync', ahead: 0, behind: 0 })

  await repo.writeFile('local.txt', 'local\n')
  await ok('commit', sessionId, {
    repoId,
    message: 'local commit',
    stageAll: true,
  })
  const localOid = await repo.head()
  states = await ok<RepositorySyncStatesResult>('repository-sync-states', sessionId, {
    repoIds: [repoId],
  })
  assert.deepEqual(states.actions[0], { repoId, action: 'sync', ahead: 1, behind: 0 })
  await ok('push', sessionId, { repoId })
  assert.equal((await git(bare, 'rev-parse', 'refs/heads/main')).trim(), localOid)

  const clone = await createClone(bare)
  const remoteOid = await commitAndPush(clone, 'main', 'remote.txt', 'remote\n', 'remote commit')
  assert.equal((await git(repo.dir, 'rev-parse', 'refs/remotes/origin/main')).trim(), localOid)
  await ok('fetch', sessionId, { repoId })
  assert.equal((await git(repo.dir, 'rev-parse', 'refs/remotes/origin/main')).trim(), remoteOid)
  states = await ok<RepositorySyncStatesResult>('repository-sync-states', sessionId, {
    repoIds: [repoId],
  })
  assert.deepEqual(states.actions[0], { repoId, action: 'sync', ahead: 0, behind: 1 })

  await git(clone, 'push', 'origin', 'main:refs/heads/temp-remote')
  await ok('fetch-all', sessionId, { repoId })
  assert.equal(
    (await git(repo.dir, 'show-ref', '--verify', 'refs/remotes/origin/temp-remote')).trim().length >
      0,
    true,
  )
  await git(clone, 'push', 'origin', '--delete', 'temp-remote')
  await ok('fetch-all-prune', sessionId, { repoId })
  await assert.rejects(git(repo.dir, 'show-ref', '--verify', 'refs/remotes/origin/temp-remote'))

  await ok('remove-remote', sessionId, { repoId, name: 'origin' })
  assert.equal((await git(repo.dir, 'remote')).trim(), '')
  assert.deepEqual((await ok<RemotesResult>('remotes', sessionId, { repoId })).remotes, [])
})

test('pull, rebase pull, sync and remote branch and tag deletion work against a bare remote', async () => {
  const repo = await createRepo('remote-sync')
  const bare = await createBareRemote(repo, 'origin')
  const { sessionId, repoId } = await openRepoSession(repo)
  await ok('add-remote', sessionId, { repoId, name: 'origin', url: bare })
  await ok('publish', sessionId, { repoId })
  const clone = await createClone(bare)
  const base = await repo.head()

  await ok('create-branch', sessionId, { repoId, oid: base, name: 'solo' })
  await expectError('pull', sessionId, { repoId }, 409, 'no-upstream')
  await expectError('push', sessionId, { repoId }, 409, 'no-upstream')
  await ok('checkout', sessionId, { repoId, branch: 'main' })

  await repo.writeFile('local-a.txt', 'a\n')
  await ok('commit', sessionId, { repoId, message: 'local a', stageAll: true })
  const localA = await repo.head()
  const remoteA = await commitAndPush(clone, 'main', 'remote-a.txt', 'a\n', 'remote a')
  await ok('pull', sessionId, { repoId })
  const mergeHead = await repo.head()
  assert.notEqual(mergeHead, localA)
  assert.notEqual(mergeHead, remoteA)
  const mergeParents = (await git(repo.dir, 'rev-list', '--parents', '-n', '1', mergeHead))
    .trim()
    .split(' ')
    .slice(1)
  assert.deepEqual(mergeParents.sort(), [localA, remoteA].sort())
  assert.equal(await readFile(join(repo.dir, 'local-a.txt'), 'utf8'), 'a\n')
  assert.equal(await readFile(join(repo.dir, 'remote-a.txt'), 'utf8'), 'a\n')
  await ok('push', sessionId, { repoId })
  assert.equal((await git(bare, 'rev-parse', 'refs/heads/main')).trim(), mergeHead)

  await repo.writeFile('local-b.txt', 'b\n')
  await ok('commit', sessionId, { repoId, message: 'local b', stageAll: true })
  const localB = await repo.head()
  const remoteB = await commitAndPush(clone, 'main', 'remote-b.txt', 'b\n', 'remote b')
  await ok('pull', sessionId, { repoId, rebase: true })
  const rebased = await repo.head()
  assert.notEqual(rebased, localB)
  assert.notEqual(rebased, remoteB)
  assert.equal((await git(repo.dir, 'rev-parse', 'HEAD~1')).trim(), remoteB)
  assert.equal((await git(repo.dir, 'log', '-1', '--format=%s')).trim(), 'local b')
  assert.equal(await readFile(join(repo.dir, 'remote-b.txt'), 'utf8'), 'b\n')
  await ok('push', sessionId, { repoId })

  await repo.writeFile('local-c.txt', 'c\n')
  await ok('commit', sessionId, { repoId, message: 'local c', stageAll: true })
  const localC = await repo.head()
  const remoteC = await commitAndPush(clone, 'main', 'remote-c.txt', 'c\n', 'remote c')
  await ok('sync', sessionId, { repoId })
  const synced = await repo.head()
  const syncParents = (await git(repo.dir, 'rev-list', '--parents', '-n', '1', synced))
    .trim()
    .split(' ')
    .slice(1)
  assert.deepEqual(syncParents.sort(), [localC, remoteC].sort())
  assert.equal(await readFile(join(repo.dir, 'local-c.txt'), 'utf8'), 'c\n')
  assert.equal(await readFile(join(repo.dir, 'remote-c.txt'), 'utf8'), 'c\n')
  assert.equal((await git(bare, 'rev-parse', 'refs/heads/main')).trim(), synced)

  await ok('create-branch', sessionId, { repoId, oid: synced, name: 'topic' })
  await ok('push-to', sessionId, { repoId, remote: 'origin' })
  assert.equal((await git(bare, 'rev-parse', 'refs/heads/topic')).trim(), synced)
  assert.equal(
    (await git(repo.dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')).trim(),
    'origin/topic',
  )
  await ok('checkout', sessionId, { repoId, branch: 'main' })
  await ok('delete-branch', sessionId, { repoId, branch: 'topic' })
  const checkedOut = await ok<CheckoutResult>('checkout-remote', sessionId, {
    repoId,
    remote: 'origin',
    branch: 'topic',
  })
  assert.deepEqual(checkedOut, { ok: true, branch: 'topic' })
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'topic')
  assert.equal(
    (await git(repo.dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')).trim(),
    'origin/topic',
  )
  await ok('checkout', sessionId, { repoId, branch: 'main' })
  await ok('delete-remote-branch', sessionId, {
    repoId,
    remote: 'origin',
    branch: 'topic',
  })
  await assert.rejects(git(bare, 'show-ref', '--verify', 'refs/heads/topic'))
  await expectError(
    'delete-remote-branch',
    sessionId,
    { repoId, remote: 'missing', branch: 'topic' },
    404,
    'unknown-remote',
  )

  const head = await repo.head()
  await ok('create-tag', sessionId, { repoId, oid: head, name: 'v1' })
  await ok('push-tags', sessionId, { repoId })
  assert.equal(
    (await git(bare, 'rev-parse', 'refs/tags/v1')).trim(),
    (await git(repo.dir, 'rev-parse', 'refs/tags/v1')).trim(),
  )
  await ok('delete-remote-tag', sessionId, { repoId, remote: 'origin', tag: 'v1' })
  await assert.rejects(git(bare, 'show-ref', '--verify', 'refs/tags/v1'))
  assert.equal((await git(repo.dir, 'rev-parse', 'refs/tags/v1')).trim().length > 0, true)
  await expectError(
    'delete-remote-tag',
    sessionId,
    { repoId, remote: 'missing', tag: 'v1' },
    404,
    'unknown-remote',
  )
})

test('clone writes a working repository inside the Session and refuses escapes and existing targets', async () => {
  const source = await createRepo('clone-source')
  await source.writeFile('src/file.txt', 'cloned content\n')
  await source.stage('src/file.txt')
  await source.commit('add source file')
  const root = await createTempDir('clone-root')
  const sessionDir = join(root, 'session')
  await mkdir(sessionDir)
  const { sessionId } = await openSession(sessionDir)
  assert.deepEqual((await ok<RepositoriesResult>('repositories', sessionId)).repositories, [])

  const result = await ok<CloneResult>('clone', sessionId, {
    url: source.dir,
    path: 'nested/cloned',
  })
  assert.equal(result.ok, true)
  assert.equal(result.path, 'nested/cloned')
  assert.equal(typeof result.repoId, 'string')
  const target = join(sessionDir, 'nested', 'cloned')
  assert.equal(await readFile(join(target, 'src', 'file.txt'), 'utf8'), 'cloned content\n')
  assert.equal((await git(target, 'rev-parse', '--show-toplevel')).trim(), await realpath(target))
  assert.equal((await git(target, 'remote', 'get-url', 'origin')).trim(), source.dir)
  const status = await statusOf(sessionId, result.repoId)
  assert.equal(status.repo.root, await realpath(target))
  assert.equal(status.repo.branch, 'main')
  const discovered = await ok<RepositoriesResult>('repositories', sessionId)
  const entry = discovered.repositories.find((candidate) => candidate.root === status.repo.root)
  assert.ok(entry)
  assert.equal(entry.repoId, result.repoId)

  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: 'nested/cloned' },
    409,
    'clone-target-exists',
  )
  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: join(sessionDir, 'absolute') },
    400,
    'bad-request',
  )
  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: '../escape' },
    400,
    'path-outside-repository',
  )
  await expectError('clone', sessionId, { url: source.dir, path: '.' }, 400, 'bad-request')
  await expectError('clone', sessionId, { url: source.dir, path: '' }, 400, 'bad-request')
  assert.equal(existsSync(join(root, 'escape')), false)
})

test('clone refuses destinations through symbolic links without writing outside', async () => {
  const source = await createRepo('clone-link-source')
  const root = await createTempDir('clone-link-root')
  const sessionDir = join(root, 'session')
  const outsideDir = join(root, 'outside')
  await mkdir(sessionDir)
  await mkdir(outsideDir)
  await symlink(outsideDir, join(sessionDir, 'linked'), 'dir')
  const { sessionId } = await openSession(sessionDir)

  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: 'linked/cloned' },
    400,
    'path-outside-repository',
  )
  assert.deepEqual(await readdir(outsideDir), [])

  await symlink(outsideDir, join(sessionDir, 'target-link'), 'dir')
  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: 'target-link' },
    400,
    'path-outside-repository',
  )
  assert.deepEqual(await readdir(outsideDir), [])

  const real = join(sessionDir, 'real')
  await mkdir(real)
  await symlink(real, join(sessionDir, 'inside-link'), 'dir')
  await expectError(
    'clone',
    sessionId,
    { url: source.dir, path: 'inside-link/cloned' },
    400,
    'path-outside-repository',
  )
  assert.deepEqual(await readdir(real), [])
})

test('init creates a repository in place on the chosen branch without touching files', async () => {
  const dir = await createTempDir('init-plain')
  await writeFile(join(dir, 'existing.txt'), 'keep me\n', 'utf8')
  await writeFile(join(dir, '.gitignore'), 'mine\n', 'utf8')
  const { sessionId } = await openSession(dir)
  assert.deepEqual((await ok<RepositoriesResult>('repositories', sessionId)).repositories, [])

  const created = await ok<InitResult>('init', sessionId, { branch: 'trunk' })
  assert.equal(created.ok, true)
  assert.equal(created.branch, 'trunk')
  assert.equal(typeof created.repoId, 'string')
  assert.equal((await git(dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'trunk')
  assert.equal((await git(dir, 'rev-parse', '--show-object-format')).trim(), 'sha1')
  await assert.rejects(git(dir, 'rev-parse', '--verify', 'HEAD'))
  assert.equal(await readFile(join(dir, 'existing.txt'), 'utf8'), 'keep me\n')
  assert.equal(await readFile(join(dir, '.gitignore'), 'utf8'), 'mine\n')
  const porcelain = (await git(dir, 'status', '--porcelain=v1', '--untracked-files=all'))
    .trim()
    .split('\n')
    .sort()
  assert.deepEqual(porcelain, ['?? .gitignore', '?? existing.txt'])

  const status = await statusOf(sessionId, created.repoId)
  assert.equal(status.repo.unborn, true)
  assert.equal(status.repo.branch, 'trunk')
  assert.equal(status.repo.headOid, null)
  assert.equal(
    status.files.some((file) => file.path === 'existing.txt' && file.untracked),
    true,
  )
  const listed = await ok<RepositoriesResult>('repositories', sessionId)
  const root = await realpath(dir)
  assert.equal(
    listed.repositories.some((entry) => entry.root === root && entry.repoId === created.repoId),
    true,
  )
  await expectError(
    'commit',
    sessionId,
    { repoId: created.repoId, message: 'amend unborn', amend: true },
    409,
    'nothing-to-amend',
  )
})

test('init honors the chosen object format', async () => {
  const dir = await createTempDir('init-sha256')
  const { sessionId } = await openSession(dir)
  const created = await ok<InitResult>('init', sessionId, {
    branch: 'main',
    objectFormat: 'sha256',
  })
  assert.equal(created.branch, 'main')
  assert.equal((await git(dir, 'rev-parse', '--show-object-format')).trim(), 'sha256')
  assert.equal((await git(dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'main')
  await assert.rejects(git(dir, 'rev-parse', '--verify', 'HEAD'))
})

test('init refuses an existing repository, bad .git metadata and invalid input', async () => {
  const repo = await createRepo('init-existing')
  const { sessionId } = await openRepoSession(repo)
  const head = await repo.head()
  await expectError('init', sessionId, { branch: 'other' }, 409, 'repository-exists')
  assert.equal(await repo.head(), head)
  assert.equal((await git(repo.dir, 'symbolic-ref', '--short', 'HEAD')).trim(), 'main')

  const nested = join(repo.dir, 'nested')
  await mkdir(nested)
  const nestedSession = await openSession(nested)
  await expectError('init', nestedSession.sessionId, { branch: 'other' }, 409, 'repository-exists')
  assert.equal(existsSync(join(nested, '.git')), false)

  const bad = await createTempDir('init-bad-git')
  await mkdir(join(bad, '.git'))
  const badSession = await openSession(bad)
  await expectError('init', badSession.sessionId, { branch: 'main' }, 409, 'repository-exists')
  assert.equal(existsSync(join(bad, '.git')), true)
  assert.deepEqual(await readdir(join(bad, '.git')), [])

  // A malformed `.git` file must be refused as existing Git metadata without
  // changing it or writing anything else into the directory.
  const badFile = await createTempDir('init-bad-git-file')
  const badFileContent = 'gitdir: /nonexistent/git/metadata\n'
  await writeFile(join(badFile, '.git'), badFileContent, 'utf8')
  const badFileSession = await openSession(badFile)
  await expectError('init', badFileSession.sessionId, { branch: 'main' }, 409, 'repository-exists')
  assert.equal(await readFile(join(badFile, '.git'), 'utf8'), badFileContent)
  assert.deepEqual(await readdir(badFile), ['.git'])

  const fresh = await createTempDir('init-invalid')
  const freshSession = await openSession(fresh)
  await expectError('init', freshSession.sessionId, { branch: 'bad name' }, 400, 'bad-request')
  await expectError('init', freshSession.sessionId, { branch: '-main' }, 400, 'bad-request')
  await expectError(
    'init',
    freshSession.sessionId,
    { branch: 'main', objectFormat: 'md5' },
    400,
    'bad-request',
  )
  assert.equal(existsSync(join(fresh, '.git')), false)
})
