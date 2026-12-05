/**
 * Route admission across both supported Host lines.
 *
 * A 0.2.2 Host ignores `auth: 'required'` and calls the handler with two
 * arguments; a 0.2.3-or-newer Host passes the admitted Peer as the third. The
 * real loopback server exercises both shapes, including the JSON refusal.
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { ConnectionService } from '../src/host/context.ts'
import { createFakeContext, routeServer, serverPort } from './support/host-server.ts'

let cwd = ''

/** One started Host: its base URL and cleanup. */
interface StartedHost {
  /** Loopback base URL. */
  readonly base: string
  /** Close the server and dispose the plugin. */
  readonly close: () => Promise<void>
}

/**
 * Start the bundle's routes with one fake Host shape.
 * @param connection - Connection service the fallback reads.
 * @param peer - Peer a 0.2.3-style Host passes; omit for a 0.2.2-style Host.
 * @returns the started Host.
 */
async function startHost(connection?: ConnectionService, peer?: unknown): Promise<StartedHost> {
  const host = createFakeContext(cwd, {}, { connection })
  const server = routeServer(host.routes, peer)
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

/**
 * Call the health route with the bundle header.
 * @param host - started Host.
 * @param headers - extra headers.
 * @returns the HTTP response.
 */
function health(host: StartedHost, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${host.base}/api/dsh-git-sidepanel/health`, {
    headers: { 'x-dsh-git-sidepanel': '1', ...headers },
  })
}

before(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-admission-'))
})

after(async () => {
  await rm(cwd, { recursive: true, force: true })
})

test('a 0.2.2 Host refusal reaches the caller before the handler body runs', async () => {
  let calls = 0
  const connection: ConnectionService = {
    requestRejection(request) {
      calls += 1
      return request.headers.authorization === 'Bearer owner' ? undefined : 401
    },
  }
  const host = await startHost(connection)
  try {
    const refused = await health(host)
    assert.equal(refused.status, 401)
    assert.deepEqual(await refused.json(), {
      ok: false,
      error: { code: 'forbidden', message: 'Request refused.' },
    })
    assert.equal(calls, 1)

    const admitted = await health(host, { authorization: 'Bearer owner' })
    assert.equal(admitted.status, 200)
    assert.deepEqual(await admitted.json(), { ok: true, service: 'dsh-git-sidepanel' })
    assert.equal(calls, 2)
  } finally {
    await host.close()
  }
})

test('a 0.2.2 Host with only admit still refuses an unadmitted request', async () => {
  const connection: ConnectionService = {
    admit(request) {
      return request.headers.authorization === 'Bearer owner' ? { peer: {} } : { rejection: 403 }
    },
  }
  const host = await startHost(connection)
  try {
    assert.equal((await health(host)).status, 403)
    assert.equal((await health(host, { authorization: 'Bearer owner' })).status, 200)
  } finally {
    await host.close()
  }
})

test('a Host that already admitted a Peer is not asked again', async () => {
  let calls = 0
  const connection: ConnectionService = {
    requestRejection() {
      calls += 1
      return 401
    },
    admit() {
      calls += 1
      return { rejection: 401 }
    },
  }
  const host = await startHost(connection, {})
  try {
    assert.equal((await health(host)).status, 200)
    assert.equal(calls, 0)
  } finally {
    await host.close()
  }
})

test('the local trust fence runs before Host admission', async () => {
  let calls = 0
  const connection: ConnectionService = {
    requestRejection() {
      calls += 1
      return 401
    },
  }
  const host = await startHost(connection)
  try {
    const response = await fetch(`${host.base}/api/dsh-git-sidepanel/health`)
    assert.equal(response.status, 403)
    assert.equal(calls, 0)
  } finally {
    await host.close()
  }
})

test('a Host without a Connection service keeps the fence-only gate', async () => {
  const host = await startHost()
  try {
    const response = await health(host)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, service: 'dsh-git-sidepanel' })
  } finally {
    await host.close()
  }
})
