/**
 * Watch-registry fallback caching and Git-ignore directory selection: when a
 * repository cannot be watched by budget or a failed watcher start, polling
 * keeps reporting an idle watch without re-running discovery, watcher setup or
 * the same warning. Releasing the last subscription lets a later subscription
 * try again, while Git-ignored trees never consume the budget and tracked
 * contents under an ignored pattern stay watched.
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { type GitDirectories, readIgnoredDirectories } from '../src/host/git/exec.ts'
import { readOutput, resetOutput, runWithOutputSession } from '../src/host/output.ts'
import {
  createRepositoryWatchRegistry,
  type WatcherHandle,
  type WatchRegistryDeps,
} from '../src/host/watch/registry.ts'
import { git, write } from './support/git-repo.ts'

const IDLE = { watching: false, worktree: 0, references: 0 }

let tmpRoot = ''

/** Recorded watcher openings and closings with their options. */
interface WatchRecorder {
  readonly opened: Array<{ readonly path: string; readonly recursive: boolean }>
  readonly closed: string[]
  readonly listeners: Map<string, (event: string, filename: string | null) => void>
  readonly watch: NonNullable<WatchRegistryDeps['watch']>
}

function recorder(): WatchRecorder {
  const opened: Array<{ readonly path: string; readonly recursive: boolean }> = []
  const closed: string[] = []
  const listeners = new Map<string, (event: string, filename: string | null) => void>()
  const watch: NonNullable<WatchRegistryDeps['watch']> = (path, options, listener) => {
    opened.push({ path, recursive: options.recursive })
    listeners.set(path, listener)
    const handle: WatcherHandle = {
      close: () => {
        closed.push(path)
        listeners.delete(path)
      },
      on: () => undefined,
    }
    return handle
  }
  return { opened, closed, listeners, watch }
}

function gitDirsFor(root: string): GitDirectories {
  const gitDir = join(root, '.git')
  return { gitDir, commonDir: gitDir }
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-watch-registry-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-watch-registry-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('exceeding the directory budget falls back once instead of re-setting up on polls', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'budget-'))
  for (let index = 0; index < 5; index += 1) {
    await mkdir(join(root, `dir-${String(index)}`))
  }
  resetOutput()
  const recorded = recorder()
  let discoveries = 0
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000, maxDirectories: 2 },
    {
      readGitDirectories: async () => {
        discoveries += 1
        return gitDirsFor(root)
      },
      readIgnoredDirectories: async () => new Set<string>(),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const first = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(first, IDLE)
  assert.equal(discoveries, 1)
  const openedAfterFirst = recorded.opened.length
  assert.ok(openedAfterFirst > 0 && openedAfterFirst <= 2)
  assert.equal(recorded.closed.length, openedAfterFirst)

  const gitLines = (): string[] =>
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  const warning =
    'Repository watcher directory limit reached; live updates fall back to the periodic check'
  assert.equal(gitLines().filter((line) => line === warning).length, 1)
  const entriesAfterFirst = readOutput('session-1', 'git', 0).entries.length

  // Polling the same subscription must not rediscover or reopen watchers and
  // must not append the fallback warning again.
  for (let poll = 0; poll < 3; poll += 1) {
    const state = await runWithOutputSession('session-1', () =>
      registry.watch(root, 'panel', 'session-1', 'repo-1'),
    )
    assert.deepEqual(state, IDLE)
  }
  assert.equal(discoveries, 1)
  assert.equal(recorded.opened.length, openedAfterFirst)
  assert.equal(recorded.closed.length, openedAfterFirst)
  assert.equal(gitLines().filter((line) => line === warning).length, 1)
  assert.equal(
    readOutput('session-1', 'git', 0).entries.length,
    entriesAfterFirst,
    'fallback polls add no log rows',
  )

  // The last release forgets the unavailable repository, so a later
  // subscription may attempt setup again.
  registry.unwatch('session-1', 'panel', 'repo-1')
  const afterRelease = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(afterRelease, IDLE)
  assert.equal(discoveries, 2)
  assert.equal(gitLines().filter((line) => line === warning).length, 2)
  assert.equal(recorded.closed.length, recorded.opened.length)
})

test('a watcher that cannot start is remembered until the subscription is released', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'unavailable-'))
  resetOutput()
  let attempts = 0
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      readIgnoredDirectories: async () => new Set<string>(),
      watch: () => {
        attempts += 1
        throw new Error("EMFILE: too many open files, watch 'sensitive'")
      },
    },
  )
  t.after(() => registry.dispose())

  const first = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(first, IDLE)
  assert.equal(attempts, 1)
  const gitLines = (): string[] =>
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  assert.equal(
    gitLines().filter((line) => line.startsWith('Could not watch working tree:')).length,
    1,
  )
  const entriesAfterFirst = readOutput('session-1', 'git', 0).entries.length

  const polled = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(polled, IDLE)
  assert.equal(attempts, 1, 'a fallback poll does not retry the failed watcher setup')
  assert.equal(readOutput('session-1', 'git', 0).entries.length, entriesAfterFirst)

  registry.unwatch('session-1', 'panel', 'repo-1')
  const afterRelease = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(afterRelease, IDLE)
  assert.equal(attempts, 2, 'a new subscription may retry watcher setup')
})

