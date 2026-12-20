/**
 * Identity-scoped commit-history state and request helpers shared by the
 * history loader hooks.
 */

import { MAX_LOADED_HISTORY_COMMITS } from '../../constants.ts'
import type { CommitSummary, Failure, GraphReferences } from '../../types/domain.ts'

/** Commit-history state and its loaders. */
export interface HistoryState {
  /** Graph commits loaded so far, or null before the first answer. */
  readonly graph: CommitSummary[] | null
  /** Checked-out, upstream and base references of the last answer. */
  readonly references: GraphReferences | null
  /** Whether the first-page load is running. */
  readonly graphLoading: boolean
  /** Failed first-page load. */
  readonly graphFailure: Failure | null
  /** Whether commits older than the loaded ones remain. */
  readonly hasMore: boolean
  /** Whether older commits exist beyond the Host's total history bound. */
  readonly truncated: boolean
  /** Total commits this history allows across all pages. */
  readonly limit: number
  /** Whether an earlier page is loading. */
  readonly moreLoading: boolean
  /** Failed earlier page; the loaded rows stay visible. */
  readonly moreFailure: Failure | null
  /** Reload the history from the newest page. */
  readonly loadGraph: () => Promise<void>
  /** Reload only the checked-out, upstream and base references. */
  readonly refreshReferences: () => Promise<GraphReferences | null>
  /** Append the next page of earlier commits. */
  readonly loadMore: () => Promise<void>
}

/** State stored for one repository identity. */
export interface ScopedHistory {
  readonly identity: string
  readonly graph: CommitSummary[] | null
  readonly references: GraphReferences | null
  readonly graphLoading: boolean
  readonly graphFailure: Failure | null
  readonly hasMore: boolean
  readonly truncated: boolean
  readonly limit: number
  readonly moreLoading: boolean
  readonly moreFailure: Failure | null
}

/** Abort controllers of the reads one hook owns. */
export interface HistoryRequests {
  graph: AbortController | null
  references: AbortController | null
  more: AbortController | null
}

/**
 * Whether an answer carries the graph references object.
 * @param value - candidate.
 * @returns true for an object with the three reference slots.
 */
export function isReferences(value: unknown): value is GraphReferences {
  return typeof value === 'object' && value !== null && 'current' in value
}

/**
 * Build the empty history state of one repository identity.
 * @param identity - repository identity the state belongs to.
 * @param loading - whether a first-page read is pending.
 * @returns the empty scoped state.
 */
export function initialHistoryState(identity: string, loading: boolean): ScopedHistory {
  return {
    identity,
    graph: null,
    references: null,
    graphLoading: loading,
    graphFailure: null,
    hasMore: false,
    truncated: false,
    limit: MAX_LOADED_HISTORY_COMMITS,
    moreLoading: false,
    moreFailure: null,
  }
}

/**
 * Read a previous state for one identity, or start from the empty state.
 * @param previous - stored state, possibly for an earlier repository.
 * @param identity - repository identity the request belongs to.
 * @returns a state object that can be spread into the next answer.
 */
export function historyBase(previous: ScopedHistory | null, identity: string): ScopedHistory {
  return previous !== null && previous.identity === identity
    ? previous
    : initialHistoryState(identity, true)
}

/**
 * Abort every in-flight request owned by one hook.
 * @param requests - controllers held in the hook's ref.
 */
export function abortHistoryRequests(requests: HistoryRequests): void {
  if (requests.graph !== null) {
    requests.graph.abort()
    requests.graph = null
  }
  if (requests.references !== null) {
    requests.references.abort()
    requests.references = null
  }
  if (requests.more !== null) {
    requests.more.abort()
    requests.more = null
  }
}
