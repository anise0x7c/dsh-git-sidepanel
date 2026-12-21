/**
 * Commit-history state: the graph commits, their loading and failure flags, the
 * refresh used after commit/checkout and by the inline retry controls, and the
 * paging that appends earlier commits below the loaded rows.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RepositoryCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'
import {
  abortHistoryRequests,
  type HistoryRequests,
  type HistoryState,
  initialHistoryState,
  type ScopedHistory,
} from './history-state.ts'
import { useHistoryAux } from './useHistoryAux.ts'
import { useHistoryGraph } from './useHistoryGraph.ts'

export type { HistoryState } from './history-state.ts'

/** Inputs of {@link useHistory}. */
export interface UseHistoryOptions {
  /** Repository-scoped RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
}

/**
 * Load the newest page of commits once on mount, then append earlier pages on
 * demand. A repository that is not a repository shows an empty graph rather
 * than an error, matching the Host status that the panel already renders.
 *
 * State is tagged with the repository identity, so a switch hides the previous
 * graph and references from its first render instead of waiting for the new
 * answer or clearing them in an effect. In-flight reads are aborted on a
 * switch, unmount or newer request, and late answers are dropped as well.
 * @param options - hook inputs.
 * @returns history state and its loaders.
 */
export function useHistory(options: UseHistoryOptions): HistoryState {
  const { call, refs, repositoryKey } = options
  const [state, setStoredState] = useState<ScopedHistory | null>(null)
  const setStateRef = useRef(setStoredState)
  const setState = useCallback<Dispatch<SetStateAction<ScopedHistory | null>>>((next) => {
    setStateRef.current(next)
  }, [])
  // Number of commits the Host has returned for the current generation. A
  // refresh starts a new generation, so a page that was already in flight when
  // it began cannot append its rows to the replacement list.
  const offset = useRef(0)
  const moreInFlight = useRef(false)
  const guard = useRequestGuard(refs)
  const identity = repositoryKey ?? ''
  const identityRef = useRef(identity)
  const previousIdentity = useRef(identity)
  const requests = useRef<HistoryRequests>({ graph: null, references: null, more: null })
  useLayoutEffect(() => {
    identityRef.current = identity
  }, [identity])
  useLayoutEffect(() => {
    if (previousIdentity.current !== identity) {
      previousIdentity.current = identity
      offset.current = 0
      moreInFlight.current = false
      setState(null)
    }
    return () => {
      abortHistoryRequests(requests.current)
    }
  }, [identity, setState])

  const visible =
    state !== null && state.identity === identity
      ? state
      : initialHistoryState(identity, repositoryKey !== null)
  const loadGraph = useHistoryGraph({
    call,
    guard,
    identity,
    identityRef,
    repositoryKey,
    requests,
    offset,
    moreInFlight,
    setState,
  })
  const { refreshReferences, loadMore } = useHistoryAux({
    call,
    guard,
    identity,
    identityRef,
    repositoryKey,
    requests,
    offset,
    moreInFlight,
    setState,
    current: visible,
  })

  useEffect(() => {
    void loadGraph()
  }, [loadGraph])

  return {
    graph: visible.graph,
    references: visible.references,
    graphLoading: visible.graphLoading,
    graphFailure: visible.graphFailure,
    hasMore: visible.hasMore,
    truncated: visible.truncated,
    limit: visible.limit,
    moreLoading: visible.moreLoading,
    moreFailure: visible.moreFailure,
    loadGraph,
    refreshReferences,
    loadMore,
  }
}
