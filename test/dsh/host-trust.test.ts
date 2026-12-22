/**
 * Real-DSH Host trust-fence integration tests.
 *
 * One isolated DSH instance serves the built bundle. Requests exercise the
 * Host's owner admission, the plugin's local trust fence, method rules, body
 * limits and the ordering guarantee that an untrusted request is refused before
 * its body is read or any Git command runs.
 */
import assert from 'node:assert/strict'
import { type ClientRequest, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { test } from '@playwright/test'
import type { OutputEntry, OutputResult, StatusResult } from '../../src/shared/git.ts'
import {
  cleanupDshTest,
  containingRepository,
  discoverRepositories,
  openWorkspaceSession,
  waitForPlugin,
} from './support/checks.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

const CHANNELS = ['git', 'commit', 'plugin'] as const
const FORBIDDEN = {
  ok: false,
  error: { code: 'forbidden', message: 'Request refused.' },
}

let dsh: DshTestInstance | undefined
const repos: GitRepo[] = []
let sessionId = ''
let repoId = ''

function requireDsh(): DshTestInstance {
  assert.ok(dsh !== undefined, 'the real DSH instance is running')
  return dsh
}

/** One complete raw HTTP response. */
interface RawHttpResult {
  readonly status: number
  readonly headers: IncomingHttpHeaders
  readonly body: string
}

/**
 * Send one request with full control over the Host header and headers.
 * @param path - request path on the DSH instance.
 * @param options - method, headers and optional body.
 * @returns status, headers and UTF-8 body.
 */
function rawHttp(
  path: string,
  options: {
    readonly method?: string
    readonly headers?: Record<string, string>
    readonly body?: string
  } = {},
): Promise<RawHttpResult> {
  const current = requireDsh()
  const url = new URL(current.baseUrl)
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (options.body !== undefined && headers['content-length'] === undefined) {
    headers['content-length'] = String(Buffer.byteLength(options.body))
  }
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        path,
        method: options.method ?? 'GET',
        headers,
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    request.on('error', reject)
    if (options.body !== undefined) request.write(options.body)
    request.end()
  })
}

/**
 * Trusted headers for a raw request with optional overrides.
 * @param extra - headers to add or replace.
 * @returns cookie, bundle header and overrides.
 */
function trustedHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const current = requireDsh()
  return {
    cookie: current.cookie,
    'x-dsh-git-sidepanel': '1',
    ...extra,
  }
}

/**
 * Hold a request body open and expect the plugin to refuse before the body ends.
 * @param path - RPC path.
 * @param headers - request headers, without the bundle trust header.
 * @param partialBody - initial bytes of a body that is never completed.
 * @param timeoutMs - maximum time to wait for the refusal.
 * @returns the early response.
 */
function requestWithHeldBody(
  path: string,
  headers: Record<string, string>,
  partialBody: string,
  timeoutMs = 3000,
): Promise<RawHttpResult> {
  const current = requireDsh()
  const url = new URL(current.baseUrl)
  return new Promise((resolve, reject) => {
    let settled = false
    let request: ClientRequest | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (result: RawHttpResult): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      request?.destroy()
      resolve(result)
    }
    const fail = (error: Error): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      request?.destroy()
      reject(error)
    }
    request = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        path,
        method: 'POST',
        headers: {
          ...headers,
          'content-type': 'application/json',
          'content-length': '1000000',
        },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          finish({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    request.on('error', (error: Error) => {
      fail(error)
    })
    timer = setTimeout(() => {
      fail(new Error(`the plugin did not refuse an incomplete body within ${timeoutMs}ms`))
    }, timeoutMs)
    request.write(partialBody)
  })
}

/**
 * Read one output channel of the fixture Session.
 * @param channel - output channel name.
 * @returns retained entries after cursor zero.
 */
async function readChannel(channel: (typeof CHANNELS)[number]): Promise<readonly OutputEntry[]> {
  const result = await requireDsh().rpcValue<OutputResult>('output', { sessionId, channel })
  return result.entries
}

/**
 * Clear all three output channels of the fixture Session.
 */
async function clearChannels(): Promise<void> {
  for (const channel of CHANNELS) {
    await requireDsh().rpcValue('clear-output', { sessionId, channel })
  }
}

