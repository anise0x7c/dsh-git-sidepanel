/**
 * Real-DSH repository discovery and read-only RPC integration tests.
 *
 * Every fixture is a real temporary Git repository created by the test helpers
 * or initialized with real Git metadata. The tests drive the read operations
 * through the real DSH Host and assert the observable wire fields.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback, spawn } from 'node:child_process'
import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { test } from '@playwright/test'
import { MAX_GRAPH_COMMITS, MAX_HISTORY_COMMITS } from '../../src/host/git/history.ts'
import { MAX_DESCENDANT_DEPTH, MAX_REPOSITORIES } from '../../src/host/repositories.ts'
import type {
  BranchesResult,
  CommitDetails,
  CommitSummary,
  DiffResult,
  GraphReferences,
  HistoryResult,
  RemotesResult,
  StashesResult,
  StatusResult,
  TagsResult,
} from '../../src/shared/git.ts'
import {
  cleanupDshTest,
  containingRepository,
  discoverRepositories,
  openWorkspaceSession,
  waitForPlugin,
} from './support/checks.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

const execFile = promisify(execFileCallback)

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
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

async function runGit(directory: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, {
    cwd: directory,
    env: gitEnv(),
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  })
  return stdout
}

async function initRepositoryAt(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  await runGit(directory, 'init', '-q', '-b', 'main')
}

/**
 * Build a real repository with a fast linear chain of commits via fast-import.
 * @param totalCommits - number of commits to create; subjects are `commit N`.
 * @returns the temporary repository directory.
 */
async function createBulkHistoryRepository(totalCommits: number): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-git-history-'))
  await runGit(directory, 'init', '-q', '-b', 'main')
  let stream = 'blob\nmark :1\ndata 5\nroot\n\n'
  for (let index = 0; index < totalCommits; index += 1) {
    const message = `commit ${index}\n`
    stream += `commit refs/heads/main\nmark :${index + 2}\nauthor DSH Test <dsh-test@example.invalid> ${1_700_000_000 + index} +0000\ncommitter DSH Test <dsh-test@example.invalid> ${1_700_000_000 + index} +0000\ndata ${Buffer.byteLength(message)}\n${message}${index === 0 ? 'M 100644 :1 file.txt\n' : ''}\n`
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('git', ['fast-import', '--quiet'], {
      cwd: directory,
      env: gitEnv(),
      stdio: ['pipe', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`git fast-import exited ${code}: ${stderr.trim()}`))
    })
    child.stdin.end(stream)
  })
  return directory
}

let dsh: DshTestInstance | undefined
const repos: GitRepo[] = []
const tempRoots: string[] = []
let opsSession = ''
let opsRepoId = ''
let opsRoot = ''
let rootOid = ''
let baseOid = ''
let secondOid = ''
let pureRenameOid = ''
let releaseOid = ''
let localAheadOid = ''
const secretUrl = 'https://user:secret@example.invalid/repo.git?token=abc&keep=1'

function requireDsh(): DshTestInstance {
  assert.ok(dsh !== undefined, 'the real DSH instance is running')
  return dsh
}

async function callRepository<T>(op: string, params: Record<string, unknown> = {}): Promise<T> {
  return requireDsh().rpcValue<T>(op, { sessionId: opsSession, repoId: opsRepoId, ...params })
}

function requireCommit(history: HistoryResult, oid: string): CommitSummary {
  const commit = history.commits.find((candidate) => candidate.oid === oid)
  assert.ok(commit, `history lists commit ${oid}`)
  return commit
}

