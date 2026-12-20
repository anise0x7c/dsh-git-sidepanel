/**
 * Host repository discovery, bounded identity directory and repository-addressed
 * operations over real temporary Git fixtures.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type {
  RepositoriesResult,
  RepositoryEntry,
  StatusResult,
  WatchState,
} from '../src/shared/git.ts'
import { createFakeContext, routeServer, serverPort } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/** Create a real repository with one commit and a deterministic identity. */
async function createRepository(parent: string, name: string): Promise<string> {
  const directory = await mkdtemp(join(parent, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Repository Test')
  await git(directory, 'config', 'user.email', 'repositories@example.test')
  await writeFile(join(directory, 'file.txt'), `${name}\n`)
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', `${name} commit`)
  return directory
}

/** Create a real repository at one exact directory path. */
async function createRepositoryAt(directory: string, name: string): Promise<string> {
  await mkdir(directory, { recursive: true })
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Repository Test')
  await git(directory, 'config', 'user.email', 'repositories@example.test')
  await writeFile(join(directory, 'file.txt'), `${name}\n`)
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', `${name} commit`)
  return directory
}

interface Reply<T> {
  status: number
  body: RpcReply<T>
}

async function rpc<T>(baseUrl: string, payload: Record<string, unknown>): Promise<Reply<T>> {
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify(payload),
  })
  return { status: response.status, body: (await response.json()) as RpcReply<T> }
}

async function discover(
  baseUrl: string,
  sessionId: string,
  scope: 'current' | 'descendants',
): Promise<RepositoriesResult> {
  const reply = await rpc<RepositoriesResult>(baseUrl, { sessionId, op: 'repositories', scope })
  assert.equal(reply.status, 200)
  assert.equal(reply.body.ok, true)
  if (!reply.body.ok) throw new Error('discovery failed')
  return reply.body.value
}

function entryByRoot(result: RepositoriesResult, root: string): RepositoryEntry {
  const entry = result.repositories.find((candidate) => candidate.root === root)
  assert.ok(entry, `the discovery did not report ${root}`)
  return entry
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms))
}

