/**
 * Real-DSH Host integration for repository watching.
 *
 * Each test starts from a real temporary repository, subscribes through the
 * guarded `watch`/`unwatch` RPCs, mutates the repository outside DSH and uses
 * bounded polling to assert the watch counters and the subsequent status,
 * history and reference reads.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@playwright/test'
import type {
  GraphReferences,
  HistoryResult,
  RepositoriesResult,
  StatusResult,
  WatchState,
} from '../../src/shared/git.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function createRepo(name: string, root?: string): Promise<GitRepo> {
  const repo = await createGitRepo({
    name,
    ...(root === undefined ? {} : { root }),
  })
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

async function ok<T>(
  op: string,
  sessionId: string,
  params: Record<string, unknown> = {},
  instance: DshTestInstance = requireDsh(),
): Promise<T> {
  return instance.rpcValue<T>(op, { sessionId, ...params })
}

async function watchState(
  sessionId: string,
  repoId: string,
  panel: string,
  instance?: DshTestInstance,
): Promise<WatchState> {
  return ok<WatchState>('watch', sessionId, { repoId, panel }, instance ?? requireDsh())
}

async function waitForWatch(
  sessionId: string,
  repoId: string,
  panel: string,
  predicate: (state: WatchState) => boolean,
  timeoutMs = 10_000,
): Promise<WatchState> {
  const deadline = Date.now() + timeoutMs
  let last: WatchState | undefined
  while (Date.now() < deadline) {
    const state = await watchState(sessionId, repoId, panel)
    last = state
    if (predicate(state)) return state
    await sleep(100)
  }
  assert.fail(
    `watch counters did not reach the expected state within ${timeoutMs}ms: ${JSON.stringify(last)}`,
  )
}

async function settledWatch(
  sessionId: string,
  repoId: string,
  panel: string,
  timeoutMs = 8_000,
): Promise<WatchState> {
  const deadline = Date.now() + timeoutMs
  let last: WatchState | undefined
  let stableSince = Date.now()
  while (Date.now() < deadline) {
    const state = await watchState(sessionId, repoId, panel)
    if (
      last !== undefined &&
      state.worktree === last.worktree &&
      state.references === last.references
    ) {
      if (Date.now() - stableSince >= 900) return state
    } else {
      last = state
      stableSince = Date.now()
    }
    await sleep(150)
  }
  assert.fail(`watch counters did not settle within ${timeoutMs}ms: ${JSON.stringify(last)}`)
}

async function repoIdFor(sessionId: string, root: string): Promise<string> {
  const listed = await ok<RepositoriesResult>('repositories', sessionId)
  const entry = listed.repositories.find((candidate) => candidate.root === root)
  assert.ok(entry, `repositories discovers ${root}`)
  return entry.repoId
}

async function openRepoSession(
  repo: GitRepo,
): Promise<{ sessionId: string; repoId: string; root: string }> {
  const instance = requireDsh()
  const workspaceId = await instance.createWorkspace(repo.dir)
  const sessionId = await instance.createSession({ workspaceId })
  const root = await realpath(repo.dir)
  return { sessionId, repoId: await repoIdFor(sessionId, root), root }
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

test('external edits, commits and branch switches advance watch and later reads see them', async () => {
  const repo = await createRepo('watch-external')
  await repo.git('checkout', '-q', '-b', 'feature')
  await repo.writeFile('feature.txt', 'feature\n')
  await repo.stage('feature.txt')
  const featureOid = await repo.commit('feature commit')
  await repo.git('checkout', '-q', 'main')
  const baseOid = await repo.head()
  assert.notEqual(featureOid, baseOid)
  const { sessionId, repoId } = await openRepoSession(repo)
  const panel = 'git-panel-watch-external'

  const initial = await watchState(sessionId, repoId, panel)
  assert.deepEqual(initial, { watching: true, worktree: 0, references: 0 })

  await repo.writeFile('README.md', '# DSH test repository\n\nexternal edit\n')
  await repo.stage('README.md')
  const externalOid = await repo.commit('external commit')
  const afterCommit = await waitForWatch(
    sessionId,
    repoId,
    panel,
    (state) => state.worktree > 0 && state.references > 0,
  )
  assert.ok(afterCommit.worktree >= 1)
  assert.ok(afterCommit.references >= 1)

  const status = await ok<StatusResult>('status', sessionId, { repoId })
  assert.equal(status.repo.headOid, externalOid)
  assert.equal(status.repo.branch, 'main')
  assert.deepEqual(status.files, [])
  const history = await ok<HistoryResult>('history', sessionId, { repoId })
  assert.equal(
    history.commits.some(
      (commit) => commit.oid === externalOid && commit.subject === 'external commit',
    ),
    true,
    'history includes the external commit',
  )
  assert.equal(
    history.commits.some((commit) => commit.oid === featureOid),
    true,
    'history includes the sibling branch commit',
  )
  const refs = await ok<GraphReferences>('references', sessionId, { repoId })
  assert.equal(refs.current?.id, 'refs/heads/main')
  assert.equal(refs.current?.revision, externalOid)

  const beforeSwitch = await settledWatch(sessionId, repoId, panel)
  await repo.git('checkout', '-q', 'feature')
  const afterSwitch = await waitForWatch(
    sessionId,
    repoId,
    panel,
    (state) => state.references > beforeSwitch.references && state.worktree > beforeSwitch.worktree,
  )
  assert.ok(afterSwitch.worktree > beforeSwitch.worktree)
  const switched = await ok<StatusResult>('status', sessionId, { repoId })
  assert.equal(switched.repo.branch, 'feature')
  assert.equal(switched.repo.headOid, featureOid)
  assert.deepEqual(switched.files, [])
  const switchedRefs = await ok<GraphReferences>('references', sessionId, { repoId })
  assert.equal(switchedRefs.current?.id, 'refs/heads/feature')
  assert.equal(switchedRefs.current?.revision, featureOid)

  const beforeEdit = await settledWatch(sessionId, repoId, panel)
  await repo.writeFile('feature.txt', 'feature\nchanged in terminal\n')
  const afterEdit = await waitForWatch(
    sessionId,
    repoId,
    panel,
    (state) => state.worktree > beforeEdit.worktree,
  )
  assert.ok(afterEdit.worktree > beforeEdit.worktree)
  const edited = await ok<StatusResult>('status', sessionId, { repoId })
  const row = edited.files.find((file) => file.path === 'feature.txt')
  assert.ok(row)
  assert.equal(row.x, '.')
  assert.equal(row.y, 'M')
  assert.equal(row.untracked, false)

  await ok('unwatch', sessionId, { panel, repoId })
})

test('unwatch releases watchers and ignores stale or wrong-panel releases', async () => {
  const repo = await createRepo('watch-release')
  const { sessionId, repoId } = await openRepoSession(repo)
  const panel = 'git-panel-watch-release'

  const initial = await watchState(sessionId, repoId, panel)
  assert.deepEqual(initial, { watching: true, worktree: 0, references: 0 })

  await repo.writeFile('one.txt', 'one\n')
  const first = await waitForWatch(sessionId, repoId, panel, (state) => state.worktree > 0)

  await ok('unwatch', sessionId, { panel, repoId: 'some-other-target' })
  await repo.writeFile('one.txt', 'one\ntwo\n')
  const second = await waitForWatch(
    sessionId,
    repoId,
    panel,
    (state) => state.worktree > first.worktree,
  )

  await ok('unwatch', sessionId, { panel: 'git-panel-other', repoId })
  await repo.writeFile('one.txt', 'one\ntwo\nthree\n')
  const third = await waitForWatch(
    sessionId,
    repoId,
    panel,
    (state) => state.worktree > second.worktree,
  )
  assert.ok(third.worktree > second.worktree)

  const released = await ok<{ ok: boolean }>('unwatch', sessionId, { panel, repoId })
  assert.deepEqual(released, { ok: true })
  await repo.writeFile('one.txt', 'one\ntwo\nthree\nfour\n')
  await sleep(1000)
  const fresh = await watchState(sessionId, repoId, panel)
  assert.deepEqual(
    fresh,
    { watching: true, worktree: 0, references: 0 },
    'a fresh subscription starts from zero after the release',
  )
  await repo.writeFile('two.txt', 'two\n')
  const observed = await waitForWatch(sessionId, repoId, panel, (state) => state.worktree > 0)
  assert.ok(observed.worktree >= 1)
  await ok('unwatch', sessionId, { panel, repoId })
})

test('subscriptions are scoped by Session and panel and the last release closes watchers', async () => {
  const repo = await createRepo('watch-sessions')
  const instance = requireDsh()
  const workspaceId = await instance.createWorkspace(repo.dir)
  const sessionA = await instance.createSession({ workspaceId })
  const sessionB = await instance.createSession({ workspaceId })
  assert.notEqual(sessionA, sessionB)
  const canonical = await realpath(repo.dir)
  const repoA = await repoIdFor(sessionA, canonical)
  const repoB = await repoIdFor(sessionB, canonical)
  assert.notEqual(repoA, repoB, 'repository identities are bound to their Session label')
  const panel = 'git-panel-shared'

  assert.deepEqual(await watchState(sessionA, repoA, panel), {
    watching: true,
    worktree: 0,
    references: 0,
  })
  assert.deepEqual(await watchState(sessionB, repoB, panel), {
    watching: true,
    worktree: 0,
    references: 0,
  })

  await repo.writeFile('shared.txt', 'one\n')
  const stateA1 = await waitForWatch(sessionA, repoA, panel, (state) => state.worktree > 0)
  const stateB1 = await waitForWatch(sessionB, repoB, panel, (state) => state.worktree > 0)
  assert.ok(stateA1.worktree >= 1)
  assert.ok(stateB1.worktree >= 1)

  // A repository identity issued for another Session cannot release session B.
  await ok('unwatch', sessionB, { panel, repoId: repoA })
  await repo.writeFile('shared.txt', 'one\ntwo\n')
  const stateB2 = await waitForWatch(
    sessionB,
    repoB,
    panel,
    (state) => state.worktree > stateB1.worktree,
  )
  assert.ok(stateB2.worktree > stateB1.worktree)

  await ok('unwatch', sessionA, { panel, repoId: repoA })
  await repo.writeFile('shared.txt', 'one\ntwo\nthree\n')
  const stateB3 = await waitForWatch(
    sessionB,
    repoB,
    panel,
    (state) => state.worktree > stateB2.worktree,
  )
  assert.ok(stateB3.worktree > stateB2.worktree)

  await ok('unwatch', sessionB, { panel, repoId: repoB })
  await repo.writeFile('shared.txt', 'one\ntwo\nthree\nfour\n')
  await sleep(1000)
  const fresh = await watchState(sessionA, repoA, panel)
  assert.deepEqual(fresh, { watching: true, worktree: 0, references: 0 })
  await ok('unwatch', sessionA, { panel, repoId: repoA })
})

test('switching targets replaces the subscription without a stale release removing it', async () => {
  const parent = await createTempDir('watch-parent')
  const repoA = await createRepo('watch-left', parent)
  const repoB = await createRepo('watch-right', parent)
  const instance = requireDsh()
  const workspaceId = await instance.createWorkspace(parent)
  const sessionId = await instance.createSession({ workspaceId })
  const rootA = await realpath(repoA.dir)
  const rootB = await realpath(repoB.dir)
  const repoIdA = await repoIdFor(sessionId, rootA)
  const repoIdB = await repoIdFor(sessionId, rootB)
  const panel = 'git-panel-switch'

  assert.deepEqual(await watchState(sessionId, repoIdA, panel), {
    watching: true,
    worktree: 0,
    references: 0,
  })
  await repoA.writeFile('a.txt', 'a\n')
  const stateA = await waitForWatch(sessionId, repoIdA, panel, (state) => state.worktree > 0)
  const poll1 = await watchState(sessionId, repoIdA, panel)
  const poll2 = await watchState(sessionId, repoIdA, panel)
  assert.equal(poll1.worktree, stateA.worktree)
  assert.equal(poll2.worktree, stateA.worktree)
  assert.equal(poll1.references, stateA.references)
  assert.equal(poll2.references, stateA.references)

  assert.deepEqual(await watchState(sessionId, repoIdB, panel), {
    watching: true,
    worktree: 0,
    references: 0,
  })
  await repoB.writeFile('b.txt', 'b\n')
  const stateB1 = await waitForWatch(sessionId, repoIdB, panel, (state) => state.worktree > 0)
  await ok('unwatch', sessionId, { panel, repoId: repoIdA })
  await repoB.writeFile('b.txt', 'b\nmore\n')
  const stateB2 = await waitForWatch(
    sessionId,
    repoIdB,
    panel,
    (state) => state.worktree > stateB1.worktree,
  )
  assert.ok(stateB2.worktree > stateB1.worktree)

  await repoA.writeFile('a.txt', 'a\nlate\n')
  await ok('unwatch', sessionId, { panel, repoId: repoIdB })
  await sleep(1000)
  const freshA = await watchState(sessionId, repoIdA, panel)
  assert.deepEqual(
    freshA,
    { watching: true, worktree: 0, references: 0 },
    'watchers for the previous target were released on switch',
  )
  await sleep(800)
  const quiet = await watchState(sessionId, repoIdA, panel)
  assert.deepEqual(quiet, { watching: true, worktree: 0, references: 0 })
  await ok('unwatch', sessionId, { panel, repoId: repoIdA })
})

test('stopping a DSH instance with an active watch leaves no process or run directory', async () => {
  const repo = await createRepo('watch-shutdown')
  const instance = await startDsh()
  try {
    const workspaceId = await instance.createWorkspace(repo.dir)
    const sessionId = await instance.createSession({ workspaceId })
    const root = await realpath(repo.dir)
    const listed = await ok<RepositoriesResult>('repositories', sessionId, {}, instance)
    const entry = listed.repositories.find((candidate) => candidate.root === root)
    assert.ok(entry)
    const state = await ok<WatchState>(
      'watch',
      sessionId,
      { repoId: entry.repoId, panel: 'git-panel-shutdown' },
      instance,
    )
    assert.equal(state.watching, true)

    await instance.stop()
    assert.equal(isProcessAlive(instance.pid), false, 'DSH process exited')
    if (process.env.DSH_TEST_KEEP !== '1') {
      assert.equal(existsSync(instance.runDir), false, 'DSH run directory removed')
    }
  } finally {
    await instance.stop()
  }
})