test.beforeAll(async () => {
  const current = await startDsh()
  dsh = current
  await waitForPlugin(current)
  const ops = await createGitRepo({ name: 'repository-ops' })
  repos.push(ops)
  opsRoot = await realpath(ops.dir)
  rootOid = await ops.head()

  await ops.writeFile('keep.txt', 'keep content\nline two\n')
  await ops.writeFile('doomed.txt', 'bye\n')
  await ops.writeFile('stash-me.txt', 'stash base\n')
  await ops.writeFile('src/alpha.txt', 'one\n')
  await ops.stage()
  baseOid = await ops.commit('base commit')

  await ops.git('mv', 'keep.txt', 'renamed.txt')
  await ops.git('rm', '-q', 'doomed.txt')
  await ops.writeFile('src/alpha.txt', 'one\ntwo\n')
  await ops.writeFile('src/new.txt', 'new\n')
  await ops.stage()
  await ops.git('commit', '-q', '-m', 'rename and tweak', '-m', 'body line one\nbody line two')
  secondOid = await ops.head()

  await ops.git('mv', 'renamed.txt', 'moved.txt')
  pureRenameOid = await ops.commit('pure rename')

  const bare = await mkdtemp(join(tmpdir(), 'dsh-git-bare-'))
  tempRoots.push(bare)
  await runGit(bare, 'init', '--bare', '-q', '-b', 'main')
  await ops.git('remote', 'add', 'origin', bare)
  await ops.git('branch', 'release', baseOid)
  await ops.git('tag', 'v1', baseOid)
  await ops.git('tag', '-a', 'v2', '-m', 'release two', secondOid)
  await ops.git('checkout', '-q', 'release')
  await ops.writeFile('release.txt', 'release\n')
  await ops.stage('release.txt')
  releaseOid = await ops.commit('release work')
  await ops.git('checkout', '-q', 'main')
  await ops.git('push', '-q', 'origin', 'main', 'release')
  await ops.git('branch', '--set-upstream-to=origin/main', 'main')
  await ops.git('branch', 'local-only', baseOid)
  await ops.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  await ops.git('config', 'branch.main.vscode-merge-base', 'origin/release')
  await ops.git('remote', 'add', 'secret', secretUrl)
  await ops.writeFile('local.txt', 'local ahead\n')
  await ops.stage('local.txt')
  localAheadOid = await ops.commit('local ahead commit')

  await ops.writeFile('stash-me.txt', 'stash change\n')
  await ops.git('stash', 'push', '-q', '-m', 'wip stash', '--', 'stash-me.txt')
  await ops.writeFile('src/alpha.txt', 'one\ntwo\nthree\n')
  await ops.writeFile('staged.txt', 'staged line\n')
  await ops.stage('staged.txt')
  await ops.git('mv', 'src/new.txt', 'src/renamed-new.txt')
  await ops.writeFile('untracked file.txt', 'untracked line\n')

  const opened = await openWorkspaceSession(current, ops.dir)
  opsSession = opened.sessionId
  opsRepoId = containingRepository(await discoverRepositories(current, opsSession)).repoId
})

test.afterAll(async () => {
  await cleanupDshTest(dsh, repos, tempRoots)
})

test('discovery reports nested repositories and respects the depth limit', async () => {
  const current = requireDsh()
  const root = await mkdtemp(join(tmpdir(), 'dsh-git-nested-'))
  tempRoots.push(root)

  const outer = join(root, 'outer')
  await initRepositoryAt(outer)
  const nested = join(outer, 'nested', 'child')
  await initRepositoryAt(nested)

  const plain = join(root, 'plain')
  await mkdir(plain, { recursive: true })
  await initRepositoryAt(join(plain, 'alpha'))
  await initRepositoryAt(join(plain, 'zeta'))
  const levels = Array.from(
    { length: MAX_DESCENDANT_DEPTH },
    (_value, index) => `level-${index + 1}`,
  )
  let chain = plain
  for (const level of levels) {
    chain = join(chain, level)
    await initRepositoryAt(chain)
  }
  await initRepositoryAt(join(chain, `level-${MAX_DESCENDANT_DEPTH + 1}`))
  await initRepositoryAt(join(plain, '.hidden-repo'))
  await initRepositoryAt(join(plain, 'node_modules', 'pkg'))

  const outerSession = await current.createSession({ cwd: outer })
  const outerResult = await discoverRepositories(current, outerSession)
  assert.equal(outerResult.sessionDirectory, await realpath(outer))
  assert.equal(outerResult.truncated, false)
  assert.deepEqual(
    outerResult.repositories.map((entry) => entry.relativePath),
    ['', 'nested/child'],
  )
  const outerEntry = outerResult.repositories[0]
  const nestedEntry = outerResult.repositories[1]
  assert.ok(outerEntry)
  assert.ok(nestedEntry)
  assert.equal(outerEntry.root, await realpath(outer))
  assert.equal(outerEntry.name, basename(outer))
  assert.equal(outerEntry.containsSession, true)
  assert.equal(outerEntry.kind, 'repository')
  assert.equal(nestedEntry.root, await realpath(nested))
  assert.equal(nestedEntry.name, basename(nested))
  assert.equal(nestedEntry.containsSession, false)
  assert.equal(nestedEntry.kind, 'repository')

  const plainSession = await current.createSession({ cwd: plain })
  const plainResult = await discoverRepositories(current, plainSession)
  assert.equal(plainResult.sessionDirectory, await realpath(plain))
  assert.equal(plainResult.truncated, false)
  const expectedPaths = [
    'alpha',
    ...levels.map((_level, index) => levels.slice(0, index + 1).join('/')),
    'zeta',
  ].sort()
  assert.deepEqual(
    plainResult.repositories.map((entry) => entry.relativePath),
    expectedPaths,
    'nested repositories are sorted by relative path; depth past the limit, hidden and node_modules trees are skipped',
  )
  for (const entry of plainResult.repositories) {
    assert.equal(entry.containsSession, false)
    assert.equal(entry.kind, 'repository')
    assert.equal(entry.root, await realpath(join(plain, entry.relativePath)))
    assert.equal(entry.name, basename(entry.root))
  }
})

