/**
 * Build the panel command caller and the failure objects it throws.
 */

import { RPC_PATH } from '../constants.ts'
import type {
  CallerFailure,
  Failure,
  GitGraphOperation,
  RepositoryCall,
  SessionCall,
} from '../types/domain.ts'

/** Minimal shape of one Host response body before validation. */
interface UnknownResponseBody {
  readonly ok?: unknown
  readonly value?: unknown
  readonly error?: {
    readonly code?: unknown
    readonly message?: unknown
  }
}

/**
 * Build one failure object.
 * @param code - stable failure code.
 * @param message - failure detail.
 * @param status - HTTP status when the Host answered.
 * @returns failure object.
 */
export function makeFailure(code: string, message: string, status?: number): CallerFailure {
  return Object.assign(new Error(message || code), {
    code,
    detail: message || '',
    status,
  })
}

/**
 * Keep the display-relevant fields of a thrown value.
 *
 * Hooks store this narrower envelope rather than the thrown value itself: the
 * panel only reads `code` and `message`, and a non-Error throw must still fall
 * back to the generic failure text.
 * @param error - value caught by a panel loader or action.
 * @returns failure envelope with the fields the panel can display.
 */
export function toFailure(error: unknown): Failure {
  if (error === null || typeof error !== 'object') return {}
  const candidate = error as { readonly code?: unknown; readonly message?: unknown }
  return {
    ...(typeof candidate.code === 'string' ? { code: candidate.code } : {}),
    ...(typeof candidate.message === 'string' ? { message: candidate.message } : {}),
  }
}

/** Send one already-typed operation without exposing the wire identity seam. */
type SendOperation = <Result>(
  op: GitGraphOperation,
  payload?: Readonly<Record<string, unknown>>,
) => Promise<Result>

/** The raw sender behind each Session call, so a repository caller can bind an identity. */
const senders = new WeakMap<SessionCall, SendOperation>()

/**
 * Build the raw operation sender for one Session.
 * @param sessionId - Session whose working directory the Host uses.
 * @returns sender for any wire operation.
 */
function createSend(sessionId: string): SendOperation {
  return async function send<Result>(
    op: GitGraphOperation,
    payload?: Readonly<Record<string, unknown>>,
  ): Promise<Result> {
    let response: Response
    try {
      response = await fetch(RPC_PATH, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
        body: JSON.stringify({ sessionId, op, ...(payload ?? {}) }),
      })
    } catch (cause) {
      throw makeFailure('network', cause instanceof Error ? cause.message : String(cause))
    }
    let data: unknown
    try {
      data = await response.json()
    } catch (error) {
      // A proxy error page or a truncated response loses the Host's own
      // explanation; the status and content type are all that is left to read.
      console.warn(
        '[git-sidepanel] the Host answered with a non-JSON response',
        response.status,
        response.headers.get('content-type'),
        error,
      )
      throw makeFailure(
        'bad-response',
        `The Host answered HTTP ${response.status}.`,
        response.status,
      )
    }
    if (data === null || typeof data !== 'object')
      throw makeFailure(
        'bad-response',
        `The Host answered HTTP ${response.status}.`,
        response.status,
      )
    const body = data as UnknownResponseBody
    if (body.ok !== true) {
      const error = body.error ?? {}
      throw makeFailure(
        typeof error.code === 'string' ? error.code : 'internal',
        typeof error.message === 'string' ? error.message : '',
        response.status,
      )
    }
    return body.value as Result
  }
}

/**
 * Build the Session-scoped RPC caller.
 * @param sessionId - Session whose working directory the Host uses.
 * @returns caller for discovery, clone, creation, output and AI commit helpers.
 */
export function createCaller(sessionId: string): SessionCall {
  const send = createSend(sessionId)
  const call = (async (
    op: Parameters<SessionCall>[0],
    ...args: [Record<string, unknown>?]
  ): Promise<unknown> => send(op, args[0])) as SessionCall
  senders.set(call, send)
  return call
}

/**
 * Bind one repository identity to the Session caller, adding `repoId` to every
 * repository-scoped request.
 * @param session - Session-scoped caller with its raw sender.
 * @param repoId - Host-assigned repository identity.
 * @param onInvalid - called once when the Host reports the identity is stale.
 * @returns caller for the repository-scoped operations.
 */
export function bindRepository(
  session: SessionCall,
  repoId: string,
  onInvalid?: (failure: CallerFailure) => void,
): RepositoryCall {
  const send = senders.get(session)
  if (send === undefined) {
    throw new Error('The repository caller must bind a caller created by createCaller.')
  }
  return (async (
    op: Parameters<RepositoryCall>[0],
    ...args: [Record<string, unknown>?]
  ): Promise<unknown> => {
    try {
      return await send(op, { ...(args[0] ?? {}), repoId })
    } catch (error) {
      if (
        onInvalid !== undefined &&
        error !== null &&
        typeof error === 'object' &&
        (error as { readonly code?: unknown }).code === 'repository-not-found'
      ) {
        onInvalid(error as CallerFailure)
      }
      throw error
    }
  }) as RepositoryCall
}
