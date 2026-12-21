/**
 * Host repository discovery, stateless authenticated identities and
 * repository-addressed operations over real temporary Git fixtures.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { MAX_REPO_ID_LENGTH, MAX_REPOSITORY_IDS } from '../src/host/validation.ts'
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

async function discover(baseUrl: string, sessionId: string): Promise<RepositoriesResult> {
  const reply = await rpc<RepositoriesResult>(baseUrl, { sessionId, op: 'repositories' })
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
          const discovered = await discover(baseUrl, 'session-1')
          assert.equal(discovered.sessionDirectory, sessionDirectory)
          assert.equal(discovered.truncated, false)
          assert.deepEqual(
            discovered.repositories.map((entry) => entry.relativePath),
            ['..', 'alpha', 'zeta', 'zeta/grandchild'],
            'entries sort by their path relative to the Session directory',
          )
          const containing = entryByRoot(discovered, outerReal)
          assert.equal(containing.root, outerReal)
          assert.equal(containing.name, basename(outer))
          assert.equal(containing.relativePath, '..')
          assert.equal(containing.containsSession, true)
          assert.equal(containing.kind, 'repository')
          assert.equal(typeof containing.repoId, 'string')
          assert.equal(entryByRoot(discovered, middleReal).containsSession, false)
          assert.equal(entryByRoot(discovered, alphaReal).relativePath, 'alpha')
          assert.equal(entryByRoot(discovered, nestedReal).relativePath, 'zeta/grandchild')

          const repeated = await discover(baseUrl, 'session-1')
          for (const entry of discovered.repositories) {
            assert.equal(entryByRoot(repeated, entry.root).repoId, entry.repoId)
          }
          assert.equal(new Set(discovered.repositories.map((entry) => entry.repoId)).size, 4)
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
  await symlink(outside, join(sessionDirectory, 'linked-outside'), 'dir')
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
          const result = await discover(baseUrl, 'session-1')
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
          const posixRoots = roots.map((root) => root.split('\\').join('/'))
          assert.ok(!posixRoots.some((root) => root.includes('/node_modules/')))
          assert.ok(!posixRoots.some((root) => root.includes('/a/b/c/d/e')))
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
          const repositories = await discover(baseUrl, 'session-1')
          assert.equal(repositories.repositories.length, 50)
          assert.equal(repositories.truncated, true)
          assert.equal(repositories.repositories[0]?.relativePath, 'repo-00')
          assert.equal(repositories.repositories.at(-1)?.relativePath, 'repo-49')

          const directories = await discover(baseUrl, 'session-2')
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
          const discoveredA = await discover(baseUrl, 'session-1')
          const discoveredB = await discover(baseUrl, 'session-2')
          const idA = discoveredA.repositories[0]?.repoId
          const idB = discoveredB.repositories[0]?.repoId
          assert.ok(idA && idB)
          assert.notEqual(idA, idB)
          assert.match(idA, /^[A-Za-z0-9_-]+$/)
          assert.ok(!idA.includes(repoAReal), 'the identity does not carry the root path')
          assert.ok(!idA.includes(basename(repoA)), 'the identity does not carry the root name')
          const rawA = Buffer.from(idA, 'base64url')
          assert.equal(rawA.includes(Buffer.from(repoAReal, 'utf8')), false)
          assert.equal(rawA.includes(Buffer.from(basename(repoA), 'utf8')), false)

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
          const rediscovered = await discover(baseUrl, 'session-1')
          const fresh = entryByRoot(rediscovered, repoAReal).repoId
          assert.equal(
            fresh,
            idA,
            'the same canonical root keeps its identity for this plugin instance',
          )
          const restored = await rpc<StatusResult>(baseUrl, {
            sessionId: 'session-1',
            op: 'status',
            repoId: idA,
          })
          assert.equal(restored.status, 200)
          assert.equal(restored.body.ok, true)
          if (restored.body.ok) assert.equal(restored.body.value.repo.root, repoAReal)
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

test('identities are deterministic per Session, opaque and reject tampering and other instances', async () => {
  const repository = await createRepository(tmpRoot, 'opaque')
  const root = await realpath(repository)
  let firstId = ''
  const firstHost = createFakeContext(
    repository,
    {},
    {
      sessionDirectories: { 'session-2': repository },
    },
  )
  await withHostServer(firstHost, async (baseUrl) => {
    const listed = await discover(baseUrl, 'session-1')
    const repeated = await discover(baseUrl, 'session-1')
    const entry = entryByRoot(listed, root)
    firstId = entry.repoId
    assert.ok(firstId)
    assert.equal(
      entryByRoot(repeated, root).repoId,
      firstId,
      'repeated discovery returns the same identity',
    )
    assert.equal(firstId.includes(root), false)
    assert.equal(firstId.includes(basename(repository)), false)
    const raw = Buffer.from(firstId, 'base64url')
    assert.equal(raw.includes(Buffer.from(root, 'utf8')), false)
    assert.equal(raw.includes(Buffer.from(basename(repository), 'utf8')), false)

    const otherSession = await discover(baseUrl, 'session-2')
    const other = entryByRoot(otherSession, root)
    assert.notEqual(
      other.repoId,
      firstId,
      'the Session identity is bound into the repository identity',
    )
    const cross = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-2',
      op: 'status',
      repoId: firstId,
    })
    assert.equal(cross.status, 404)
    assert.equal(cross.body.ok, false)
    if (!cross.body.ok) assert.equal(cross.body.error.code, 'repository-not-found')

    const ownFirst = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: firstId,
    })
    const ownSecond = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-2',
      op: 'status',
      repoId: other.repoId,
    })
    assert.equal(ownFirst.status, 200)
    assert.equal(ownSecond.status, 200)
    if (ownFirst.body.ok) assert.equal(ownFirst.body.value.repo.root, root)
    if (ownSecond.body.ok) assert.equal(ownSecond.body.value.repo.root, root)

    const middle = Math.floor(firstId.length / 2)
    const flipped = `${firstId.slice(0, middle)}${firstId[middle] === 'A' ? 'B' : 'A'}${firstId.slice(middle + 1)}`
    const tamperedIds = [flipped, firstId.slice(0, -1), `${firstId}A`]
    for (const repoId of tamperedIds) {
      const tampered = await rpc<StatusResult>(baseUrl, {
        sessionId: 'session-1',
        op: 'status',
        repoId,
      })
      assert.equal(tampered.status, 404)
      assert.equal(tampered.body.ok, false)
      if (!tampered.body.ok) assert.equal(tampered.body.error.code, 'repository-not-found')
    }
  })

  const secondHost = createFakeContext(repository)
  await withHostServer(secondHost, async (baseUrl) => {
    const listed = await discover(baseUrl, 'session-1')
    const entry = entryByRoot(listed, root)
    assert.notEqual(entry.repoId, firstId)
    const stale = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: firstId,
    })
    assert.equal(stale.status, 404)
    assert.equal(stale.body.ok, false)
    if (!stale.body.ok) assert.equal(stale.body.error.code, 'repository-not-found')
    const fresh = await rpc<StatusResult>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: entry.repoId,
    })
    assert.equal(fresh.status, 200)
    assert.equal(fresh.body.ok, true)
    if (fresh.body.ok) assert.equal(fresh.body.value.repo.root, root)
  })
})

test('the identity length and batch limits keep a full sync-states batch within the body bound', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'identity-limits-'))
  const host = createFakeContext(sessionDirectory)
  await withHostServer(host, async (baseUrl) => {
    const maximal = (index: number): string => {
      const suffix = index.toString(36).padStart(4, '0')
      return `${'A'.repeat(MAX_REPO_ID_LENGTH - suffix.length)}${suffix}`
    }
    const ids = Array.from({ length: MAX_REPOSITORY_IDS }, (_value, index) => maximal(index))
    const sync = await rpc<{ actions: unknown[] }>(baseUrl, {
      sessionId: 'session-1',
      op: 'repository-sync-states',
      repoIds: ids,
    })
    assert.equal(sync.status, 200, 'a full batch of maximal identities fits the body bound')
    assert.equal(sync.body.ok, true)
    if (sync.body.ok) assert.deepEqual(sync.body.value.actions, [])

    const tooMany = await rpc<unknown>(baseUrl, {
      sessionId: 'session-1',
      op: 'repository-sync-states',
      repoIds: [...ids, maximal(MAX_REPOSITORY_IDS)],
    })
    assert.equal(tooMany.status, 400)
    assert.equal(tooMany.body.ok, false)
    if (!tooMany.body.ok) assert.equal(tooMany.body.error.code, 'bad-request')

    const oversized = await rpc<unknown>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: 'A'.repeat(MAX_REPO_ID_LENGTH + 1),
    })
    assert.equal(oversized.status, 400)
    assert.equal(oversized.body.ok, false)
    if (!oversized.body.ok) assert.equal(oversized.body.error.code, 'bad-request')

    const longest = await rpc<unknown>(baseUrl, {
      sessionId: 'session-1',
      op: 'status',
      repoId: maximal(0),
    })
    assert.equal(longest.status, 404)
    assert.equal(longest.body.ok, false)
    if (!longest.body.ok) assert.equal(longest.body.error.code, 'repository-not-found')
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
          const result = await discover(baseUrl, 'session-1')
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
            entries: [{ path: 'only-a.txt' }],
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
          const result = await discover(baseUrl, 'session-1')
          const a = entryByRoot(result, await realpath(repoA))
          const b = entryByRoot(result, await realpath(repoB))
          const panel = 'git-panel-scoped'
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
            repoId: b.repoId,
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

test('watch subscriptions are keyed by Session and panel and ignore mismatched releases', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'watch-isolation-'))
  const shared = await createRepository(sessionDirectory, 'shared')
  const sharedReal = await realpath(shared)
  const host = createFakeContext(
    sessionDirectory,
    {},
    {
      sessionDirectories: { 'session-2': shared },
    },
  )
  await withHostServer(host, async (baseUrl) => {
    const first = await discover(baseUrl, 'session-1')
    const second = await discover(baseUrl, 'session-2')
    const firstEntry = entryByRoot(first, sharedReal)
    const secondEntry = entryByRoot(second, sharedReal)
    const panel = 'git-panel-shared'

    const firstWatch = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: firstEntry.repoId,
      panel,
    })
    const secondWatch = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-2',
      op: 'watch',
      repoId: secondEntry.repoId,
      panel,
    })
    assert.equal(firstWatch.body.ok, true)
    assert.equal(secondWatch.body.ok, true)

    await writeFile(join(shared, 'file.txt'), 'changed\n')
    const moved = await waitForWatch(
      baseUrl,
      'session-1',
      firstEntry.repoId,
      panel,
      (state) => state.worktree > 0,
    )
    assert.ok(moved.worktree > 0)

    // Another Session's release and a mismatched target are no-ops.
    const foreign = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-2',
      op: 'unwatch',
      panel,
      repoId: firstEntry.repoId,
    })
    assert.equal(foreign.status, 200)
    assert.equal(foreign.body.ok, true)
    await writeFile(join(shared, 'file.txt'), 'changed again\n')
    await waitForWatch(
      baseUrl,
      'session-1',
      firstEntry.repoId,
      panel,
      (state) => state.worktree > moved.worktree,
    )

    // Malformed panel and Session envelopes are rejected before the registry.
    const badPanel = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: firstEntry.repoId,
      panel: 'panel-1',
    })
    assert.equal(badPanel.status, 400)
    assert.equal(badPanel.body.ok, false)
    if (!badPanel.body.ok) assert.equal(badPanel.body.error.code, 'bad-request')
    const oversizedPanel = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: firstEntry.repoId,
      panel: `git-panel-${'a'.repeat(71)}`,
    })
    assert.equal(oversizedPanel.status, 400)
    assert.equal(oversizedPanel.body.ok, false)
    const badSession = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'bad session id',
      op: 'unwatch',
      panel,
      repoId: firstEntry.repoId,
    })
    assert.equal(badSession.status, 400)
    assert.equal(badSession.body.ok, false)
    if (!badSession.body.ok) assert.equal(badSession.body.error.code, 'bad-request')
    const oversizedSession = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 's'.repeat(201),
      op: 'unwatch',
      panel,
      repoId: firstEntry.repoId,
    })
    assert.equal(oversizedSession.status, 400)
    assert.equal(oversizedSession.body.ok, false)
    const badTarget = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-1',
      op: 'unwatch',
      panel,
      repoId: '',
    })
    assert.equal(badTarget.status, 400)
    assert.equal(badTarget.body.ok, false)
    if (!badTarget.body.ok) assert.equal(badTarget.body.error.code, 'bad-request')

    // A release without a subscription target is a no-op, not a wildcard.
    const noTarget = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-1',
      op: 'unwatch',
      panel,
    })
    assert.equal(noTarget.status, 200)
    assert.equal(noTarget.body.ok, true)
    const beforeThird = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: firstEntry.repoId,
      panel,
    })
    assert.equal(beforeThird.body.ok, true)
    const beforeThirdValue = beforeThird.body.ok ? beforeThird.body.value : null
    assert.ok(beforeThirdValue)
    await writeFile(join(shared, 'file.txt'), 'third change\n')
    await waitForWatch(
      baseUrl,
      'session-1',
      firstEntry.repoId,
      panel,
      (state) => state.worktree > beforeThirdValue.worktree,
    )

    // Session 2 still keeps its own subscription; releasing it leaves Session 1.
    await rpc(baseUrl, {
      sessionId: 'session-2',
      op: 'unwatch',
      panel,
      repoId: secondEntry.repoId,
    })
    const remaining = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: firstEntry.repoId,
      panel,
    })
    assert.equal(remaining.body.ok, true)
    if (remaining.body.ok) assert.equal(remaining.body.value.watching, true)
  })
})

test('a late release for the previous repository leaves the new subscription watched', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'watch-stale-'))
  const repoA = await createRepository(sessionDirectory, 'alpha')
  const repoB = await createRepository(sessionDirectory, 'beta')
  const host = createFakeContext(sessionDirectory)
  await withHostServer(host, async (baseUrl) => {
    const result = await discover(baseUrl, 'session-1')
    const a = entryByRoot(result, await realpath(repoA))
    const b = entryByRoot(result, await realpath(repoB))
    const panel = 'git-panel-switch'

    const watchA = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: a.repoId,
      panel,
    })
    assert.equal(watchA.body.ok, true)
    const watchB = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: b.repoId,
      panel,
    })
    assert.equal(watchB.body.ok, true)
    if (!watchB.body.ok) return
    const baseline = watchB.body.value

    const late = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-1',
      op: 'unwatch',
      panel,
      repoId: a.repoId,
    })
    assert.equal(late.status, 200)
    assert.equal(late.body.ok, true)

    await writeFile(join(repoB, 'file.txt'), 'changed b\n')
    const moved = await waitForWatch(
      baseUrl,
      'session-1',
      b.repoId,
      panel,
      (state) => state.worktree > baseline.worktree,
    )
    assert.ok(moved.worktree > baseline.worktree)

    const released = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-1',
      op: 'unwatch',
      panel,
      repoId: b.repoId,
    })
    assert.equal(released.status, 200)
    assert.equal(released.body.ok, true)
  })
})

test('unwatch releases a subscription after the Session directory disappears', async () => {
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'watch-gone-'))
  const repo = await createRepository(sessionDirectory, 'repo')
  const repoReal = await realpath(repo)
  const sessionSubdirectory = join(repo, 'session-sub')
  await mkdir(sessionSubdirectory)
  const host = createFakeContext(sessionSubdirectory)
  await withHostServer(host, async (baseUrl) => {
    const result = await discover(baseUrl, 'session-1')
    const entry = entryByRoot(result, repoReal)
    const panel = 'git-panel-gone'
    const initial = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: entry.repoId,
      panel,
    })
    assert.equal(initial.body.ok, true)
    await writeFile(join(repo, 'file.txt'), 'changed\n')
    await waitForWatch(baseUrl, 'session-1', entry.repoId, panel, (state) => state.worktree > 0)

    await rm(sessionSubdirectory, { recursive: true, force: true })
    const removed = await rpc<{ ok: true }>(baseUrl, {
      sessionId: 'session-1',
      op: 'unwatch',
      panel,
      repoId: entry.repoId,
    })
    assert.equal(removed.status, 200)
    assert.equal(removed.body.ok, true)

    await mkdir(sessionSubdirectory)
    const fresh = await rpc<WatchState>(baseUrl, {
      sessionId: 'session-1',
      op: 'watch',
      repoId: entry.repoId,
      panel,
    })
    assert.equal(fresh.body.ok, true)
    if (fresh.body.ok) {
      assert.deepEqual(fresh.body.value, { watching: true, worktree: 0, references: 0 })
    }
  })
})

test('clone and init return addressable repository identities', async () => {
  const source = await createRepository(tmpRoot, 'clone-source')
  const sessionDirectory = await mkdtemp(join(tmpRoot, 'create-session-'))
  await withSessionServerAsync(sessionDirectory, async (baseUrl) => {
    const before = await discover(baseUrl, 'session-1')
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
    const afterInit = await discover(baseUrl, 'session-1')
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
    const afterClone = await discover(baseUrl, 'session-1')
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

/** Run one callback against an already-created Host context, disposing it afterwards. */
async function withHostServer(
  host: ReturnType<typeof createFakeContext>,
  callback: (baseUrl: string) => Promise<void>,
): Promise<void> {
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
