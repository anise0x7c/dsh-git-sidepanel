/**
 * Build the panel command caller and the failure objects it throws.
 */

import { RPC_PATH } from '../constants.ts'
import type {
  CallerFailure,
  CallOptions,
  Failure,
  GitGraphOperation,
  RepositoryCall,
  SessionCall,
} from '../types/domain.ts'

/**
 * Default hard timeout of one Host request. It is deliberately above every
 * Host-side command bound (including the 120 s commit and remote limits) so a
 * slow but working operation is never cancelled by the browser first.
 */
export const DEFAULT_CALL_TIMEOUT_MS = 300_000

/** Stable code of a request the caller aborted or timed out. */
export const CALL_TIMEOUT_CODE = 'timeout'
/** Stable code of a request cancelled through its AbortSignal. */
export const CALL_CANCELLED_CODE = 'cancelled'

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

/**
 * Whether thrown work was cancelled by the browser, not failed by the Host.
 * @param error - value caught from a caller or hook operation.
 * @returns true when the failure carries the cancelled code.
 */
export function isCancelledFailure(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    (error as { readonly code?: unknown }).code === CALL_CANCELLED_CODE
  )
}

/** Send one already-typed operation without exposing the wire identity seam. */
type SendOperation = <Result>(
  op: GitGraphOperation,
  payload?: Readonly<Record<string, unknown>>,
  options?: CallOptions,
) => Promise<Result>

/**
 * One logical repository behind a repository caller.
 *
 * The panel keys its state and open tabs by a stable repository root, while
 * the Host assigns a fresh `repoId` whenever its plugin instance or identity
 * table changes. A target reads the current Host identity on every request and
 * recovers it through Host discovery when a request names a stale one.
 */
export interface RepositoryTarget {
  /** Current Host-assigned identity for this logical repository, or null. */
  readonly repoId: () => string | null
  /** Whether this target still names the panel's current repository. */
  readonly active: () => boolean
  /**
   * Resolve a replacement Host identity after the Host rejected one.
   * @param failedRepoId - identity the failed request carried.
   * @param failure - the `repository-not-found` failure the Host answered.
   * @returns the replacement identity, or null when the repository is gone or
   * the target no longer names the current selection.
   */
  readonly recover: (failedRepoId: string, failure: CallerFailure) => Promise<string | null>
}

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
    options?: CallOptions,
  ): Promise<Result> {
    const externalSignal = options?.signal
    if (externalSignal?.aborted === true)
      throw makeFailure(CALL_CANCELLED_CODE, 'The request was cancelled.')
    const timeoutMs = options?.timeout ?? DEFAULT_CALL_TIMEOUT_MS
    const controller = new AbortController()
    let abortReason: typeof CALL_TIMEOUT_CODE | typeof CALL_CANCELLED_CODE | null = null
    let rejectAbort: ((failure: CallerFailure) => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject
    })
    const cancel = (reason: typeof CALL_TIMEOUT_CODE | typeof CALL_CANCELLED_CODE): void => {
      if (abortReason !== null) return
      abortReason = reason
      controller.abort()
      rejectAbort?.(
        reason === CALL_TIMEOUT_CODE
          ? makeFailure(CALL_TIMEOUT_CODE, 'The Host request did not finish in time.')
          : makeFailure(CALL_CANCELLED_CODE, 'The request was cancelled.'),
      )
    }
    const onExternalAbort = (): void => cancel(CALL_CANCELLED_CODE)
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
    const timer =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => cancel(CALL_TIMEOUT_CODE), timeoutMs)
        : undefined
    const abortedFailure = (): CallerFailure =>
      abortReason === CALL_TIMEOUT_CODE
        ? makeFailure(CALL_TIMEOUT_CODE, 'The Host request did not finish in time.')
        : makeFailure(CALL_CANCELLED_CODE, 'The request was cancelled.')
    try {
      let response: Response
      try {
        response = await Promise.race([
          fetch(RPC_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
            body: JSON.stringify({ sessionId, op, ...(payload ?? {}) }),
            signal: controller.signal,
          }),
          aborted,
        ])
      } catch (cause) {
        if (abortReason !== null) throw abortedFailure()
        throw makeFailure('network', cause instanceof Error ? cause.message : String(cause))
      }
      let data: unknown
      try {
        data = await Promise.race([response.json(), aborted])
      } catch (error) {
        if (abortReason !== null) throw abortedFailure()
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
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }
}

