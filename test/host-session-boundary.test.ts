/**
 * Repository identity reissue across plugin instances over real loopback
 * routes, behind the owner-Peer/local trust fence.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type { RepositoriesResult, StatusResult } from '../src/shared/git.ts'
import { createFakeContext, routeServer, serverPort } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/** Create a real repository with one committed file and a fixed identity. */
async function createRepository(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Session Boundary Test')
  await git(directory, 'config', 'user.email', 'boundary@example.test')
  await writeFile(join(directory, `${name}.txt`), `${name}\n`)
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', `${name} commit`)
  return directory
}

/** One RPC reply plus the HTTP status the test server answered. */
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

/** One started fake Host: its base URL and cleanup. */
interface StartedHost {
  /** Loopback base URL. */
  readonly base: string
  /** Close the server and dispose the plugin. */
  readonly close: () => Promise<void>
}

async function startHost(cwd: string): Promise<StartedHost> {
  const host = createFakeContext(cwd)
  const server = routeServer(host.routes)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    base: `http://127.0.0.1:${serverPort(server)}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      host.dispose()
    },
  }
}

async function discover(baseUrl: string, sessionId: string): Promise<RepositoriesResult> {
  const reply = await rpc<RepositoriesResult>(baseUrl, { sessionId, op: 'repositories' })
  assert.equal(reply.status, 200)
  assert.equal(reply.body.ok, true)
  return reply.body.value
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-session-boundary-'))
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('a new plugin instance issues fresh identities and rejects the old one', async () => {
  const repository = await createRepository('reissued')
  const root = await realpath(repository)
  let oldId = ''
  const first = await startHost(repository)
  try {
    const listed = await discover(first.base, 'session-1')
    const entry = listed.repositories.find((candidate) => candidate.containsSession)
    assert.ok(entry)
    oldId = entry.repoId
    const status = await rpc<StatusResult>(first.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: oldId,
    })
    assert.equal(status.status, 200)
    assert.equal(status.body.ok, true)
  } finally {
    await first.close()
  }

  // A new plugin instance has its own identity key. The same repository is
  // rediscovered with a fresh identity, and the identity the earlier instance
  // issued is rejected instead of naming any repository here.
  const second = await startHost(repository)
  try {
    const listed = await discover(second.base, 'session-1')
    const entry = listed.repositories.find((candidate) => candidate.containsSession)
    assert.ok(entry)
    assert.equal(entry.root, root)
    assert.notEqual(entry.repoId, oldId)
    const stale = await rpc<unknown>(second.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: oldId,
    })
    assert.equal(stale.status, 404)
    assert.equal(stale.body.ok, false)
    if (!stale.body.ok) assert.equal(stale.body.error.code, 'repository-not-found')
    const fresh = await rpc<StatusResult>(second.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: entry.repoId,
    })
    assert.equal(fresh.status, 200)
    assert.equal(fresh.body.ok, true)
    if (fresh.body.ok) assert.equal(fresh.body.value.repo.root, root)
  } finally {
    await second.close()
  }
})
