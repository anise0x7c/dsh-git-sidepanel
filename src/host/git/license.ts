/**
 * Download license text from the SPDX License List.
 *
 * Only the fixed license ids the New Repository form offers are fetched. The
 * request carries no workspace content, redirects and non-JSON answers are
 * refused, and the answer is bounded in time and bytes.
 */
import type { InitLicense } from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'

/** License ids the form can download. */
type DownloadableLicense = Exclude<InitLicense, 'none'>

const LICENSE_URLS: Readonly<Record<DownloadableLicense, string>> = {
  MIT: 'https://spdx.org/licenses/MIT.json',
  'Apache-2.0': 'https://spdx.org/licenses/Apache-2.0.json',
  'GPL-3.0-only': 'https://spdx.org/licenses/GPL-3.0-only.json',
  'BSD-3-Clause': 'https://spdx.org/licenses/BSD-3-Clause.json',
}
const FETCH_TIMEOUT_MS = 15_000
const MAX_LICENSE_BYTES = 256 * 1024

/** Overrides for one license download. */
export interface LicenseDownloadOptions {
  /** Fetch implementation, defaulting to the Host's global fetch. */
  readonly fetch?: typeof globalThis.fetch
  /** Abort the request after this many milliseconds. */
  readonly timeoutMs?: number
}

/** Stable failure for an unusable SPDX answer. */
function downloadFailure(): GitGraphError {
  return new GitGraphError(
    'license-download-failed',
    'Could not download the license from SPDX. Check the network connection and try again.',
    502,
  )
}

/**
 * Read a response body without letting it grow past the license limit.
 * @param response - successful SPDX response.
 * @returns the decoded body.
 */
async function readLicenseBody(response: Response): Promise<string> {
  if (response.body === null) throw downloadFailure()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue
      bytes += value.byteLength
      if (bytes > MAX_LICENSE_BYTES) {
        await reader.cancel()
        throw downloadFailure()
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(bytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

/** Shape of the SPDX license JSON fields this module relies on. */
interface SpdxLicense {
  readonly licenseId?: unknown
  readonly licenseText?: unknown
  readonly isDeprecatedLicenseId?: unknown
}

/**
 * Download the authoritative license text for one offered license.
 * @param license - license id chosen in the New Repository form.
 * @param options - optional fetch override and timeout for tests.
 * @returns the license text exactly as SPDX serves it.
 */
export async function downloadLicenseText(
  license: DownloadableLicense,
  options: LicenseDownloadOptions = {},
): Promise<string> {
  const fetcher = options.fetch ?? globalThis.fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? FETCH_TIMEOUT_MS)
  try {
    const response = await fetcher(LICENSE_URLS[license], {
      method: 'GET',
      redirect: 'error',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    })
    if (!response.ok) throw downloadFailure()
    const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType !== 'application/json') throw downloadFailure()
    const length = Number(response.headers.get('content-length'))
    if (Number.isFinite(length) && length > MAX_LICENSE_BYTES) throw downloadFailure()
    const body = await readLicenseBody(response)
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      throw downloadFailure()
    }
    if (typeof parsed !== 'object' || parsed === null) throw downloadFailure()
    const record = parsed as SpdxLicense
    if (
      record.licenseId !== license ||
      record.isDeprecatedLicenseId === true ||
      typeof record.licenseText !== 'string' ||
      record.licenseText.trim() === ''
    ) {
      throw downloadFailure()
    }
    return record.licenseText
  } catch (error) {
    if (error instanceof GitGraphError) throw error
    throw downloadFailure()
  } finally {
    clearTimeout(timer)
  }
}
