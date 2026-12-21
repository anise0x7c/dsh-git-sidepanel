/**
 * Session addressing and the local trust boundary over real loopback routes.
 *
 * A Session id and a Host-assigned repository identity are addressing and
 * directory namespaces behind the owner-Peer/local trust fence, not per-Session
 * caller authorization. These tests lock both the input contract and the known
 * fact that a trusted local caller can name another Session it knows.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type {
  GitGraphRpcValues,
  OutputResult,
  RepositoriesResult,
  StatusResult,
} from '../src/shared/git.ts'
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

async function startHost(
  cwd: string,
  sessionDirectories: Readonly<Record<string, string>> = {},
): Promise<StartedHost> {
  const host = createFakeContext(cwd, {}, { sessionDirectories })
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

test('Session identity validation rejects malformed, oversized and unknown ids', async () => {
  const repository = await createRepository('validation')
  const host = await startHost(repository)
  try {
    const valid = await rpc<RepositoriesResult>(host.base, {
      sessionId: 'session-1',
      op: 'repositories',
    })
    assert.equal(valid.status, 200)
    assert.equal(valid.body.ok, true)

    for (const sessionId of ['bad session id', 's'.repeat(201), '../session-1', '', 42, null]) {
      const rejected = await rpc<unknown>(host.base, { sessionId, op: 'repositories' })
      assert.equal(rejected.status, 400, `malformed Session id ${JSON.stringify(sessionId)}`)
      assert.equal(rejected.body.ok, false)
      assert.equal(rejected.body.error.code, 'bad-request')
    }
    const missing = await rpc<unknown>(host.base, { op: 'repositories' })
    assert.equal(missing.status, 400)
    assert.equal(missing.body.ok, false)
    assert.equal(missing.body.error.code, 'bad-request')

    const unknown = await rpc<unknown>(host.base, {
      sessionId: 'session-unknown',
      op: 'repositories',
    })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.body.ok, false)
    assert.equal(unknown.body.error.code, 'session-not-found')
  } finally {
    await host.close()
  }
})

test('a Session label addresses its own directory and repository identity namespace', async () => {
  const firstRepository = await createRepository('first')
  const secondRepository = await createRepository('second')
  const host = await startHost(firstRepository, { 'session-2': secondRepository })
  try {
    const first = await discover(host.base, 'session-1')
    const second = await discover(host.base, 'session-2')
    assert.equal(first.sessionDirectory, firstRepository)
    assert.equal(second.sessionDirectory, secondRepository)
    const firstEntry = first.repositories.find((entry) => entry.containsSession)
    const secondEntry = second.repositories.find((entry) => entry.containsSession)
    assert.ok(firstEntry)
    assert.ok(secondEntry)
    assert.equal(firstEntry.root, await realpath(firstRepository))
    assert.equal(secondEntry.root, await realpath(secondRepository))

    const firstStatus = await rpc<StatusResult>(host.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: firstEntry.repoId,
    })
    const secondStatus = await rpc<StatusResult>(host.base, {
      sessionId: 'session-2',
      op: 'status',
      repoId: secondEntry.repoId,
    })
    assert.equal(firstStatus.status, 200)
    assert.equal(secondStatus.status, 200)
    assert.equal(firstStatus.body.value.repo.root, await realpath(firstRepository))
    assert.equal(secondStatus.body.value.repo.root, await realpath(secondRepository))

    // A repository identity belongs to the named Session's identity table, so
    // the other Session label treats it as foreign instead of resolving it.
    const foreignFirst = await rpc<unknown>(host.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: secondEntry.repoId,
    })
    const foreignSecond = await rpc<unknown>(host.base, {
      sessionId: 'session-2',
      op: 'status',
      repoId: firstEntry.repoId,
    })
    for (const reply of [foreignFirst, foreignSecond]) {
      assert.equal(reply.status, 404)
      assert.equal(reply.body.ok, false)
      assert.equal(reply.body.error.code, 'repository-not-found')
    }
  } finally {
    await host.close()
  }
})

test('known local trust boundary: a trusted local caller can address another Session it names', async () => {
  const firstRepository = await createRepository('trusted-first')
  const secondRepository = await createRepository('trusted-second')
  const host = await startHost(firstRepository, { 'session-2': secondRepository })
  try {
    const first = await discover(host.base, 'session-1')
    const second = await discover(host.base, 'session-2')
    const firstEntry = first.repositories.find((entry) => entry.containsSession)
    const secondEntry = second.repositories.find((entry) => entry.containsSession)
    assert.ok(firstEntry)
    assert.ok(secondEntry)

    // The same trusted local request path first addresses session-1, then names
    // session-2. The route fence is the caller boundary, not the Session id.
    await writeFile(join(secondRepository, 'only-in-session-2.txt'), 'second\n')
    const firstStatus = await rpc<StatusResult>(host.base, {
      sessionId: 'session-1',
      op: 'status',
      repoId: firstEntry.repoId,
    })
    assert.equal(firstStatus.status, 200)
    assert.equal(firstStatus.body.value.repo.root, await realpath(firstRepository))

    const crossSession = await rpc<StatusResult>(host.base, {
      sessionId: 'session-2',
      op: 'status',
      repoId: secondEntry.repoId,
    })
    assert.equal(crossSession.status, 200)
    assert.equal(crossSession.body.value.repo.root, await realpath(secondRepository))
    assert.ok(
      crossSession.body.value.files.some((entry) => entry.path === 'only-in-session-2.txt'),
      'naming session-2 reads that Session directory and repository state',
    )

    // Output entries are selected by the named label, so a trusted caller can
    // read and clear the other Session's log by naming its label as well.
    const secondLog = await rpc<OutputResult>(host.base, {
      sessionId: 'session-2',
      op: 'output',
    })
    assert.equal(secondLog.status, 200)
    assert.ok(secondLog.body.value.entries.length > 0, 'session-2 recorded its own Git work')
    const secondClear = await rpc<GitGraphRpcValues['clear-output']>(host.base, {
      sessionId: 'session-2',
      op: 'clear-output',
    })
    assert.equal(secondClear.status, 200)
    assert.equal(secondClear.body.ok, true)
    assert.deepEqual(
      (await rpc<OutputResult>(host.base, { sessionId: 'session-2', op: 'output' })).body.value
        .entries,
      [],
    )

    const firstLog = await rpc<OutputResult>(host.base, {
      sessionId: 'session-1',
      op: 'output',
    })
    assert.ok(
      firstLog.body.value.entries.length > 0,
      'clearing the label the caller named leaves the other label intact',
    )
  } finally {
    await host.close()
  }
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

  // A new plugin instance has its own identity directory. The same repository
  // is rediscovered with a fresh identity, and the identity the earlier
  // instance issued is rejected instead of naming any repository here.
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
