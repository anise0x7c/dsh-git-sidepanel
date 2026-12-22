/**
 * Route admission metadata on the DSH 0.3 Host.
 *
 * These are pure route-registration contracts: no HTTP, DOM or Git process.
 * The WebServer enforces each route's `auth: 'required'` policy itself; the
 * handler no longer consults Connection, and the local trust fence is covered
 * by the real loopback route tests and the real-DSH Host integration suite.
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createFakeContext } from '../support/host-server.ts'

let cwd = ''

before(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-admission-unit-'))
})

after(async () => {
  await rm(cwd, { recursive: true, force: true })
})

test('the Host entry declares owner-Peer admission on both routes', () => {
  const host = createFakeContext(cwd)
  try {
    const health = host.routes.get('/api/dsh-git-sidepanel/health')
    const rpc = host.routes.get('/api/dsh-git-sidepanel/rpc')
    assert.ok(health, 'the health route is registered')
    assert.ok(rpc, 'the rpc route is registered')
    assert.equal(health.auth, 'required')
    assert.equal(rpc.auth, 'required')
  } finally {
    host.dispose()
  }
})
