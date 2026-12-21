/**
 * JSON response and request-body helpers for the plugin's route family.
 *
 * This module is a leaf: it must not import anything from the project so the
 * routes stay testable without a Host context or a Git repository.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'

// Request bodies stay bounded to keep memory predictable. The largest
// legitimate body is a `repository-sync-states` batch of 64 maximal
// 8,192-character repository identities (about 512.5 KiB including JSON
// punctuation, the Session identity and the envelope); 1 MiB leaves headroom
// for that worst case while refusing oversized bodies early. This pairs with
// the identity and batch bounds in `validation.ts`, which shrink the batch
// because path-bearing authenticated identities are much longer than counters.
const MAX_BODY_BYTES = 1024 * 1024

/**
 * Receives the reason one request body was refused.
 *
 * The helper stays a leaf: it never imports the plugin's log module, and the
 * caller decides where the reason is recorded. Only byte counts, the parse
 * stage and a socket error code travel here — never body text.
 */
export type BodyReporter = (reason: string, detail?: string) => void

/**
 * Whether a parsed JSON value is a plain object.
 * @param value - parsed value.
 * @returns true for a non-null, non-array object.
 */
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Answer one JSON body with a stable envelope.
 * @param response - Node response.
 * @param status - HTTP status.
 * @param value - JSON-serializable value.
 */
export function sendJson(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

/**
 * Read a bounded JSON object body.
 * @param request - Node request.
 * @param report - receives the reason a body was refused.
 * @returns the parsed object, or null when malformed or oversized.
 */
export function readJsonBody(
  request: IncomingMessage,
  report?: BodyReporter,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolveBody) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let refused = false
    request.on('data', (chunk: Buffer | string) => {
      if (refused) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > MAX_BODY_BYTES) {
        refused = true
        chunks.length = 0
        report?.('body-too-large', `${bytes} bytes`)
        return
      }
      chunks.push(buffer)
    })
    request.on('end', () => {
      if (refused) return resolveBody(null)
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (isJsonObject(parsed)) {
          resolveBody(parsed)
        } else {
          // Valid JSON of the wrong shape is still a refused body; without this
          // the reason was indistinguishable from malformed text.
          report?.('json-shape')
          resolveBody(null)
        }
      } catch {
        report?.('json-parse', `${bytes} bytes`)
        resolveBody(null)
      }
    })
    request.on('error', (error: Error & { code?: unknown }) => {
      refused = true
      chunks.length = 0
      report?.('request-error', typeof error.code === 'string' ? error.code : undefined)
      resolveBody(null)
    })
  })
}
