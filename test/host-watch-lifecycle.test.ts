/**
 * Watch-registry lifecycle: disposal, pending metadata discovery, and per-panel
 * races. The registry watches a resolved repository root directly; these tests
 * replace Git-directory discovery and the watcher factory with deterministic
 * deferred handles, so no test waits for a real timer or Git.
 */
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { GitDirectories } from '../src/host/git/exec.ts'
import { clearOutput, readOutput, resetOutput, runWithOutputSession } from '../src/host/output.ts'
import {
  createRepositoryWatchRegistry,
  type WatcherHandle,
  type WatchRegistryDeps,
} from '../src/host/watch/registry.ts'

const IDLE = { watching: false, worktree: 0, references: 0 }
/** Synthetic roots that path joins keep on the running platform's separator. */
const ROOT_REPO = resolve('/repo')
const ROOT_A = resolve('/a')
const ROOT_B = resolve('/b')
const ROOT_SECRET = resolve('/secret/repo')

/** Build the work-tree and shared Git directories of a fake repository root. */
function gitDirs(root: string): GitDirectories {
  const gitDir = join(root, '.git')
  return { gitDir, commonDir: gitDir }
}

interface Deferred<T> {
  readonly promise: Promise<T>
  resolve(value: T): void
}

/**
 * Build a promise that the test settles explicitly.
 * @returns the promise and its resolver.
 */
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

/**
 * Build a watcher factory that records openings and closings.
 * @param opened - paths passed to the factory.
 * @param closed - paths whose watcher was closed.
 * @returns a structural fake for the real watcher factory.
 */
function fakeWatchFactory(
  opened: string[],
  closed: string[] = [],
): NonNullable<WatchRegistryDeps['watch']> {
  return (path) => {
    opened.push(path)
    const handle: WatcherHandle = {
      close: () => {
        closed.push(path)
      },
      on: () => undefined,
    }
    return handle
  }
}

test('dispose during repository discovery is permanent', async (t) => {
  const gitDirectory = deferred<GitDirectories | null>()
  const opened: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: () => gitDirectory.promise,
      watch: fakeWatchFactory(opened),
    },
  )
  t.after(() => registry.dispose())

  const pending = registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo')
  registry.dispose()
  gitDirectory.resolve(gitDirs(ROOT_REPO))

  assert.deepEqual(await pending, IDLE)
  assert.deepEqual(opened, [])
  assert.deepEqual(await registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo'), IDLE)
  assert.deepEqual(opened, [])
})

test('dispose during Git-directory discovery opens no watcher', async (t) => {
  const gitDirectory = deferred<GitDirectories | null>()
  let startedReading!: () => void
  const reading = new Promise<void>((resolve) => {
    startedReading = resolve
  })
  const opened: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: () => {
        startedReading()
        return gitDirectory.promise
      },
      watch: fakeWatchFactory(opened),
    },
  )
  t.after(() => registry.dispose())

  const pending = registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo')
  await reading
  registry.dispose()
  gitDirectory.resolve(gitDirs(ROOT_REPO))

  assert.deepEqual(await pending, IDLE)
  assert.deepEqual(opened, [])
})

test('unwatch before a pending watch settles cancels it', async (t) => {
  const gitDirectory = deferred<GitDirectories | null>()
  let calls = 0
  const opened: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async (root) => {
        calls += 1
        if (calls === 1) return gitDirectory.promise
        return gitDirs(root)
      },
      watch: fakeWatchFactory(opened),
    },
  )
  t.after(() => registry.dispose())

  const pending = registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo')
  registry.unwatch('session-1', 'panel', ROOT_REPO)
  gitDirectory.resolve(gitDirs(ROOT_REPO))

  assert.deepEqual(await pending, IDLE)
  assert.deepEqual(opened, [])

  // A later watch is a new intent and may subscribe normally.
  assert.equal((await registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo')).watching, true)
  assert.equal(opened.length, 3)
})

test('an obsolete pending watch never detaches a newer subscription', async (t) => {
  const roots = new Map<string, Deferred<GitDirectories | null>>([
    [ROOT_A, deferred()],
    [ROOT_B, deferred()],
  ])
  let discoveries = 0
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: (root) => {
        discoveries += 1
        return roots.get(root)?.promise ?? Promise.resolve(null)
      },
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())

  const older = registry.watch(ROOT_A, 'panel', 'session-1', '/a')
  const newer = registry.watch(ROOT_B, 'panel', 'session-1', '/b')

  roots.get(ROOT_B)?.resolve(gitDirs(ROOT_B))
  assert.equal((await newer).watching, true)
  const openedForNewer = opened.length

  roots.get(ROOT_A)?.resolve(gitDirs(ROOT_A))
  assert.deepEqual(await older, IDLE)
  assert.equal(opened.length, openedForNewer)

  const beforePoll = discoveries
  assert.equal((await registry.watch(ROOT_B, 'panel', 'session-1', '/b')).watching, true)
  assert.equal(discoveries, beforePoll)
  assert.equal(opened.length, openedForNewer)
  assert.deepEqual(closed, [])
})

