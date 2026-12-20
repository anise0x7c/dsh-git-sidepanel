/**
 * Controlled working-tree watching: excluded build/cache directories are
 * never entered, the directory budget degrades to polling with a path-free
 * notice, and newly created directories receive watchers up to the budget.
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import type { GitDirectories } from '../src/host/git/exec.ts'
import { readOutput, resetOutput, runWithOutputSession } from '../src/host/output.ts'
import {
  createRepositoryWatchRegistry,
  type WatcherHandle,
  type WatchRegistryDeps,
} from '../src/host/watch/registry.ts'

const IDLE = { watching: false, worktree: 0, references: 0 }
let tmpRoot = ''

/** Recorded watcher openings and closings with their options and listeners. */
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

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms))
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-watch-budget-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-watch-budget-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('the working-tree watcher skips excluded build and cache directories', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'excluded-'))
  for (const directory of [
    'src/deep',
    'docs',
    'node_modules/pkg',
    '.git/refs',
    'dist',
    'build',
    'target',
    'out',
    'coverage',
    '.next',
    '.venv',
  ]) {
    await mkdir(join(root, directory), { recursive: true })
  }
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const state = await registry.watch(root, 'panel', 'session-1', 'repo-1')
  assert.equal(state.watching, true)
  const paths = recorded.opened.map((entry) => entry.path)
  for (const wanted of [
    root,
    join(root, 'src'),
    join(root, 'src', 'deep'),
    join(root, 'docs'),
    join(root, '.git'),
    join(root, '.git', 'refs'),
  ]) {
    assert.ok(paths.includes(wanted), `expected a watcher on ${wanted}`)
  }
  for (const excluded of [
    'node_modules',
    'node_modules/pkg',
    'dist',
    'build',
    'target',
    'out',
    'coverage',
    '.next',
    '.venv',
  ]) {
    assert.equal(
      paths.some((path) => path === join(root, excluded)),
      false,
      `${excluded} must not receive a recursive worktree watcher`,
    )
  }
  assert.equal(
    recorded.opened.some(
      (entry) => entry.path.startsWith(join(root, 'node_modules')) && entry.recursive,
    ),
    false,
  )
  const gitMetadataWatcher = recorded.opened.find((entry) => entry.path === join(root, '.git'))
  assert.ok(gitMetadataWatcher, 'the Git metadata directory has its own watcher')
  assert.equal(
    gitMetadataWatcher.recursive,
    false,
    'the Git metadata directory is not watched recursively as part of the worktree',
  )
  const worktreeWatchers = recorded.opened.filter(
    (entry) =>
      entry.path === root ||
      entry.path === join(root, 'src') ||
      entry.path === join(root, 'docs') ||
      entry.path === join(root, 'src', 'deep'),
  )
  assert.ok(worktreeWatchers.length > 0)
  assert.ok(
    worktreeWatchers.every((entry) => entry.recursive === false),
    'working-tree directories are watched one level at a time, not recursively',
  )
})

test('exceeding the directory budget falls back to polling and closes opened watchers', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'budget-'))
  for (let index = 0; index < 20; index += 1) {
    await mkdir(join(root, `dir-${String(index).padStart(2, '0')}`))
  }
  resetOutput()
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000, maxDirectories: 8 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const state = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.deepEqual(state, IDLE)
  assert.ok(recorded.opened.length <= 8, 'no more than the budget is opened')
  assert.equal(
    recorded.closed.length,
    recorded.opened.length,
    'the aborted setup closes every watcher it opened',
  )
  const lines = readOutput('session-1', 'git', 0).entries.map((entry) => entry.message)
  assert.ok(
    lines.some(
      (line) =>
        line ===
        'Repository watcher directory limit reached; live updates fall back to the periodic check',
    ),
    'the budget fallback is recorded',
  )
  assert.ok(
    lines.every((line) => !line.includes(root)),
    'the fallback notice hides the repository path',
  )
})

test('a newly created directory receives a watcher and excluded new directories do not', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'newdir-'))
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000, debounceMs: 20, maxDirectories: 16 },
    {
      readGitDirectories: async () => gitDirsFor(root),
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const initial = await registry.watch(root, 'panel', 'session-1', 'repo-1')
  assert.equal(initial.watching, true)
  const rootListener = recorded.listeners.get(root)
  assert.ok(rootListener, 'the root directory has a watcher listener')

  await mkdir(join(root, 'fresh', 'inside'), { recursive: true })
  rootListener('rename', 'fresh')
  assert.ok(
    recorded.opened.some((entry) => entry.path === join(root, 'fresh')),
    'the new directory is attached when the parent reports it',
  )
  assert.ok(
    recorded.opened.some((entry) => entry.path === join(root, 'fresh', 'inside')),
    'existing descendants of the new directory are attached too',
  )
  const freshListener = recorded.listeners.get(join(root, 'fresh'))
  assert.ok(freshListener, 'the new directory is watchable')
  freshListener('change', 'file.txt')
  await sleep(80)
  const moved = await registry.watch(root, 'panel', 'session-1', 'repo-1')
  assert.equal(moved.watching, true)
  assert.equal(moved.worktree, 1, 'events in the new directory move the working-tree counter')

  await mkdir(join(root, 'node_modules'))
  rootListener('rename', 'node_modules')
  assert.equal(
    recorded.opened.some((entry) => entry.path === join(root, 'node_modules')),
    false,
    'a new excluded directory is not watched',
  )
})

test('a runtime directory-budget overflow degrades once and keeps reporting fallback', async (t) => {
  const root = await mkdtemp(join(tmpRoot, 'runtime-budget-'))
  resetOutput()
  let discoveries = 0
  const recorded = recorder()
  const registry = createRepositoryWatchRegistry(
    { idleMs: 60_000, maxDirectories: 2 },
    {
      readGitDirectories: async () => {
        discoveries += 1
        return gitDirsFor(root)
      },
      watch: recorded.watch,
    },
  )
  t.after(() => registry.dispose())

  const initial = await runWithOutputSession('session-1', () =>
    registry.watch(root, 'panel', 'session-1', 'repo-1'),
  )
  assert.equal(initial.watching, true)
  assert.equal(discoveries, 1)
  const rootListener = recorded.listeners.get(root)
  assert.ok(rootListener)
  await mkdir(join(root, 'first'))
  rootListener('rename', 'first')
  await mkdir(join(root, 'second'))
  rootListener('rename', 'second')
  const openedBefore = recorded.opened.length

  const degraded = await registry.watch(root, 'panel', 'session-1', 'repo-1')
  assert.deepEqual(degraded, IDLE, 'the subscription reports watching:false after the budget stop')
  assert.equal(discoveries, 1, 'the degraded repository is not re-probed on the next poll')
  assert.equal(recorded.opened.length, openedBefore, 'no new watcher opens after degradation')
  assert.equal(recorded.closed.length, openedBefore, 'every watcher is closed on degradation')
  const pluginLines = readOutput('session-1', 'plugin', 0).entries.map((entry) => entry.message)
  assert.ok(
    pluginLines.some(
      (line) =>
        line ===
        'Repository watcher stopped (working tree directory limit); live updates fall back to the periodic check',
    ),
    'the runtime fallback is recorded for the subscribed Session',
  )
  assert.ok(
    pluginLines.every((line) => !line.includes(root)),
    'the runtime fallback notice hides the repository path',
  )
})
