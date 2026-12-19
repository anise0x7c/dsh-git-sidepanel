import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { GitGraphError } from '../../src/host/errors.ts'
import { downloadLicenseText } from '../../src/host/git/license.ts'

type FetchInput = Parameters<typeof fetch>[0]
type FetchInit = Parameters<typeof fetch>[1]

/**
 * Wrap one fake response handler as the fetch implementation under test.
 * @param handler - responder receiving the requested URL and call options.
 * @returns a fetch-compatible function.
 */
function fakeFetch(handler: (url: string, init?: FetchInit) => Promise<Response>): typeof fetch {
  return ((input: FetchInput, init?: FetchInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return handler(url, init)
  }) as typeof fetch
}

/**
 * Assert a download fails with the stable license error.
 * @param call - download expected to fail.
 */
async function assertDownloadFailure(call: Promise<string>): Promise<void> {
  await assert.rejects(call, (error: unknown) => {
    assert.ok(error instanceof GitGraphError)
    assert.equal(error.code, 'license-download-failed')
    assert.equal(error.status, 502)
    return true
  })
}

describe('downloadLicenseText', () => {
  test('fetches the fixed SPDX URL without redirects or request content', async () => {
    let requested = ''
    let request: FetchInit
    const text = await downloadLicenseText('Apache-2.0', {
      fetch: fakeFetch(async (url, init) => {
        requested = url
        request = init
        return new Response(JSON.stringify({ licenseId: 'Apache-2.0', licenseText: 'Apache' }), {
          headers: { 'content-type': 'application/json; charset=utf-8' },
        })
      }),
    })
    assert.equal(requested, 'https://spdx.org/licenses/Apache-2.0.json')
    assert.equal(request?.method, 'GET')
    assert.equal(request?.redirect, 'error')
    assert.deepEqual(request?.headers, { accept: 'application/json' })
    assert.equal(request?.body, undefined)
    assert.equal(text, 'Apache')
  })

  test('rejects an HTTP, content-type or JSON failure', async () => {
    for (const response of [
      new Response('missing', { status: 404 }),
      new Response(JSON.stringify({ licenseId: 'MIT', licenseText: 'MIT' }), {
        headers: { 'content-type': 'text/html' },
      }),
      new Response('not json', { headers: { 'content-type': 'application/json' } }),
    ]) {
      await assertDownloadFailure(
        downloadLicenseText('MIT', { fetch: fakeFetch(async () => response) }),
      )
    }
  })

  test('rejects a mismatched, deprecated or empty SPDX answer', async () => {
    for (const body of [
      { licenseId: 'Apache-2.0', licenseText: 'Wrong' },
      { licenseId: 'MIT', licenseText: 'Deprecated', isDeprecatedLicenseId: true },
      { licenseId: 'MIT', licenseText: '   ' },
      { licenseId: 'MIT', licenseText: 'MIT', unexpected: true },
    ]) {
      const response = new Response(JSON.stringify(body), {
        headers: { 'content-type': 'application/json' },
      })
      if ('unexpected' in body) {
        assert.equal(
          await downloadLicenseText('MIT', { fetch: fakeFetch(async () => response) }),
          'MIT',
          'an extra SPDX field is harmless',
        )
        continue
      }
      await assertDownloadFailure(
        downloadLicenseText('MIT', { fetch: fakeFetch(async () => response) }),
      )
    }
  })

  test('rejects a response larger than the license body limit', async () => {
    const oversized = JSON.stringify({
      licenseId: 'MIT',
      licenseText: 'x'.repeat(300 * 1024),
    })
    const response = new Response(oversized, {
      headers: { 'content-type': 'application/json' },
    })
    await assertDownloadFailure(
      downloadLicenseText('MIT', { fetch: fakeFetch(async () => response) }),
    )
  })

  test('rejects an oversized Content-Length before reading the body', async () => {
    const response = new Response('{}', {
      headers: { 'content-type': 'application/json', 'content-length': '999999999' },
    })
    await assertDownloadFailure(
      downloadLicenseText('MIT', { fetch: fakeFetch(async () => response) }),
    )
  })

  test('reports a network failure or timeout as the license failure', async () => {
    await assertDownloadFailure(
      downloadLicenseText('MIT', {
        fetch: fakeFetch(async () => {
          throw new Error('offline')
        }),
      }),
    )
    await assertDownloadFailure(
      downloadLicenseText('MIT', {
        timeoutMs: 5,
        fetch: fakeFetch(
          (_url, init) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
            }),
        ),
      }),
    )
  })
})
