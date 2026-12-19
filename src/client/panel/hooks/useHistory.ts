/**
 * Commit-history state: the graph commits, their loading and failure flags, the
 * refresh used after commit/checkout and by the inline retry controls, and the
 * paging that appends earlier commits below the loaded rows.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { toFailure } from '../../data/caller.ts'
import type {
  CommitSummary,
  Failure,
  GraphReferences,
  RepositoryCall,
  RepositoryScope,
} from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** Inputs of {@link useHistory}. */
export interface UseHistoryOptions {
  /** Repository-scoped RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Selected repository identity, or null when none is selected. */
  readonly repoId: string | null
  /** Applied discovery scope; a scope change reloads history. */
  readonly scope: RepositoryScope
}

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

/**
 * Whether an answer carries the graph references object.
 * @param value - candidate.
 * @returns true for an object with the three reference slots.
 */
function isReferences(value: unknown): value is GraphReferences {
  return typeof value === 'object' && value !== null && 'current' in value
}

/**
 * Load the newest page of commits once on mount, then append earlier pages on
 * demand. A repository that is not a repository shows an empty graph rather
 * than an error, matching the Host status that the panel already renders.
 * @param options - hook inputs.
 * @returns history state and its loaders.
 */
export function useHistory(options: UseHistoryOptions): HistoryState {
  const { call, refs, repoId, scope } = options
  const [graph, setGraph] = useState<CommitSummary[] | null>(null)
  const [references, setReferences] = useState<GraphReferences | null>(null)
  const [graphLoading, setGraphLoading] = useState(false)
  const [graphFailure, setGraphFailure] = useState<Failure | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [moreLoading, setMoreLoading] = useState(false)
  const [moreFailure, setMoreFailure] = useState<Failure | null>(null)
  // Number of commits the Host has returned for the current generation. A
  // refresh starts a new generation, so a page that was already in flight when
  // it began cannot append its rows to the replacement list.
  const offset = useRef(0)
  const moreInFlight = useRef(false)
  const guard = useRequestGuard(refs)
  const identity = `${repoId ?? ''}\u0000${scope}`
  const identityRef = useRef(identity)
  identityRef.current = identity
  const repoIdRef = useRef(repoId)
  repoIdRef.current = repoId

  const loadGraph = useCallback(async (): Promise<void> => {
    if (repoId === null) {
      guard.invalidate()
      offset.current = 0
      setGraph(null)
      setReferences(null)
      setGraphFailure(null)
      setHasMore(false)
      setMoreFailure(null)
      setGraphLoading(false)
      return
    }
    const requestIdentity = identity
    const token = guard.begin()
    if (guard.mounted()) {
      setGraphLoading(true)
      // Clear the previous failure so an explicit retry can report again; the
      // dedupe in the notice hook re-arms only when this value goes null.
      setGraphFailure(null)
    }
    try {
      const value = await call('history')
      if (!guard.isCurrent(token) || identityRef.current !== requestIdentity) return
      const commits = Array.isArray(value.commits) ? value.commits : []
      offset.current = commits.length
      setGraph(commits)
      setHasMore(value.hasMore === true)
      setMoreFailure(null)
      setReferences(isReferences(value.references) ? value.references : null)
      setGraphFailure(null)
    } catch (error) {
      if (!guard.isCurrent(token) || identityRef.current !== requestIdentity) return
      const failure = toFailure(error)
      if (failure.code === 'not-a-repository') {
        offset.current = 0
        setGraph([])
        setReferences(null)
        setHasMore(false)
        setMoreFailure(null)
      } else setGraphFailure(failure)
    } finally {
      if (guard.isCurrent(token) && identityRef.current === requestIdentity) {
        setGraphLoading(false)
      }
    }
  }, [call, guard, identity, repoId])

  const refreshReferences = useCallback(async (): Promise<GraphReferences | null> => {
    if (repoId === null) return null
    const requestIdentity = identity
    const token = guard.current()
    try {
      const value = await call('references')
      if (!guard.mounted() || !guard.isCurrent(token) || identityRef.current !== requestIdentity) {
        return null
      }
      setReferences(value)
      return value
    } catch (error) {
      // The fixed colors only; a failed read keeps the previous references and
      // lets the next change or the manual refresh try again.
      console.warn('[git-sidepanel] graph references could not be refreshed', error)
      return null
    }
  }, [call, guard, identity, repoId])

  const loadMore = useCallback(async (): Promise<void> => {
    if (repoId === null || !guard.mounted() || moreInFlight.current || graphLoading || !hasMore)
      return
    const requestIdentity = identity
    const token = guard.current()
    moreInFlight.current = true
    setMoreLoading(true)
    try {
      const value = await call('history', { offset: offset.current })
      if (!guard.isCurrent(token) || identityRef.current !== requestIdentity) return
      const page = Array.isArray(value.commits) ? value.commits : []
      offset.current += page.length
      setGraph((previous) => {
        const loaded = previous ?? []
        const known = new Set(loaded.map((commit) => commit.oid))
        return [...loaded, ...page.filter((commit) => !known.has(commit.oid))]
      })
      if (isReferences(value.references)) setReferences(value.references)
      setHasMore(value.hasMore === true)
      setMoreFailure(null)
    } catch (error) {
      if (!guard.isCurrent(token) || identityRef.current !== requestIdentity) return
      setMoreFailure(toFailure(error))
    } finally {
      moreInFlight.current = false
      if (guard.mounted()) setMoreLoading(false)
    }
  }, [call, graphLoading, hasMore, guard, identity, repoId])

  useEffect(() => {
    void loadGraph()
  }, [loadGraph])

  return {
    graph,
    references,
    graphLoading,
    graphFailure,
    hasMore,
    moreLoading,
    moreFailure,
    loadGraph,
    refreshReferences,
    loadMore,
  }
}