test('discovery caps the repository list and marks it truncated', async () => {
  const current = requireDsh()
  const sessionDirectory = await mkdtemp(join(tmpdir(), 'dsh-git-many-'))
  tempRoots.push(sessionDirectory)
  for (let index = 0; index <= MAX_REPOSITORIES; index += 1) {
    const name = `repo-${String(index).padStart(3, '0')}`
    await initRepositoryAt(join(sessionDirectory, name))
  }
  const sessionId = await current.createSession({ cwd: sessionDirectory })
  const result = await discoverRepositories(current, sessionId)
  assert.equal(result.sessionDirectory, await realpath(sessionDirectory))
  assert.equal(result.repositories.length, MAX_REPOSITORIES)
  assert.equal(result.truncated, true)
  assert.equal(new Set(result.repositories.map((entry) => entry.root)).size, MAX_REPOSITORIES)
  assert.deepEqual(
    result.repositories.map((entry) => entry.relativePath),
    Array.from(
      { length: MAX_REPOSITORIES },
      (_value, index) => `repo-${String(index).padStart(3, '0')}`,
    ),
  )
  for (const entry of result.repositories) {
    assert.equal(entry.containsSession, false)
    assert.equal(entry.kind, 'repository')
    assert.equal(entry.name, basename(entry.root))
  }
})