test.beforeAll(async () => {
  const current = await startDsh()
  dsh = current
  await waitForPlugin(current)
  const repository = await createGitRepo({ name: 'trust-fence' })
  repos.push(repository)
  await repository.writeFile('tracked.txt', 'base\n')
  await repository.stage()
  await repository.commit('tracked change')
  await repository.writeFile('tracked.txt', 'modified\n')
  const opened = await openWorkspaceSession(current, repository.dir)
  sessionId = opened.sessionId
  const discovered = await discoverRepositories(current, sessionId)
  repoId = containingRepository(discovered).repoId
})

test.afterAll(async () => {
  await cleanupDshTest(dsh, repos)
})

test('Host admission refuses requests without an owner cookie before the plugin runs', async () => {
  const current = requireDsh()
  const health = await current.raw('/api/dsh-git-sidepanel/health', { cookie: false })
  assert.equal(health.status, 401)
  await health.text()
  const rpc = await current.raw('/api/dsh-git-sidepanel/rpc', {
    cookie: false,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId, op: 'repositories' }),
  })
  assert.equal(rpc.status, 401)
  await rpc.text()
  const invalidCookie = await rawHttp('/api/dsh-git-sidepanel/health', {
    headers: { cookie: 'dsh-auth-test=invalid', 'x-dsh-git-sidepanel': '1' },
  })
  assert.equal(invalidCookie.status, 401)
  assert.equal(invalidCookie.body, 'unauthorized')
})

test('the local trust fence rejects missing markers, foreign origins and forwarding headers', async () => {
  const current = requireDsh()
  const untrusted = await current.raw('/api/dsh-git-sidepanel/health', { trust: false })
  assert.equal(untrusted.status, 403)
  assert.deepEqual(await untrusted.json(), FORBIDDEN)

  for (const value of ['0', 'true', '2', '']) {
    const response = await rawHttp('/api/dsh-git-sidepanel/health', {
      headers: { cookie: current.cookie, 'x-dsh-git-sidepanel': value },
    })
    assert.equal(response.status, 403, `trust header ${JSON.stringify(value)}`)
    assert.deepEqual(JSON.parse(response.body), FORBIDDEN)
  }

  for (const origin of ['http://127.0.0.1:1', 'http://evil.invalid']) {
    const response = await current.raw('/api/dsh-git-sidepanel/health', { origin })
    assert.equal(response.status, 403, `origin ${origin}`)
    await response.text()
  }
  const matchingOrigin = await current.raw('/api/dsh-git-sidepanel/health', {
    headers: { 'sec-fetch-site': 'same-origin' },
  })
  assert.equal(matchingOrigin.status, 200)
  await matchingOrigin.text()

  const crossSite = await current.raw('/api/dsh-git-sidepanel/health', {
    headers: { 'sec-fetch-site': 'cross-site' },
  })
  assert.equal(crossSite.status, 403)
  await crossSite.text()
  const sameSite = await current.raw('/api/dsh-git-sidepanel/health', {
    headers: { 'sec-fetch-site': 'same-site' },
  })
  assert.equal(sameSite.status, 403)
  assert.deepEqual(await sameSite.json(), FORBIDDEN)

  for (const host of ['example.com', 'evil.example:8080', 'bad host']) {
    const response = await rawHttp('/api/dsh-git-sidepanel/health', {
      headers: trustedHeaders({ host }),
    })
    assert.equal(response.status, 403, `Host ${JSON.stringify(host)}`)
  }

  for (const header of ['x-forwarded-for', 'cf-connecting-ip']) {
    const response = await current.raw('/api/dsh-git-sidepanel/health', {
      headers: { [header]: '203.0.113.9' },
    })
    assert.equal(response.status, 403, `${header} is refused`)
    assert.deepEqual(await response.json(), FORBIDDEN)
  }
})

test('the trust fence refuses before reading a body or checking the method', async () => {
  const current = requireDsh()
  const startedAt = Date.now()
  const early = await requestWithHeldBody(
    '/api/dsh-git-sidepanel/rpc',
    { cookie: current.cookie },
    '{"op":',
  )
  assert.equal(early.status, 403)
  assert.deepEqual(JSON.parse(early.body), FORBIDDEN)
  assert.ok(Date.now() - startedAt < 3000, 'the refusal did not wait for the body')

  const get = await current.raw('/api/dsh-git-sidepanel/rpc', { method: 'GET', trust: false })
  assert.equal(get.status, 403)
  assert.deepEqual(await get.json(), FORBIDDEN)

  const postHealth = await current.raw('/api/dsh-git-sidepanel/health', {
    method: 'POST',
    trust: false,
  })
  assert.equal(postHealth.status, 403)
  assert.deepEqual(await postHealth.json(), FORBIDDEN)

  const malformed = await current.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"op":',
    trust: false,
  })
  assert.equal(malformed.status, 403)
  assert.deepEqual(await malformed.json(), FORBIDDEN)
})