test('a same-root poll supersedes a pending move without reopening', async (t) => {
  const rootB = deferred<GitDirectories | null>()
  let discoveries = 0
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: (root) => {
        discoveries += 1
        return root === ROOT_B ? rootB.promise : Promise.resolve(gitDirs(root))
      },
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())

  assert.equal((await registry.watch(ROOT_A, 'panel', 'session-1', '/a')).watching, true)
  const openedForA = opened.length

  const moving = registry.watch(ROOT_B, 'panel', 'session-1', '/b')
  assert.equal((await registry.watch(ROOT_A, 'panel', 'session-1', '/a')).watching, true)
  assert.equal(opened.length, openedForA)

  rootB.resolve(gitDirs(ROOT_B))
  assert.deepEqual(await moving, IDLE)
  assert.equal(opened.length, openedForA)
  assert.deepEqual(closed, [])
  assert.equal(discoveries, 2)
})

test('dispose is idempotent and watch stays idle', async (t) => {
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async (root) => gitDirs(root),
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())

  assert.equal((await registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo')).watching, true)
  const openedCount = opened.length

  registry.dispose()
  registry.dispose()
  registry.unwatch('session-1', 'panel', ROOT_REPO)

  assert.deepEqual(await registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo'), IDLE)
  assert.equal(opened.length, openedCount)
  assert.equal(closed.length, openedCount)
})

test('a watcher that cannot start records why live updates fell back', async (t) => {
  resetOutput()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirs(ROOT_REPO),
      watch: () => {
        throw new Error(`EMFILE: too many open files, watch '${ROOT_REPO}'`)
      },
    },
  )
  t.after(() => registry.dispose())

  const state = await runWithOutputSession('session-1', () =>
    registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo'),
  )
  assert.deepEqual(state, IDLE)
  const lines = readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  assert.ok(
    lines.some(
      (line) =>
        line.startsWith('Could not watch working tree:') &&
        line.includes('EMFILE') &&
        !line.includes(ROOT_REPO),
    ),
    'the failed watcher is named with its reason and no absolute path',
  )
  assert.ok(
    lines.every((line) => !line.includes(ROOT_REPO)),
    'watch setup logs hide the repository path',
  )
})

test('a watcher error is recorded before the repository closes', async (t) => {
  resetOutput()
  const listeners: Array<(error: unknown) => void> = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirs(ROOT_REPO),
      watch: () => ({
        close: () => undefined,
        on: (_event, listener) => {
          listeners.push(listener)
        },
      }),
    },
  )
  t.after(() => registry.dispose())

  const state = await runWithOutputSession('session-1', () =>
    registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo'),
  )
  assert.equal(state.watching, true)
  assert.equal(listeners.length, 3)
  listeners[0]?.(Object.assign(new Error('watcher died'), { code: 'EPERM' }))
  // The error arrives outside the request's output scope, so it lands in the
  // plugin channel instead of the Session's Git channel.
  const lines = readOutput('session-1', 'plugin', 0).entries.map((entry) => entry.message)
  assert.ok(
    lines.some((line) => line === 'Repository watcher failed (working tree): EPERM: watcher died'),
    'the emitted error is recorded with a path-free watcher name',
  )
  assert.ok(
    lines.every((line) => !line.includes(ROOT_REPO)),
    'the watcher error hides the repository path',
  )
})

test('a watcher error is bound only to subscribed Sessions and redacts paths', async (t) => {
  resetOutput()
  const listeners: Array<(error: unknown) => void> = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirs(ROOT_SECRET),
      watch: () => ({
        close: () => undefined,
        on: (_event, listener) => {
          listeners.push(listener)
        },
      }),
    },
  )
  t.after(() => registry.dispose())

  assert.equal((await registry.watch(ROOT_SECRET, 'panel-a', 'session-1', 'repo-1')).watching, true)
  assert.equal((await registry.watch(ROOT_SECRET, 'panel-b', 'session-2', 'repo-2')).watching, true)
  assert.equal(listeners.length, 3, 'both Sessions share the repository watchers')

  listeners[0]?.(
    Object.assign(new Error(`ENOENT: no such file or directory, watch '${ROOT_SECRET}'`), {
      code: 'ENOENT',
    }),
  )

  const first = readOutput('session-1', 'plugin', 0).entries
  const second = readOutput('session-2', 'plugin', 0).entries
  assert.equal(first.length, 1, 'the owning Session reads its own watcher row')
  assert.equal(second.length, 1, 'the other subscribed Session reads its own copy')
  assert.equal(
    first[0]?.message,
    "Repository watcher failed (working tree): ENOENT: no such file or directory, watch '<path>'",
  )
  assert.ok(!first[0]?.message.includes(ROOT_SECRET), 'the watcher row hides the repository path')
  assert.ok(!second[0]?.message.includes(ROOT_SECRET), 'no Session receives the path')
  assert.deepEqual(
    readOutput('session-3', 'plugin', 0).entries,
    [],
    'a Session outside the subscription sees nothing',
  )

  clearOutput('session-1', 'plugin')
  assert.deepEqual(readOutput('session-1', 'plugin', 0).entries, [])
  assert.equal(
    readOutput('session-2', 'plugin', 0).entries.length,
    1,
    'clearing one Session leaves the other Session watcher row intact',
  )
})