test('status reports tracked, staged, untracked, renamed and conflicted changes', async () => {
  const current = requireDsh()
  const result = await current.rpc<StatusResult>('status', {
    sessionId: opsSession,
    repoId: opsRepoId,
  })
  assert.equal(result.status, 200)
  assert.ok(result.body.ok)
  const status = result.body.value
  assert.equal(status.repo.root, opsRoot)
  assert.equal(status.repo.cwd, opsRoot)
  assert.equal(status.repo.branch, 'main')
  assert.equal(status.repo.detached, false)
  assert.equal(status.repo.unborn, false)
  assert.equal(status.repo.upstream, 'origin/main')
  assert.equal(status.repo.ahead, 1)
  assert.equal(status.repo.behind, 0)
  assert.equal(status.repo.headOid, localAheadOid)
  assert.equal(status.repo.state, 'idle')
  assert.equal(status.untrackedCollapsed, false)

  const byPath = new Map(status.files.map((entry) => [entry.path, entry]))
  assert.equal(status.files.length, 4)
  const modified = byPath.get('src/alpha.txt')
  assert.ok(modified)
  assert.equal(modified.kind, 'ordinary')
  assert.equal(modified.x, '.')
  assert.equal(modified.y, 'M')
  assert.equal(modified.conflict, false)
  assert.equal(modified.untracked, false)

  const staged = byPath.get('staged.txt')
  assert.ok(staged)
  assert.equal(staged.kind, 'ordinary')
  assert.equal(staged.x, 'A')
  assert.equal(staged.y, '.')
  assert.equal(staged.conflict, false)
  assert.equal(staged.untracked, false)

  const renamed = byPath.get('src/renamed-new.txt')
  assert.ok(renamed)
  assert.equal(renamed.kind, 'renamed')
  assert.equal(renamed.x, 'R')
  assert.equal(renamed.y, '.')
  assert.equal(renamed.origPath, 'src/new.txt')
  assert.equal(renamed.conflict, false)
  assert.equal(renamed.untracked, false)

  const untracked = byPath.get('untracked file.txt')
  assert.ok(untracked)
  assert.equal(untracked.kind, 'untracked')
  assert.equal(untracked.x, '?')
  assert.equal(untracked.y, '?')
  assert.equal(untracked.untracked, true)
  assert.equal(untracked.conflict, false)
  assert.equal(untracked.origPath, undefined)

  const conflictRepo = await createGitRepo({ name: 'conflict-status' })
  repos.push(conflictRepo)
  await conflictRepo.writeFile('src/conflicted.txt', 'base\n')
  await conflictRepo.stage()
  await conflictRepo.commit('base version')
  await conflictRepo.git('checkout', '-q', '-b', 'feature')
  await conflictRepo.writeFile('src/conflicted.txt', 'feature version\n')
  await conflictRepo.stage()
  await conflictRepo.commit('feature version')
  await conflictRepo.git('checkout', '-q', 'main')
  await conflictRepo.writeFile('src/conflicted.txt', 'main version\n')
  await conflictRepo.stage()
  await conflictRepo.commit('main version')
  let mergeFailed = false
  try {
    await conflictRepo.git('merge', 'feature')
  } catch {
    mergeFailed = true
  }
  assert.equal(mergeFailed, true, 'the fixture merge conflicts')
  await conflictRepo.writeFile('untracked-conflict.txt', 'pending\n')

  const conflictSession = await current.createSession({ cwd: conflictRepo.dir })
  const conflictRepoId = containingRepository(
    await discoverRepositories(current, conflictSession),
  ).repoId
  const conflictResult = await current.rpc<StatusResult>('status', {
    sessionId: conflictSession,
    repoId: conflictRepoId,
  })
  assert.equal(conflictResult.status, 200)
  assert.ok(conflictResult.body.ok)
  const conflictStatus = conflictResult.body.value
  assert.equal(conflictStatus.repo.state, 'merge')
  const conflicted = conflictStatus.files.find((entry) => entry.path === 'src/conflicted.txt')
  assert.ok(conflicted)
  assert.equal(conflicted.kind, 'unmerged')
  assert.equal(conflicted.conflict, true)
  assert.equal(conflicted.untracked, false)
  assert.equal(conflicted.x, 'U')
  assert.equal(conflicted.y, 'U')
  assert.ok(
    conflictStatus.files.some(
      (entry) => entry.path === 'untracked-conflict.txt' && entry.untracked,
    ),
  )
})

