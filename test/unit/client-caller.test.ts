/**
 * Direct unit tests for the browser RPC caller: signal forwarding, hard
 * timeout, cancellation and repository identity binding. The global fetch
 * stand-in is restored after every test.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bindRepository,
  bindRepositoryTarget,
  CALL_CANCELLED_CODE,
  CALL_TIMEOUT_CODE,
  createCaller,
  DEFAULT_CALL_TIMEOUT_MS,
} from '../../src/client/data/caller.ts'

/** One request init captured by the fetch stand-in. */
interface CapturedInit {
  readonly signal?: AbortSignal
  readonly body: string
}

/**
 * Replace global fetch for one test and restore it afterwards.
 * @param implementation - fetch stand-in.
 * @param run - test body receiving captured initializers.
 */
async function withFetch(
  implementation: (url: string, init: CapturedInit) => Promise<Response>,
  run: (captured: CapturedInit[]) => Promise<void>,
): Promise<void> {
  const original = globalThis.fetch
  const captured: CapturedInit[] = []
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const capturedInit: CapturedInit = {
      ...(init?.signal === undefined || init.signal === null ? {} : { signal: init.signal }),
      body: String(init?.body ?? ''),
    }
    captured.push(capturedInit)
    return implementation(String(url), capturedInit)
  }) as typeof fetch
  try {
    await run(captured)
  } finally {
    globalThis.fetch = original
  }
}

/** A successful JSON RPC response carrying one value. */
function okResponse(value: unknown): Response {
  return new Response(JSON.stringify({ ok: true, value }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

test('the default timeout outlasts the longest Host command bound', () => {
  assert.ok(DEFAULT_CALL_TIMEOUT_MS > 240_000)
})

test('a successful request returns the value and passes its AbortSignal through', async () => {
  const call = createCaller('session-1')
  const controller = new AbortController()
  await withFetch(
    async () => okResponse({ repositories: [] }),
    async (captured) => {
      const value = await call('repositories', undefined, {
        signal: controller.signal,
        timeout: 5_000,
      })
      assert.deepEqual(value, { repositories: [] })
      assert.equal(captured.length, 1)
      assert.equal(captured[0]?.signal instanceof AbortSignal, true)
      assert.equal(captured[0]?.signal?.aborted, false)
      assert.deepEqual(JSON.parse(captured[0]?.body ?? '{}'), {
        sessionId: 'session-1',
        op: 'repositories',
      })
    },
  )
})

test('an AbortSignal cancels an in-flight request with a stable code', async () => {
  const call = createCaller('session-1')
  const controller = new AbortController()
  await withFetch(
    async (_url, init) =>
      new Promise<Response>(() => {
        init.signal?.addEventListener('abort', () => {
          // The caller race rejects even when a transport delays its reject.
        })
      }),
    async (captured) => {
      const pending = call('repositories', undefined, { signal: controller.signal })
      controller.abort()
      await assert.rejects(pending, (error: unknown) => {
        assert.equal((error as { code?: unknown }).code, CALL_CANCELLED_CODE)
        return true
      })
      assert.equal(captured[0]?.signal?.aborted, true)
    },
  )
})

test('an already-aborted signal sends no request', async () => {
  const controller = new AbortController()
  controller.abort()
  const call = createCaller('session-1')
  await withFetch(
    async () => okResponse({}),
    async (captured) => {
      await assert.rejects(
        call('repositories', undefined, { signal: controller.signal }),
        (error: unknown) => (error as { code?: unknown }).code === CALL_CANCELLED_CODE,
      )
      assert.equal(captured.length, 0)
    },
  )
})

test('a hard timeout rejects with timeout and aborts the fetch even if it ignores the signal', async () => {
  const call = createCaller('session-1')
  let seenSignal: AbortSignal | undefined
  await withFetch(
    async (_url, init) => {
      seenSignal = init.signal
      return new Promise<Response>(() => {})
    },
    async () => {
      const started = Date.now()
      await assert.rejects(
        call('repositories', undefined, { timeout: 30 }),
        (error: unknown) => (error as { code?: unknown }).code === CALL_TIMEOUT_CODE,
      )
      const elapsed = Date.now() - started
      assert.ok(elapsed >= 20, `the timeout fired too early (${elapsed}ms)`)
      assert.ok(elapsed < 2_000, `the timeout did not return boundedly (${elapsed}ms)`)
      assert.equal(seenSignal?.aborted, true)
    },
  )
})

test('bindRepository forwards request options beside the repository identity', async () => {
  const session = createCaller('session-1')
  const repository = bindRepository(session, 'repo-9')
  const controller = new AbortController()
  await withFetch(
    async () => okResponse({ ok: true }),
    async (captured) => {
      const result = await repository('fetch', undefined, {
        signal: controller.signal,
        timeout: 1_000,
      })
      assert.deepEqual(result, { ok: true })
      assert.deepEqual(JSON.parse(captured[0]?.body ?? '{}'), {
        sessionId: 'session-1',
        op: 'fetch',
        repoId: 'repo-9',
      })
      assert.equal(captured[0]?.signal instanceof AbortSignal, true)
    },
  )
})

test('bindRepositoryTarget recovers one stale identity and retries the request', async () => {
  const session = createCaller('session-1')
  let currentId = 'repo-old'
  const recoveries: string[] = []
  const repository = bindRepositoryTarget(session, {
    repoId: () => currentId,
    active: () => true,
    recover: async (failedRepoId) => {
      recoveries.push(failedRepoId)
      currentId = 'repo-new'
      return currentId
    },
  })
  await withFetch(
    async (_url, init) => {
      const body = JSON.parse(init.body) as { readonly repoId?: string }
      if (body.repoId === 'repo-old') {
        return new Response(
          JSON.stringify({
            ok: false,
            error: { code: 'repository-not-found', message: 'gone' },
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        )
      }
      return okResponse({ ok: true })
    },
    async (captured) => {
      const result = await repository('status')
      assert.deepEqual(result, { ok: true })
      assert.deepEqual(recoveries, ['repo-old'])
      assert.deepEqual(
        captured.map((entry) => JSON.parse(entry.body).repoId),
        ['repo-old', 'repo-new'],
      )
    },
  )
})

test('bindRepositoryTarget never recovers or retries for an inactive target', async () => {
  const session = createCaller('session-1')
  let recoveries = 0
  const repository = bindRepositoryTarget(session, {
    repoId: () => 'repo-old',
    active: () => false,
    recover: async () => {
      recoveries += 1
      return 'repo-new'
    },
  })
  await withFetch(
    async () =>
      new Response(
        JSON.stringify({
          ok: false,
          error: { code: 'repository-not-found', message: 'gone' },
        }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    async (captured) => {
      await assert.rejects(
        repository('status'),
        (error: unknown) => (error as { code?: unknown }).code === 'repository-not-found',
      )
      assert.equal(captured.length, 1)
      assert.equal(recoveries, 0)
    },
  )
})
