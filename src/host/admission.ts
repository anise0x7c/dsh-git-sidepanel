/**
 * Route-admission fallback for a Host whose WebServer ignores `auth`.
 *
 * A 0.2.3-or-newer WebServer admits each route's owner Peer and hands it to
 * the handler, so this fallback does nothing. A 0.2.2 WebServer ignores the
 * registration's `auth` field and dispatches straight to the handler; there
 * the plugin applies the Host Connection service's own admission step so the
 * route is not gated by the local trust fence alone. A Host without a
 * Connection service keeps the fence-only gate the composition already had.
 */
import type { IncomingMessage } from 'node:http'
import type { ConnectionService } from './context.ts'

/** Status that refuses an unadmitted request. */
export type AdmissionRejection = 401 | 403 | 503

/**
 * Receives an admission step that failed unexpectedly.
 *
 * A returned rejection status is a normal refusal and is not reported; only a
 * Connection service that throws or exposes neither entry point is, because
 * those turn every request into a generic 403.
 */
export type AdmissionReporter = (reason: string, detail?: string) => void

/**
 * Decide whether a Host that dispatched no Peer refuses one route request.
 * @param connection - optional Host Connection service.
 * @param request - Node request whose headers Connection trusts and authenticates.
 * @param peer - Peer the WebServer passed; a defined value means it already admitted.
 * @param report - receives an admission failure worth recording.
 * @returns the refusal status, or undefined when the request may enter.
 */
export function requestAdmissionRejection(
  connection: ConnectionService | undefined,
  request: IncomingMessage,
  peer: unknown,
  report?: AdmissionReporter,
): AdmissionRejection | undefined {
  // A defined Peer is the 0.2.3+ admission result; never ask the Host twice.
  if (peer !== undefined) return undefined
  // No Connection service: the local trust fence stays the only gate.
  if (connection === undefined) return undefined
  try {
    if (typeof connection.requestRejection === 'function') {
      return connection.requestRejection(request)
    }
    if (typeof connection.admit === 'function') {
      const admission = connection.admit(request)
      if ('peer' in admission) return undefined
      return admission.rejection
    }
  } catch (error) {
    // A broken credential store must not open the route.
    report?.(
      'connection-failed',
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    )
    return 403
  }
  // A Connection service with neither entry point is unknown to this bundle.
  report?.('connection-unusable')
  return 403
}