test('history reports decorations, graph references and topological parent order', async () => {
  const history = await callRepository<HistoryResult>('history')
  assert.equal(history.hasMore, false)
  assert.equal(history.truncated, false)
  assert.equal(history.limit, MAX_HISTORY_COMMITS)
  assert.equal(history.commits.length, 6)

  const ahead = requireCommit(history, localAheadOid)
  assert.equal(ahead.subject, 'local ahead commit')
  assert.equal(ahead.refs, 'HEAD -> refs/heads/main')
  assert.deepEqual(ahead.parents, [pureRenameOid])
  assert.equal(ahead.author, 'DSH Test')
  assert.ok(Number.isInteger(ahead.authoredAt) && ahead.authoredAt > 0)
  assert.ok(ahead.oid.startsWith(ahead.shortOid))

  const pure = requireCommit(history, pureRenameOid)
  assert.equal(pure.subject, 'pure rename')
  const pureDecorations = pure.refs.split(', ')
  assert.ok(pureDecorations.includes('refs/remotes/origin/main'))
  assert.ok(pureDecorations.includes('refs/remotes/origin/HEAD'))
  assert.deepEqual(pure.parents, [secondOid])

  const second = requireCommit(history, secondOid)
  assert.equal(second.subject, 'rename and tweak')
  assert.ok(second.refs.includes('tag: refs/tags/v2'))
  assert.deepEqual(second.parents, [baseOid])

  const release = requireCommit(history, releaseOid)
  assert.equal(release.subject, 'release work')
  assert.ok(release.refs.includes('refs/heads/release'))
  assert.ok(release.refs.includes('refs/remotes/origin/release'))
  assert.deepEqual(release.parents, [baseOid])

  const base = requireCommit(history, baseOid)
  assert.equal(base.subject, 'base commit')
  assert.ok(base.refs.includes('tag: refs/tags/v1'))
  assert.ok(base.refs.includes('refs/heads/local-only'))
  assert.deepEqual(base.parents, [rootOid])

  const root = requireCommit(history, rootOid)
  assert.equal(root.subject, 'initial commit')
  assert.deepEqual(root.parents, [])

  const position = new Map(history.commits.map((commit, index) => [commit.oid, index] as const))
  for (const commit of history.commits) {
    const childIndex = position.get(commit.oid)
    assert.ok(childIndex !== undefined)
    for (const parent of commit.parents) {
      const parentIndex = position.get(parent)
      if (parentIndex !== undefined) {
        assert.ok(parentIndex > childIndex, `${parent} is listed after its child`)
      }
    }
  }

  const references = await callRepository<GraphReferences>('references')
  assert.deepEqual(references, {
    current: { id: 'refs/heads/main', name: 'main', revision: localAheadOid },
    remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: pureRenameOid },
    base: { id: 'refs/remotes/origin/release', name: 'origin/release', revision: releaseOid },
  })
  assert.deepEqual(history.references, references)
})

test('history follows a real merge topology in topological order', async () => {
  const current = requireDsh()
  const mergeRepo = await createGitRepo({ name: 'merge-topology' })
  repos.push(mergeRepo)
  const root = await mergeRepo.head()
  await mergeRepo.writeFile('main-one.txt', 'main one\n')
  await mergeRepo.stage()
  const mainOne = await mergeRepo.commit('main one')
  await mergeRepo.git('checkout', '-q', '-b', 'feature')
  await mergeRepo.writeFile('feature.txt', 'feature\n')
  await mergeRepo.stage()
  const feature = await mergeRepo.commit('feature work')
  await mergeRepo.git('checkout', '-q', 'main')
  await mergeRepo.writeFile('main-two.txt', 'main two\n')
  await mergeRepo.stage()
  const mainTwo = await mergeRepo.commit('main two')
  await mergeRepo.git('merge', '-q', '--no-ff', 'feature', '-m', 'merge feature')
  const merge = await mergeRepo.head()

  const sessionId = await current.createSession({ cwd: mergeRepo.dir })
  const repoId = containingRepository(await discoverRepositories(current, sessionId)).repoId
  const history = await current.rpcValue<HistoryResult>('history', { sessionId, repoId })
  assert.equal(history.commits.length, 5)
  assert.equal(history.hasMore, false)
  assert.equal(history.truncated, false)
  assert.equal(history.limit, MAX_HISTORY_COMMITS)

  const mergeCommit = requireCommit(history, merge)
  assert.equal(mergeCommit.subject, 'merge feature')
  assert.deepEqual(mergeCommit.parents, [mainTwo, feature])
  assert.equal(mergeCommit.refs, 'HEAD -> refs/heads/main')
  const featureCommit = requireCommit(history, feature)
  assert.deepEqual(featureCommit.parents, [mainOne])
  assert.equal(featureCommit.refs, 'refs/heads/feature')
  assert.deepEqual(requireCommit(history, mainTwo).parents, [mainOne])
  assert.deepEqual(requireCommit(history, mainOne).parents, [root])
  assert.deepEqual(requireCommit(history, root).parents, [])

  const position = new Map(history.commits.map((commit, index) => [commit.oid, index] as const))
  for (const commit of history.commits) {
    const childIndex = position.get(commit.oid)
    assert.ok(childIndex !== undefined)
    for (const parent of commit.parents) {
      const parentIndex = position.get(parent)
      assert.ok(parentIndex !== undefined)
      assert.ok(parentIndex > childIndex, `${parent} is listed after its child`)
    }
  }
  assert.deepEqual(history.references, {
    current: { id: 'refs/heads/main', name: 'main', revision: merge },
    remote: null,
    base: null,
  })
})