test('directories Git-ignored without tracked contents do not consume the watcher budget', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'excluded-'))
  await mkdir(join(root, 'src'))
  await mkdir(join(root, '.temp', 'cache', 'toolchain'), { recursive: true })
  await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000, maxDirectories: 4 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      readIgnoredDirectories: async () => new Set(['.temp', 'node_modules']),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const state = await registry.watch(root, 'panel', 'session-1', 'repo-1')
  assert.equal(state.watching, true)
  const paths = recorded.opened.map((entry) => entry.path)
  assert.ok(paths.includes(root))
  assert.ok(paths.includes(join(root, 'src')))
  assert.equal(
    paths.some((path) => path.startsWith(join(root, '.temp'))),
    false,
  )
  assert.equal(
    paths.some((path) => path.startsWith(join(root, 'node_modules'))),
    false,
  )
})

test('common generated directory names are skipped even without Git ignore rules', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'fallback-'))
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'custom-cache'))
  await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
  await mkdir(join(root, 'dist', 'nested'), { recursive: true })
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      readIgnoredDirectories: async () => new Set<string>(),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  assert.equal((await registry.watch(root, 'panel', 'session-1', 'repo-1')).watching, true)
  const paths = recorded.opened.map((entry) => entry.path)
  assert.ok(paths.includes(root))
  assert.ok(paths.includes(join(root, 'src')))
  assert.ok(paths.includes(join(root, 'custom-cache')))
  assert.equal(
    paths.some((path) => path.startsWith(join(root, 'node_modules'))),
    false,
  )
  assert.equal(
    paths.some((path) => path.startsWith(join(root, 'dist'))),
    false,
  )
})

test('Git ignore rules return only directories that can be skipped safely', async () => {
  const root = await mkdtemp(join(tmpRoot, 'git-ignore-'))
  await git(root, 'init', '-q')
  await git(root, 'config', 'user.email', 'watch-test@example.com')
  await git(root, 'config', 'user.name', 'Watch Test')
  await write(root, '.gitignore', 'cache/\nbuild/\ntracked-ignored/\n')
  await write(root, 'cache/nested/out.log', 'out')
  await write(root, 'build/nested/out.log', 'out')
  await write(root, 'tracked-ignored/nested/keep.txt', 'keep')
  await write(root, 'src/app.ts', 'app')
  await git(root, 'add', '-f', '.gitignore', 'tracked-ignored/nested/keep.txt')

  const ignored = await readIgnoredDirectories(root)
  assert.ok(ignored !== null)
  assert.equal(ignored.has('cache'), true)
  assert.equal(ignored.has('cache/nested'), false, 'the whole ignored tree is pruned at its top')
  assert.equal(ignored.has('build'), true)
  assert.equal(ignored.has('tracked-ignored'), false, 'a tracked file keeps its directory watched')
  assert.equal(ignored.has('tracked-ignored/nested'), false)
  assert.equal(ignored.has('src'), false)

  const query = await readIgnoredDirectories(root, 'cache/')
  assert.deepEqual(query === null ? null : [...query], ['cache'])
  const trackedQuery = await readIgnoredDirectories(root, 'tracked-ignored/')
  assert.equal(trackedQuery?.has('tracked-ignored'), false)
})

test('a directory created after setup is checked against the current Git ignore rules', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'new-dir-'))
  await mkdir(join(root, 'src'))
  const recorded = recorder()
  const queries: string[] = []
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      readIgnoredDirectories: async (_root, within) => {
        if (within === undefined) return new Set<string>()
        queries.push(within)
        return within === 'ignored/' ? new Set(['ignored']) : new Set<string>()
      },
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())
  const flush = (): Promise<void> =>
    new Promise((resolve) => {
      setImmediate(resolve)
    })

  assert.equal((await registry.watch(root, 'panel', 'session-1', 'repo-1')).watching, true)
  await mkdir(join(root, 'ignored'))
  recorded.listeners.get(root)?.('rename', 'ignored')
  await flush()
  assert.equal(queries.includes('ignored/'), true)
  assert.equal(
    recorded.opened.some((entry) => entry.path === join(root, 'ignored')),
    false,
  )

  await mkdir(join(root, 'fresh', 'nested'), { recursive: true })
  recorded.listeners.get(root)?.('rename', 'fresh')
  await flush()
  assert.equal(queries.includes('fresh/'), true)
  assert.equal(
    recorded.opened.some((entry) => entry.path === join(root, 'fresh')),
    true,
  )
  assert.equal(
    recorded.opened.some((entry) => entry.path === join(root, 'fresh', 'nested')),
    true,
  )

  await mkdir(join(root, 'node_modules'))
  recorded.listeners.get(root)?.('rename', 'node_modules')
  await flush()
  assert.equal(queries.includes('node_modules/'), false, 'hardcoded guards skip the Git query')
  assert.equal(
    recorded.opened.some((entry) => entry.path === join(root, 'node_modules')),
    false,
  )
})

test('an unreadable Git directory stays in fallback without repeating discovery', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'missing-git-'))
  resetOutput()
  let discoveries = 0
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => {
        discoveries += 1
        return null
      },
      readIgnoredDirectories: async () => new Set<string>(),
      watch: recorder().watch,
    },
  )
  t.after(() => registry.dispose())

  const first = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(first, IDLE)
  assert.equal(discoveries, 1)
  const warning =
    'Git metadata directory could not be read for the repository; live updates fall back to the periodic check'
  const gitLines = (): string[] =>
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  assert.equal(gitLines().filter((line) => line === warning).length, 1)

  const polled = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(polled, IDLE)
  assert.equal(discoveries, 1)
  assert.equal(gitLines().filter((line) => line === warning).length, 1)
})
