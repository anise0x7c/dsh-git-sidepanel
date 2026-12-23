/**
 * Commit-history state of the selected repository: the graph commits, their
 * loading/failure flags, the references, and the loaders for reloading,
 * refreshing references and paging earlier commits. The state and request
 * generations live in the panel store and the runtime services; this hook only
 * binds the initial load per repository and subscribes to the slice.
 */

import { useCallback, useEffect } from 'react'
import type { CommitSummary, Failure, GraphReferences } from '../../types/domain.ts'
import { selectHistory, selectRepository } from '../panel-model.ts'
import type { PanelReadRuntime } from '../panel-read-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Commit-history state and its loaders. */
export interface HistoryState {
  /** Graph commits loaded so far, or null before the first answer. */
  readonly graph: readonly CommitSummary[] | null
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

/** Inputs of {@link useHistory}. */
export interface UseHistoryOptions {
  /** Panel store holding the history slice and repository identity. */
  readonly store: PanelStore
  /** Panel read runtime owning history requests. */
  readonly runtime: PanelReadRuntime
}

/**
 * Load the newest page of commits for each selected repository, then append
 * earlier pages on demand. A repository that is not a repository shows an
 * empty graph rather than an error, matching the Host status that the panel
 * already renders. A repository switch clears the graph and references in the
 * model transition, so the previous repository's answer never survives.
 * @param options - hook inputs.
 * @returns history state and its loaders.
 */
export function useHistory(options: UseHistoryOptions): HistoryState {
  const { store, runtime } = options
  const slice = usePanelSelector(store, selectHistory)
  const repository = usePanelSelector(store, selectRepository)

  const loadGraph = useCallback((): Promise<void> => runtime.history.loadGraph(), [runtime])
  const refreshReferences = useCallback(
    (): Promise<GraphReferences | null> => runtime.history.refreshReferences(),
    [runtime],
  )
  const loadMore = useCallback((): Promise<void> => runtime.history.loadMore(), [runtime])

  // One newest-page read per selected repository (and on mount when one is
  // already selected). Same-key identity refreshes keep the loaded graph.
  useEffect(() => {
    if (repository.key === null) return
    void runtime.history.loadGraph()
  }, [repository.key, runtime])

  return {
    graph: slice.graph,
    references: slice.references,
    graphLoading: slice.graphLoading,
    graphFailure: slice.graphFailure,
    hasMore: slice.hasMore,
    truncated: slice.truncated,
    limit: slice.limit,
    moreLoading: slice.moreLoading,
    moreFailure: slice.moreFailure,
    loadGraph,
    refreshReferences,
    loadMore,
  }
}