test('history enforces paging, the total commit bound and offset validation', async () => {
  const current = requireDsh()
  const bulk = await createBulkHistoryRepository(MAX_HISTORY_COMMITS + 1)
  tempRoots.push(bulk)
  const sessionId = await current.createSession({ cwd: bulk })
  const repoId = containingRepository(await discoverRepositories(current, sessionId)).repoId
  const historyAt = (offset?: number): Promise<HistoryResult> =>
    current.rpcValue<HistoryResult>('history', {
      sessionId,
      repoId,
      ...(offset === undefined ? {} : { offset }),
    })

  const first = await historyAt()
  assert.equal(first.limit, MAX_HISTORY_COMMITS)
  assert.equal(first.hasMore, true)
  assert.equal(first.truncated, false)
  assert.equal(first.commits.length, MAX_GRAPH_COMMITS)
  const firstHead = first.commits[0]
  const firstTail = first.commits.at(-1)
  assert.ok(firstHead)
  assert.ok(firstTail)
  assert.equal(firstHead.subject, `commit ${MAX_HISTORY_COMMITS}`)
  assert.equal(firstTail.subject, `commit ${MAX_HISTORY_COMMITS - MAX_GRAPH_COMMITS + 1}`)
  for (let index = 0; index < first.commits.length - 1; index += 1) {
    const child = first.commits[index]
    const parent = first.commits[index + 1]
    assert.ok(child)
    assert.ok(parent)
    assert.deepEqual(child.parents, [parent.oid])
  }

  const second = await historyAt(MAX_GRAPH_COMMITS)
  assert.equal(second.hasMore, true)
  assert.equal(second.truncated, false)
  assert.equal(second.commits.length, MAX_GRAPH_COMMITS)
  const secondHead = second.commits[0]
  assert.ok(secondHead)
  assert.equal(secondHead.subject, `commit ${MAX_HISTORY_COMMITS - MAX_GRAPH_COMMITS}`)
  assert.deepEqual(firstTail.parents, [secondHead.oid], 'the next page continues the chain')

  const lastOffset = MAX_HISTORY_COMMITS - MAX_GRAPH_COMMITS
  const finalPage = await historyAt(lastOffset)
  assert.equal(finalPage.limit, MAX_HISTORY_COMMITS)
  assert.equal(finalPage.hasMore, false)
  assert.equal(finalPage.truncated, true)
  assert.equal(finalPage.commits.length, MAX_GRAPH_COMMITS)
  const finalHead = finalPage.commits[0]
  const finalTail = finalPage.commits.at(-1)
  assert.ok(finalHead)
  assert.ok(finalTail)
  assert.equal(finalHead.subject, 'commit 60')
  assert.equal(finalTail.subject, 'commit 1')
  const oldest = (await runGit(bulk, 'rev-parse', `HEAD~${MAX_HISTORY_COMMITS}`)).trim()
  assert.deepEqual(finalTail.parents, [oldest], 'commit 0 is reachable but beyond the bound')

  for (const offset of [MAX_HISTORY_COMMITS, MAX_HISTORY_COMMITS + 99]) {
    const beyond = await historyAt(offset)
    assert.equal(beyond.limit, MAX_HISTORY_COMMITS)
    assert.equal(beyond.hasMore, false)
    assert.equal(beyond.truncated, true)
    assert.deepEqual(beyond.commits, [], `offset ${offset} returns no commits`)
  }

  for (const offset of [-1, 1.5, '60']) {
    const refused = await current.rpc('history', { sessionId, repoId, offset })
    assert.equal(refused.status, 400, `offset ${String(offset)}`)
    assert.equal(refused.body.ok, false)
    if (refused.body.ok) assert.fail('an invalid history offset was accepted')
    assert.equal(refused.body.error.code, 'bad-request')
  }
})