async function waitForWatch(
  baseUrl: string,
  sessionId: string,
  repoId: string,
  panel: string,
  predicate: (state: WatchState) => boolean,
  timeoutMs = 8000,
): Promise<WatchState> {
  const deadline = Date.now() + timeoutMs
  let last: WatchState = { watching: false, worktree: 0, references: 0 }
  while (Date.now() < deadline) {
    const reply = await rpc<WatchState>(baseUrl, {
      sessionId,
      op: 'watch',
      repoId,
      panel,
    })
    if (reply.body.ok) {
      last = reply.body.value
      if (predicate(last)) return last
    }
    await sleep(80)
  }
  assert.fail(`the watch counters did not reach the expected state: ${JSON.stringify(last)}`)
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-repositories-'))
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('discovery reports the containing repository and sorted descendants with stable identities', async () => {
  const outer = await createRepositoryAt(join(tmpRoot, 'outer-scope'), 'outer')
  const sessionDirectory = join(outer, 'nested')
  const middle = await createRepositoryAt(join(sessionDirectory, 'zeta'), 'zeta')
  const nested = await createRepositoryAt(join(middle, 'grandchild'), 'grandchild')
  const alpha = await createRepositoryAt(join(sessionDirectory, 'alpha'), 'alpha')
  const outerReal = await realpath(outer)
  const sessionReal = await realpath(sessionDirectory)
  const alphaReal = await realpath(alpha)
  const middleReal = await realpath(middle)
  const nestedReal = await realpath(nested)

  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(sessionDirectory)
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const current = await discover(baseUrl, 'session-1', 'current')
          assert.equal(current.sessionDirectory, sessionDirectory)
          assert.equal(current.truncated, false)
          assert.equal(current.repositories.length, 1)
          const containing = current.repositories[0]
          assert.ok(containing)
          assert.equal(containing.root, outerReal)
          assert.equal(containing.name, basename(outer))
          assert.equal(containing.relativePath, '..')
          assert.equal(containing.containsSession, true)
          assert.equal(containing.kind, 'repository')
          assert.equal(typeof containing.repoId, 'string')

          const descendants = await discover(baseUrl, 'session-1', 'descendants')
          assert.equal(descendants.truncated, false)
          assert.deepEqual(
            descendants.repositories.map((entry) => entry.relativePath),
            ['..', 'alpha', 'zeta', 'zeta/grandchild'],
            'entries sort by their path relative to the Session directory',
          )
          assert.equal(entryByRoot(descendants, outerReal).repoId, containing.repoId)
          assert.equal(entryByRoot(descendants, outerReal).containsSession, true)
          assert.equal(entryByRoot(descendants, middleReal).containsSession, false)
          assert.equal(entryByRoot(descendants, alphaReal).relativePath, 'alpha')
          assert.equal(entryByRoot(descendants, nestedReal).relativePath, 'zeta/grandchild')

          const repeated = await discover(baseUrl, 'session-1', 'descendants')
          for (const entry of descendants.repositories) {
            assert.equal(entryByRoot(repeated, entry.root).repoId, entry.repoId)
          }
          assert.equal(new Set(descendants.repositories.map((entry) => entry.repoId)).size, 4)
          assert.equal(sessionReal, join(outerReal, 'nested'))
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('discovery finds a worktree, a submodule and a depth-four repository while pruning links and hidden trees', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'scan-'))
  const main = await createRepository(tmpRoot, 'worktree-main')
  await git(main, 'worktree', 'add', '-q', '-b', 'linked', join(sessionDirectory, 'linked'))
  const source = await createRepository(tmpRoot, 'submodule-source')
  const superRepo = await createRepository(sessionDirectory, 'super')
  await git(
    superRepo,
    '-c',
    'protocol.file.allow=always',
    'submodule',
    'add',
    '-q',
    source,
    'modules/sub',
  )
  const depthFour = join(sessionDirectory, 'a', 'b', 'c', 'd')
  const depthFive = join(depthFour, 'e')
  await mkdir(depthFour, { recursive: true })
  await mkdir(depthFive, { recursive: true })
  await git(depthFour, 'init', '-q', '-b', 'main')
  await git(depthFive, 'init', '-q', '-b', 'main')
  await mkdir(join(sessionDirectory, '.hidden', '.git'), { recursive: true })
  await mkdir(join(sessionDirectory, 'node_modules', 'pkg', '.git'), { recursive: true })
  const outside = await createRepository(tmpRoot, 'outside')
  await symlink(outside, join(sessionDirectory, 'linked-outside'))
  const linkedReal = await realpath(join(sessionDirectory, 'linked'))
  const submoduleReal = await realpath(join(superRepo, 'modules', 'sub'))
  const superReal = await realpath(superRepo)
  const depthFourReal = await realpath(depthFour)

  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(sessionDirectory)
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const result = await discover(baseUrl, 'session-1', 'descendants')
          assert.equal(result.truncated, false)
          const roots = result.repositories.map((entry) => entry.root)
          assert.ok(roots.includes(linkedReal), 'the linked worktree is found')
          assert.ok(roots.includes(superReal), 'the superproject is found')
          assert.ok(roots.includes(submoduleReal), 'the submodule is found')
          assert.ok(roots.includes(depthFourReal), 'the depth-four worktree is found')
          assert.equal(entryByRoot(result, linkedReal).kind, 'worktree')
          assert.equal(entryByRoot(result, submoduleReal).kind, 'submodule')
          assert.equal(entryByRoot(result, superReal).kind, 'repository')
          assert.equal(entryByRoot(result, depthFourReal).kind, 'repository')
          assert.ok(!roots.includes(await realpath(outside)), 'the symbolic link is not followed')
          assert.ok(!roots.some((root) => root.includes('/.hidden/')))
          assert.ok(!roots.some((root) => root.includes('/node_modules/')))
          assert.ok(!roots.some((root) => root.includes('/a/b/c/d/e')))
          assert.deepEqual(
            result.repositories.map((entry) => entry.relativePath),
            [...result.repositories.map((entry) => entry.relativePath)].sort(),
          )
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('discovery limits retain the found list and mark it incomplete', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'limits-'))
  for (let index = 0; index < 51; index += 1) {
    const name = `repo-${String(index).padStart(2, '0')}`
    await mkdir(join(sessionDirectory, name, '.git'), { recursive: true })
  }
  const manyDirectories = await mkdtemp(join(tmpRoot, 'directories-'))
  const names = Array.from(
    { length: 5001 },
    (_value, index) => `d-${String(index).padStart(4, '0')}`,
  )
  for (let start = 0; start < names.length; start += 100) {
    await Promise.all(
      names
        .slice(start, start + 100)
        .map((name) => mkdir(join(manyDirectories, name), { recursive: true })),
    )
  }

  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(
      sessionDirectory,
      {},
      {
        sessionDirectories: { 'session-2': manyDirectories },
      },
    )
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const repositories = await discover(baseUrl, 'session-1', 'descendants')
          assert.equal(repositories.repositories.length, 50)
          assert.equal(repositories.truncated, true)
          assert.equal(repositories.repositories[0]?.relativePath, 'repo-00')
          assert.equal(repositories.repositories.at(-1)?.relativePath, 'repo-49')

          const directories = await discover(baseUrl, 'session-2', 'descendants')
          assert.equal(directories.repositories.length, 0)
          assert.equal(directories.truncated, true)
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('identities are isolated, stale and never resolved by a supplied path', async () => {
  const repoA = await createRepository(tmpRoot, 'isolated-a')
  const repoB = await createRepository(tmpRoot, 'isolated-b')
  const repoAReal = await realpath(repoA)
  const repoBReal = await realpath(repoB)
  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(
      repoA,
      {},
      {
        sessionDirectories: { 'session-2': repoB },
      },
    )
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const discoveredA = await discover(baseUrl, 'session-1', 'current')
          const discoveredB = await discover(baseUrl, 'session-2', 'current')
          const idA = discoveredA.repositories[0]?.repoId
          const idB = discoveredB.repositories[0]?.repoId
          assert.ok(idA && idB)
          assert.notEqual(idA, idB)

          const foreign = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: idB,
          })
          assert.equal(foreign.status, 404)
          assert.equal(foreign.body.ok, false)
          if (!foreign.body.ok) assert.equal(foreign.body.error.code, 'repository-not-found')

          const unknown = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: 'repo-unknown',
          })
          assert.equal(unknown.status, 404)
          assert.equal(unknown.body.ok, false)
          if (!unknown.body.ok) assert.equal(unknown.body.error.code, 'repository-not-found')

          const missing = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
          })
          assert.equal(missing.status, 400)
          assert.equal(missing.body.ok, false)
          if (!missing.body.ok) assert.equal(missing.body.error.code, 'bad-request')

          const spoofed = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: idA,
            root: repoBReal,
            cwd: repoBReal,
          })
          assert.equal(spoofed.status, 200)
          assert.equal(spoofed.body.ok, true)
          if (spoofed.body.ok) assert.equal(spoofed.body.value.repo.root, repoAReal)

          await rm(join(repoA, '.git'), { recursive: true, force: true })
          const stale = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: idA,
          })
          assert.equal(stale.status, 404)
          assert.equal(stale.body.ok, false)
          if (!stale.body.ok) assert.equal(stale.body.error.code, 'repository-not-found')

          await git(repoA, 'init', '-q', '-b', 'main')
          const rediscovered = await discover(baseUrl, 'session-1', 'current')
          const fresh = rediscovered.repositories[0]?.repoId
          assert.ok(fresh)
          assert.notEqual(fresh, idA, 'a recreated repository receives a new identity')
          const staleAgain = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: idA,
          })
          assert.equal(staleAgain.status, 404)
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('repository operations read and write the repository named by repoId and diff by identity', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'addressed-'))
  const repoA = await createRepository(sessionDirectory, 'alpha')
  const repoB = await createRepository(sessionDirectory, 'beta')
  await writeFile(join(repoA, 'only-a.txt'), 'alpha only\n')
  await writeFile(join(repoB, 'only-b.txt'), 'beta only\n')

  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(sessionDirectory)
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const result = await discover(baseUrl, 'session-1', 'descendants')
          const a = entryByRoot(result, await realpath(repoA))
          const b = entryByRoot(result, await realpath(repoB))

          const statusA = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: a.repoId,
          })
          assert.equal(statusA.status, 200)
          if (statusA.body.ok) {
            assert.deepEqual(
              statusA.body.value.files.map((entry) => entry.path),
              ['only-a.txt'],
            )
          }

          const staged = await rpc<{ ok: true }>(baseUrl, {
            sessionId: 'session-1',
            op: 'stage',
            repoId: a.repoId,
            paths: ['only-a.txt'],
          })
          assert.equal(staged.status, 200)
          const statusB = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: b.repoId,
            root: repoA,
          })
          assert.equal(statusB.status, 200)
          if (statusB.body.ok) {
            assert.deepEqual(
              statusB.body.value.files.map((entry) => entry.path),
              ['only-b.txt'],
              'the spoofed root does not redirect the status read',
            )
          }
          const stagedA = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: a.repoId,
          })
          if (stagedA.body.ok) {
            const file = stagedA.body.value.files.find((entry) => entry.path === 'only-a.txt')
            assert.equal(file?.x, 'A')
          }

          const historyA = await rpc<{ commits: Array<{ subject: string }> }>(baseUrl, {
            sessionId: 'session-1',
            op: 'history',
            repoId: a.repoId,
          })
          const historyB = await rpc<{ commits: Array<{ subject: string }> }>(baseUrl, {
            sessionId: 'session-1',
            op: 'history',
            repoId: b.repoId,
          })
          assert.equal(historyA.body.ok, true)
          assert.equal(historyB.body.ok, true)
          if (historyA.body.ok)
            assert.equal(historyA.body.value.commits[0]?.subject, 'alpha commit')
          if (historyB.body.ok) assert.equal(historyB.body.value.commits[0]?.subject, 'beta commit')

          await writeFile(join(repoA, 'diff-a.txt'), 'alpha only\n')
          const diffA = await rpc<{ truncated: boolean }>(baseUrl, {
            sessionId: 'session-1',
            op: 'diff',
            repoId: a.repoId,
            path: 'diff-a.txt',
            untracked: true,
            cwd: repoB,
          })
          assert.equal(diffA.status, 200)
          if (diffA.body.ok) {
            assert.match(JSON.stringify(diffA.body.value), /alpha only/)
          }
          const diffWrong = await rpc<unknown>(baseUrl, {
            sessionId: 'session-1',
            op: 'diff',
            repoId: b.repoId,
            path: 'diff-a.txt',
            untracked: true,
          })
          assert.equal(diffWrong.body.ok, false, 'the other repository does not contain the path')

          const commit = await rpc<{ ok: true; commit: string | null }>(baseUrl, {
            sessionId: 'session-1',
            op: 'commit',
            repoId: a.repoId,
            message: 'commit alpha only',
          })
          assert.equal(commit.status, 200)
          assert.equal(commit.body.ok, true)
          assert.notEqual(await readFile(join(repoB, 'only-b.txt'), 'utf8'), undefined)
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('watching is scoped to the selected repository identity and switches with it', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'watch-scope-'))
  const repoA = await createRepository(sessionDirectory, 'watch-a')
  const repoB = await createRepository(sessionDirectory, 'watch-b')

  await new Promise<void>((resolve, reject) => {
    const host = createFakeContext(sessionDirectory)
    const server: Server = routeServer(host.routes)
    server.listen(0, '127.0.0.1', () => {
      void (async () => {
        try {
          const baseUrl = `http://127.0.0.1:${serverPort(server)}`
          const result = await discover(baseUrl, 'session-1', 'descendants')
          const a = entryByRoot(result, await realpath(repoA))
          const b = entryByRoot(result, await realpath(repoB))
          const panel = 'scoped-panel'
          const initialA = await rpc<WatchState>(baseUrl, {
            sessionId: 'session-1',
            op: 'watch',
            repoId: a.repoId,
            panel,
          })
          assert.equal(initialA.body.ok, true)
          if (initialA.body.ok) assert.equal(initialA.body.value.watching, true)

          await writeFile(join(repoA, 'file.txt'), 'changed\n')
          const movedA = await waitForWatch(
            baseUrl,
            'session-1',
            a.repoId,
            panel,
            (state) => state.worktree > 0,
          )
          assert.ok(movedA.worktree > 0)

          const switchB = await rpc<WatchState>(baseUrl, {
            sessionId: 'session-1',
            op: 'watch',
            repoId: b.repoId,
            panel,
          })
          assert.equal(switchB.body.ok, true)
          if (switchB.body.ok) assert.equal(switchB.body.value.worktree, 0)
          const baselineB = switchB.body.ok ? switchB.body.value : null
          assert.ok(baselineB)
          await writeFile(join(repoA, 'file.txt'), 'changed again\n')
          await sleep(900)
          const stillB = await rpc<WatchState>(baseUrl, {
            sessionId: 'session-1',
            op: 'watch',
            repoId: b.repoId,
            panel,
          })
          assert.equal(stillB.body.ok, true)
          if (stillB.body.ok) {
            assert.equal(stillB.body.value.worktree, baselineB.worktree)
            assert.equal(stillB.body.value.references, baselineB.references)
          }
          await writeFile(join(repoB, 'file.txt'), 'changed b\n')
          await waitForWatch(
            baseUrl,
            'session-1',
            b.repoId,
            panel,
            (state) => state.worktree > baselineB.worktree,
          )
          const removed = await rpc<{ ok: true }>(baseUrl, {
            sessionId: 'session-1',
            op: 'unwatch',
            panel,
          })
          assert.equal(removed.status, 200)
        } catch (error) {
          reject(error)
        } finally {
          await new Promise<void>((done) => server.close(() => done()))
          host.dispose()
          resolve()
        }
      })()
    })
  })
})

