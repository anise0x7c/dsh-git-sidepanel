/**
 * Linked-worktree watching: the watcher must cover the work tree, its own Git
 * directory, the common Git directory and the shared refs tree.
 *
 * A real Git fixture creates the layout; the watcher wraps the real filesystem
 * watcher so the test observes both the opened paths and a real shared-ref
 * update. Cleanup happens at module level.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { watch as fsWatch } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { readGitDirectories } from '../src/host/git/exec.ts'
import {
  createRepositoryWatchRegistry,
  type WatcherHandle,
  type WatchRegistryDeps,
} from '../src/host/watch/registry.ts'
import type { WatchState } from '../src/shared/git.ts'

const execFile = promisify(execFileCallback)
let baseDirectory = ''
let mainRepository = ''
let linkedWorktree = ''
let skipReason: string | undefined

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms))
}

async function waitForWatch(
  registry: ReturnType<typeof createRepositoryWatchRegistry>,
  panel: string,
  predicate: (state: WatchState) => boolean,
  timeoutMs = 5000,
): Promise<WatchState> {
  const deadline = Date.now() + timeoutMs
  let last: WatchState = { watching: false, worktree: 0, references: 0 }
  while (Date.now() < deadline) {
    const state = await registry.watch(linkedWorktree, panel, 'session-1', 'repo-worktree')
    last = state
    if (state.watching && predicate(state)) return state
    await sleep(50)
  }
  assert.fail(`the linked worktree watch did not reach the expected state: ${JSON.stringify(last)}`)
}

before(async () => {
  try {
    await execFile('git', ['--version'], { cwd: tmpdir() })
    baseDirectory = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-worktree-'))
    mainRepository = join(baseDirectory, 'main')
    linkedWorktree = join(baseDirectory, 'linked')
    await mkdir(mainRepository)
    await git(mainRepository, 'init', '-q', '-b', 'main')
    await git(mainRepository, 'config', 'user.name', 'Worktree Test')
    await git(mainRepository, 'config', 'user.email', 'worktree@example.test')
    await writeFile(join(mainRepository, 'file.txt'), 'one\n')
    await git(mainRepository, 'add', '-A')
    await git(mainRepository, 'commit', '-q', '-m', 'initial commit')
    await git(mainRepository, 'worktree', 'add', '-q', '-b', 'linked', linkedWorktree)
  } catch (error) {
    skipReason = `Git worktree fixture unavailable: ${error instanceof Error ? error.message : String(error)}`
  }
})

after(async () => {
  if (baseDirectory !== '') await rm(baseDirectory, { recursive: true, force: true })
})

test('a linked worktree watches its own directory, the common directory and common refs', async (t) => {
  if (skipReason !== undefined) {
    t.skip(skipReason)
    return
  }
  const directories = await readGitDirectories(linkedWorktree)
  assert.ok(directories, 'the worktree fixture must resolve both Git directories')
  assert.notEqual(
    directories.gitDir,
    directories.commonDir,
    'a linked worktree has a separate Git directory and common Git directory',
  )

  const opened: string[] = []
  const closed: string[] = []
  const watch: NonNullable<WatchRegistryDeps['watch']> = (path, options, listener) => {
    opened.push(path)
    const watcher = fsWatch(path, options, (event, filename) =>
      listener(event, typeof filename === 'string' ? filename : null),
    )
    const handle: WatcherHandle = {
      close: () => {
        closed.push(path)
        watcher.close()
      },
      on: (event, onError) => watcher.on(event, onError),
    }
    return handle
  }
  const registry = createRepositoryWatchRegistry({ debounceMs: 80, idleMs: 5000 }, { watch })
  t.after(() => registry.dispose())

  const panel = 'git-panel-worktree'
  const initial = await registry.watch(linkedWorktree, panel, 'session-1', 'repo-worktree')
  assert.equal(initial.watching, true)
  assert.ok(opened.includes(linkedWorktree), 'the working tree root is watched')
  assert.ok(opened.includes(directories.gitDir), 'the worktree Git directory is watched')
  assert.ok(opened.includes(directories.commonDir), 'the common Git directory is watched')
  assert.ok(opened.includes(join(directories.commonDir, 'refs')), 'the common refs tree is watched')
  assert.ok(
    opened.includes(join(directories.gitDir, 'refs')),
    'the worktree-local refs tree is watched when separate',
  )

  // A branch created from outside the linked worktree writes the shared refs
  // tree; the panel's references counter must move.
  const head = (await git(mainRepository, 'rev-parse', 'HEAD')).trim()
  await git(mainRepository, 'branch', 'external-branch', head)
  const moved = await waitForWatch(registry, panel, (state) => state.references > 0)
  assert.ok(moved.references > 0, 'the shared branch update moves the references counter')
  assert.equal(moved.worktree, 0, 'the shared ref update is not a working-tree change')

  registry.dispose()
  assert.ok(closed.length > 0, 'disposing closes the worktree watchers')
})