test('branches, remote-tracking branches, remotes and tags report real repository state', async () => {
  const branches = await callRepository<BranchesResult>('branches')
  assert.deepEqual(branches.branches, [
    { name: 'local-only', current: false },
    { name: 'main', current: true },
    { name: 'release', current: false },
  ])
  assert.deepEqual(branches.remoteBranches, [
    { name: 'origin/main', remote: 'origin', branch: 'main' },
    { name: 'origin/release', remote: 'origin', branch: 'release' },
  ])

  const remotes = await callRepository<RemotesResult>('remotes')
  assert.deepEqual(remotes.remotes, [
    { name: 'origin', fetchUrl: '<path>', pushUrl: '<path>' },
    {
      name: 'secret',
      fetchUrl: 'https://***@example.invalid/repo.git?keep=1',
      pushUrl: 'https://***@example.invalid/repo.git?keep=1',
    },
  ])
  const storedSecret = (await runGit(opsRoot, 'config', '--get', 'remote.secret.url')).trim()
  assert.equal(storedSecret, secretUrl, 'the stored remote URL keeps its real credentials')

  const tags = await callRepository<TagsResult>('tags')
  assert.deepEqual(tags.tags, ['v1', 'v2'])

  const stashes = await callRepository<StashesResult>('stashes')
  assert.equal(stashes.stashes.length, 1)
  const stash = stashes.stashes[0]
  assert.ok(stash)
  assert.equal(stash.ref, 'stash@{0}')
  assert.match(stash.oid, /^[0-9a-f]{40}$/)
  assert.equal(stash.author, 'DSH Test')
  assert.ok(Number.isInteger(stash.authoredAt) && stash.authoredAt > 0)
  assert.equal(stash.message, 'On main: wip stash')
})

test('commit-details report metadata, body, rename sources and first-parent files', async () => {
  const changed = await callRepository<CommitDetails>('commit-details', { oid: secondOid })
  assert.equal(changed.commit.oid, secondOid)
  assert.ok(secondOid.startsWith(changed.commit.shortOid))
  assert.ok(changed.commit.shortOid.length >= 7)
  assert.equal(changed.commit.author, 'DSH Test')
  assert.ok(Number.isInteger(changed.commit.authoredAt) && changed.commit.authoredAt > 0)
  assert.equal(changed.commit.subject, 'rename and tweak')
  assert.equal(changed.commit.body, 'body line one\nbody line two')
  assert.deepEqual(changed.commit.parents, [baseOid])
  assert.ok(changed.commit.refs.includes('tag: refs/tags/v2'))
  assert.equal(changed.truncated, false)
  assert.deepEqual(changed.files, [
    { path: 'doomed.txt', letter: 'D' },
    { path: 'renamed.txt', origPath: 'keep.txt', letter: 'R' },
    { path: 'src/alpha.txt', letter: 'M' },
    { path: 'src/new.txt', letter: 'A' },
  ])

  const root = await callRepository<CommitDetails>('commit-details', { oid: rootOid })
  assert.equal(root.commit.subject, 'initial commit')
  assert.equal(root.commit.body, '')
  assert.deepEqual(root.commit.parents, [])
  assert.equal(root.truncated, false)
  assert.deepEqual(root.files, [{ path: 'README.md', letter: 'A' }])

  const renamed = await callRepository<CommitDetails>('commit-details', {
    oid: pureRenameOid,
  })
  assert.deepEqual(renamed.files, [{ path: 'moved.txt', origPath: 'renamed.txt', letter: 'R' }])

  const missing = await requireDsh().rpc('commit-details', {
    sessionId: opsSession,
    repoId: opsRepoId,
    oid: 'f'.repeat(40),
  })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.ok, false)
  if (missing.body.ok) assert.fail('a missing commit resolved')
  assert.equal(missing.body.error.code, 'unknown-commit')

  for (const oid of ['HEAD', secondOid.slice(0, 7), secondOid.toUpperCase()]) {
    const refused = await requireDsh().rpc('commit-details', {
      sessionId: opsSession,
      repoId: opsRepoId,
      oid,
    })
    assert.equal(refused.status, 400, `invalid oid ${oid}`)
    assert.equal(refused.body.ok, false)
    if (refused.body.ok) assert.fail('an invalid commit identity was accepted')
    assert.equal(refused.body.error.code, 'bad-request')
  }
})

