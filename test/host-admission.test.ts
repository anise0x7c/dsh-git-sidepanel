/**
 * Route admission on the supported DSH 0.3 Host line.
 *
 * A 0.3 Host applies each route's `auth: 'required'` policy before dispatch
 * and passes the admitted owner Peer to the handler; the handler then applies
 * the local trust fence before any method check or body read. The real loopback
 * server exercises the route metadata, the admitted-Peer path and the fence.
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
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
 * Start the bundle's routes with the 0.3 owner-Peer admission shape.
 * @param peer - Admitted Peer the Host passes to each handler.
 * @returns the started Host.
 */
async function startHost(peer: unknown = { principal: 'owner' }): Promise<StartedHost> {
  const host = createFakeContext(cwd, {})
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

test('both routes require Host owner-Peer admission before dispatch', () => {
  const host = createFakeContext(cwd)
  try {
    for (const path of ['/api/dsh-git-sidepanel/health', '/api/dsh-git-sidepanel/rpc']) {
      const route = host.routes.get(path)
      assert.ok(route, `${path} is registered`)
      assert.equal(route.auth, 'required', `${path} declares auth: required`)
    }
  } finally {
    host.dispose()
  }
})

test('a trusted request is served after the Host admits an owner Peer', async () => {
  const host = await startHost()
  try {
    const response = await health(host)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, service: 'dsh-git-sidepanel' })
  } finally {
    await host.close()
  }
})

test('the local trust fence refuses an admitted request without the bundle header', async () => {
  const host = await startHost()
  try {
    const response = await fetch(`${host.base}/api/dsh-git-sidepanel/health`)
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), {
      ok: false,
      error: { code: 'forbidden', message: 'Request refused.' },
    })
  } finally {
    await host.close()
  }
})

test('the trust fence refuses a request before reading the RPC body', async () => {
  const host = await startHost()
  try {
    const response = await fetch(`${host.base}/api/dsh-git-sidepanel/rpc`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner' },
      body: 'not-json',
    })
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), {
      ok: false,
      error: { code: 'forbidden', message: 'Request refused.' },
    })
  } finally {
    await host.close()
  }
})