test('clone and init return addressable repository identities', async () => {
  const source = await createRepository(tmpRoot, 'clone-source')
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'create-session-'))
  await withSessionServerAsync(sessionDirectory, async (baseUrl) => {
    const before = await discover(baseUrl, 'session-1', 'current')
    assert.deepEqual(before.repositories, [])

    const initialized = await rpc<{ ok: true; branch: string; repoId: string }>(baseUrl, {
      sessionId: 'session-1',
      op: 'init',
      branch: 'trunk',
    })
    assert.equal(initialized.status, 200)
    assert.equal(initialized.body.ok, true)
    if (!initialized.body.ok) return
    assert.equal(initialized.body.value.branch, 'trunk')
    const afterInit = await discover(baseUrl, 'session-1', 'current')
    assert.equal(afterInit.repositories[0]?.repoId, initialized.body.value.repoId)
    assert.equal(afterInit.repositories[0]?.containsSession, true)
    const status = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: initialized.body.value.repoId,
    })
    assert.equal(status.status, 200)
    if (status.body.ok) assert.equal(status.body.value.repo.unborn, true)

    const cloned = await rpc<{ ok: true; path: string; repoId: string }>(baseUrl, {
      sessionId: 'session-1',
      op: 'clone',
      url: source,
      path: 'cloned',
    })
    assert.equal(cloned.status, 200)
    assert.equal(cloned.body.ok, true)
    if (!cloned.body.ok) return
    assert.equal(cloned.body.value.path, 'cloned')
    const afterClone = await discover(baseUrl, 'session-1', 'descendants')
    const entry = afterClone.repositories.find((candidate) => candidate.relativePath === 'cloned')
    assert.ok(entry)
    assert.equal(entry.repoId, cloned.body.value.repoId)
    assert.equal(entry.containsSession, false)
  })
})

/** Run one callback against a session server created with the given directory. */
async function withSessionServerAsync(
  directory: string,
  callback: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const host = createFakeContext(directory)
  const server = routeServer(host.routes)
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    await callback(`http://127.0.0.1:${serverPort(server)}`)
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
    host.dispose()
  }
}