test('diff compares the working tree, staged changes, untracked files and commits', async () => {
  const unstaged = await callRepository<DiffResult>('diff', {
    path: 'src/alpha.txt',
    staged: false,
  })
  assert.equal('commit' in unstaged, false)
  if ('commit' in unstaged) assert.fail('a working-tree diff has no commit')
  assert.equal(unstaged.path, 'src/alpha.txt')
  assert.equal(unstaged.staged, false)
  assert.equal(unstaged.untracked, false)
  assert.equal(unstaged.binary, false)
  assert.equal(unstaged.truncated, false)
  assert.equal(unstaged.additions, 1)
  assert.equal(unstaged.deletions, 0)
  assert.equal(unstaged.hunks.length, 1)
  assert.ok(unstaged.hunks[0]?.lines.some((line) => line.t === '+' && line.text === 'three'))

  const staged = await callRepository<DiffResult>('diff', {
    path: 'staged.txt',
    staged: true,
  })
  assert.equal('commit' in staged, false)
  if ('commit' in staged) assert.fail('a working-tree diff has no commit')
  assert.equal(staged.staged, true)
  assert.equal(staged.untracked, false)
  assert.equal(staged.additions, 1)
  assert.equal(staged.deletions, 0)
  assert.equal(staged.hunks.length, 1)
  assert.deepEqual(staged.hunks[0]?.lines, [{ t: '+', text: 'staged line' }])

  const untracked = await callRepository<DiffResult>('diff', {
    path: 'untracked file.txt',
    untracked: true,
  })
  assert.equal('commit' in untracked, false)
  if ('commit' in untracked) assert.fail('a working-tree diff has no commit')
  assert.equal(untracked.untracked, true)
  assert.equal(untracked.staged, false)
  assert.equal(untracked.additions, 1)
  assert.equal(untracked.deletions, 0)
  assert.deepEqual(untracked.hunks[0]?.lines, [{ t: '+', text: 'untracked line', newLine: 1 }])

  const rename = await callRepository<DiffResult>('diff', {
    path: 'moved.txt',
    commit: pureRenameOid,
    origPath: 'renamed.txt',
  })
  assert.equal('staged' in rename, false)
  if (!('commit' in rename)) assert.fail('a commit diff names its commit')
  assert.equal(rename.path, 'moved.txt')
  assert.equal(rename.commit, pureRenameOid)
  assert.equal(rename.binary, false)
  assert.equal(rename.truncated, false)
  assert.equal(rename.renameFrom, 'renamed.txt')
  assert.equal(rename.renameTo, 'moved.txt')
  assert.equal(rename.additions, 0)
  assert.equal(rename.deletions, 0)
  assert.deepEqual(rename.hunks, [])

  const modification = await callRepository<DiffResult>('diff', {
    path: 'src/alpha.txt',
    commit: secondOid,
  })
  assert.equal('staged' in modification, false)
  if (!('commit' in modification)) assert.fail('a commit diff names its commit')
  assert.equal(modification.commit, secondOid)
  assert.equal(modification.additions, 1)
  assert.equal(modification.deletions, 0)
  assert.ok(
    modification.hunks.some((hunk) =>
      hunk.lines.some((line) => line.t === '+' && line.text === 'two'),
    ),
  )

  const rootDiff = await callRepository<DiffResult>('diff', {
    path: 'README.md',
    commit: rootOid,
  })
  assert.equal('staged' in rootDiff, false)
  if (!('commit' in rootDiff)) assert.fail('a commit diff names its commit')
  assert.equal(rootDiff.commit, rootOid)
  assert.equal(rootDiff.additions, 1)
  assert.equal(rootDiff.deletions, 0)
  assert.equal(rootDiff.hunks.length, 1)
  assert.deepEqual(rootDiff.hunks[0]?.lines, [{ t: '+', text: '# DSH test repository' }])
})