test('route methods are restricted and the health route answers HEAD', async () => {
  const current = requireDsh()
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const response = await current.raw('/api/dsh-git-sidepanel/rpc', { method })
    assert.equal(response.status, 405, `rpc ${method}`)
    assert.equal(response.headers.get('allow'), 'POST')
    assert.equal(await response.text(), '')
  }
  const rpcHead = await current.raw('/api/dsh-git-sidepanel/rpc', { method: 'HEAD' })
  assert.equal(rpcHead.status, 405)
  assert.equal(rpcHead.headers.get('allow'), 'POST')
  assert.equal(await rpcHead.text(), '')

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const response = await current.raw('/api/dsh-git-sidepanel/health', { method })
    assert.equal(response.status, 405, `health ${method}`)
    assert.equal(response.headers.get('allow'), 'GET, HEAD')
    assert.equal(await response.text(), '')
  }

  const expectedBody = JSON.stringify({ ok: true, service: 'dsh-git-sidepanel' })
  const head = await current.raw('/api/dsh-git-sidepanel/health', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-type'), 'application/json; charset=utf-8')
  assert.equal(head.headers.get('cache-control'), 'no-store')
  assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(expectedBody)))
  assert.equal(await head.text(), '')

  const get = await current.raw('/api/dsh-git-sidepanel/health', { method: 'GET' })
  assert.equal(get.status, 200)
  assert.equal(await get.text(), expectedBody)
})

test('malformed, non-object and oversized JSON bodies fail with a stable bad-request code', async () => {
  const current = requireDsh()
  const expected = {
    ok: false,
    error: { code: 'bad-request', message: 'A JSON object body is required.' },
  }
  for (const body of ['', '{', 'not json', '[]', 'null', '"text"', '123', 'true']) {
    const response = await current.raw('/api/dsh-git-sidepanel/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    })
    assert.equal(response.status, 400, `body ${JSON.stringify(body)}`)
    assert.deepEqual(await response.json(), expected)
  }

  const oversizedBody = JSON.stringify({
    sessionId,
    op: 'repositories',
    padding: 'x'.repeat(1024 * 1024),
  })
  assert.ok(Buffer.byteLength(oversizedBody) > 1024 * 1024)
  const oversized = await current.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: oversizedBody,
  })
  assert.equal(oversized.status, 400)
  assert.deepEqual(await oversized.json(), expected)

  const health = await current.health()
  assert.equal(health.status, 200)
})

test('refused requests run no repository work and leave every output channel empty', async () => {
  const current = requireDsh()
  await clearChannels()
  for (const channel of CHANNELS) {
    assert.deepEqual(await readChannel(channel), [], `${channel} channel starts empty`)
  }

  const statusPayload = JSON.stringify({ sessionId, repoId, op: 'status' })
  const untrusted = await current.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: statusPayload,
    trust: false,
  })
  assert.equal(untrusted.status, 403)
  await untrusted.text()

  const crossOrigin = await rawHttp('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: trustedHeaders({
      'content-type': 'application/json',
      origin: 'http://127.0.0.1:1',
    }),
    body: statusPayload,
  })
  assert.equal(crossOrigin.status, 403)

  const unknownSession = await current.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: 'no-such-session-for-fence', repoId, op: 'status' }),
    trust: false,
  })
  assert.equal(unknownSession.status, 403)
  await unknownSession.text()

  const malformed = await current.raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"op":',
    trust: false,
  })
  assert.equal(malformed.status, 403)
  await malformed.text()

  for (const channel of CHANNELS) {
    assert.deepEqual(await readChannel(channel), [], `${channel} channel stayed empty`)
  }

  const status = await current.rpc<StatusResult>('status', { sessionId, repoId })
  assert.equal(status.status, 200)
  assert.ok(status.body.ok)
  const entries = await readChannel('git')
  assert.ok(entries.length > 0, 'the trusted status call recorded Git work')
  assert.ok(entries.some((entry) => entry.message.includes('git status')))

  await clearChannels()
  for (const channel of CHANNELS) {
    assert.deepEqual(await readChannel(channel), [], `${channel} channel clears`)
  }
})