test('an unreadable Git directory records the fallback', async (t) => {
  resetOutput()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => null,
      watch: fakeWatchFactory([]),
    },
  )
  t.after(() => registry.dispose())

  const state = await runWithOutputSession('session-1', () =>
    registry.watch(ROOT_REPO, 'panel', 'session-1', '/repo'),
  )
  assert.deepEqual(state, IDLE)
  const lines = readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  assert.ok(
    lines.some(
      (line) =>
        line ===
        'Git metadata directory could not be read for the repository; live updates fall back to the periodic check',
    ),
    'the missing metadata directory is recorded',
  )
  assert.ok(
    lines.every((line) => !line.includes(ROOT_REPO)),
    'the fallback warning hides the repository path',
  )
})

test('the same panel id in two Sessions keeps independent subscriptions', async (t) => {
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async (root) => gitDirs(root),
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())
  const panel = 'git-panel-shared'

  assert.equal((await registry.watch(ROOT_REPO, panel, 'session-1', 'repo-1')).watching, true)
  assert.equal(opened.length, 3)
  assert.equal((await registry.watch(ROOT_REPO, panel, 'session-2', 'repo-2')).watching, true)
  assert.equal(opened.length, 3, 'the Sessions share one repository watcher')

  // Another Session and a mismatched target are no-ops.
  registry.unwatch('session-3', panel, 'repo-1')
  registry.unwatch('session-2', panel, 'repo-1')
  assert.equal(closed.length, 0)
  assert.equal((await registry.watch(ROOT_REPO, panel, 'session-1', 'repo-1')).watching, true)

  // Releasing one Session's subscription leaves the other Session watched.
  registry.unwatch('session-2', panel, 'repo-2')
  assert.equal(closed.length, 0)
  assert.equal((await registry.watch(ROOT_REPO, panel, 'session-1', 'repo-1')).watching, true)

  // An unknown panel cannot release the remaining subscription.
  registry.unwatch('session-1', 'git-panel-unknown', 'repo-1')
  assert.equal(closed.length, 0)
  registry.unwatch('session-1', panel, 'repo-1')
  assert.equal(closed.length, 3, 'the last Session releases the shared watchers')
})

test('a late release for an old repository target cannot remove the newer subscription', async (t) => {
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async (root) => gitDirs(root),
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())
  const panel = 'git-panel-switch'

  assert.equal((await registry.watch(ROOT_A, panel, 'session-1', 'repo-a')).watching, true)
  assert.equal((await registry.watch(ROOT_B, panel, 'session-1', 'repo-b')).watching, true)
  assert.equal(
    closed.filter((path) => path.startsWith(ROOT_A)).length,
    3,
    'the switch released the old root',
  )

  registry.unwatch('session-1', panel, 'repo-a')
  assert.equal(
    closed.filter((path) => path.startsWith(ROOT_B)).length,
    0,
    'the stale release leaves B open',
  )
  assert.equal((await registry.watch(ROOT_B, panel, 'session-1', 'repo-b')).watching, true)

  registry.unwatch('session-1', panel, 'repo-b')
  assert.equal(
    closed.filter((path) => path.startsWith(ROOT_B)).length,
    3,
    'the current target releases B',
  )
})

test('a stale release cannot cancel a newer pending watch', async (t) => {
  const rootB = deferred<GitDirectories | null>()
  const opened: string[] = []
  const closed: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: (root) =>
        root === ROOT_B ? rootB.promise : Promise.resolve(gitDirs(root)),
      watch: fakeWatchFactory(opened, closed),
    },
  )
  t.after(() => registry.dispose())
  const panel = 'git-panel-pending'

  assert.equal((await registry.watch(ROOT_A, panel, 'session-1', 'repo-a')).watching, true)
  const moving = registry.watch(ROOT_B, panel, 'session-1', 'repo-b')
  registry.unwatch('session-1', panel, 'repo-a')

  rootB.resolve(gitDirs(ROOT_B))
  assert.equal((await moving).watching, true)
  assert.equal((await registry.watch(ROOT_B, panel, 'session-1', 'repo-b')).watching, true)
  assert.equal(closed.filter((path) => path.startsWith(ROOT_A)).length, 3)
  assert.equal(closed.filter((path) => path.startsWith(ROOT_B)).length, 0)
})