/**
 * Whether one thrown value is the Host's dedicated stale-identity failure.
 * @param error - value caught from a caller request.
 * @returns true for a `repository-not-found` failure.
 */
function isRepositoryNotFound(error: unknown): error is CallerFailure {
  return (
    error !== null &&
    typeof error === 'object' &&
    (error as { readonly code?: unknown }).code === 'repository-not-found'
  )
}

/**
 * Build the RPC caller addressed to one Session identity.
 * @param sessionId - Session whose working directory the Host uses.
 * @returns caller for discovery, clone, creation, output and AI commit helpers.
 */
export function createCaller(sessionId: string): SessionCall {
  const send = createSend(sessionId)
  const call = (async (
    op: Parameters<SessionCall>[0],
    ...args: [Record<string, unknown>?, CallOptions?]
  ): Promise<unknown> => send(op, args[0], args[1])) as SessionCall
  senders.set(call, send)
  return call
}

/**
 * Bind one logical repository target to the Session caller. Every request
 * carries the target's current Host identity; when the Host rejects it as
 * stale, the caller asks the target to recover the identity and retries the
 * request once. A failure from an inactive target never triggers recovery or a
 * retry, so a late answer from a previous repository cannot disturb the
 * current one.
 * @param session - Session-addressed caller with its raw sender.
 * @param target - current identity, activity and recovery of one logical repository.
 * @returns caller for the repository-scoped operations.
 */
export function bindRepositoryTarget(
  session: SessionCall,
  target: RepositoryTarget,
): RepositoryCall {
  const send = senders.get(session)
  if (send === undefined) {
    throw new Error('The repository caller must bind a caller created by createCaller.')
  }
  return (async (
    op: Parameters<RepositoryCall>[0],
    ...args: [Record<string, unknown>?, CallOptions?]
  ): Promise<unknown> => {
    const payload = args[0] ?? {}
    const callOptions = args[1]
    const firstId = target.repoId()
    if (firstId === null) {
      throw makeFailure('no-repository', 'No Git repository is selected.')
    }
    try {
      return await send(op, { ...payload, repoId: firstId }, callOptions)
    } catch (error) {
      if (!isRepositoryNotFound(error) || !target.active()) throw error
      const failure = error
      const currentId = target.repoId()
      let nextId: string | null = null
      try {
        nextId =
          currentId !== null && currentId !== firstId
            ? currentId
            : await target.recover(firstId, failure)
      } catch {
        // A failed recovery keeps the Host's original explanation.
        throw error
      }
      if (nextId === null || nextId === firstId || !target.active()) throw error
      return await send(op, { ...payload, repoId: nextId }, callOptions)
    }
  }) as RepositoryCall
}

/**
 * Bind one fixed repository identity to the Session caller, adding `repoId` to
 * every repository-scoped request.
 * @param session - Session-addressed caller with its raw sender.
 * @param repoId - Host-assigned repository identity.
 * @param onInvalid - called once when the Host reports the identity is stale.
 * @returns caller for the repository-scoped operations.
 */
export function bindRepository(
  session: SessionCall,
  repoId: string,
  onInvalid?: (failure: CallerFailure) => void,
): RepositoryCall {
  return bindRepositoryTarget(session, {
    repoId: () => repoId,
    active: () => true,
    recover: async (_failedRepoId, failure) => {
      onInvalid?.(failure)
      return null
    },
  })
}
