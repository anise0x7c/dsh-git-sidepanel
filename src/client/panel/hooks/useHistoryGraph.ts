/**
 * Newest-page commit-history loader for the selected repository identity.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import { MAX_LOADED_HISTORY_COMMITS } from '../../constants.ts'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { RepositoryCall } from '../../types/domain.ts'
import type { RequestGuard } from './guards.ts'
import {
  abortHistoryRequests,
  type HistoryRequests,
  historyBase,
  isReferences,
  type ScopedHistory,
} from './history-state.ts'

/** Inputs of {@link useHistoryGraph}. */
export interface UseHistoryGraphOptions {
  readonly call: RepositoryCall
  readonly guard: RequestGuard
  readonly identity: string
  readonly identityRef: { readonly current: string }
  readonly repositoryKey: string | null
  readonly requests: { current: HistoryRequests }
  readonly offset: { current: number }
  readonly moreInFlight: { current: boolean }
  readonly setState: Dispatch<SetStateAction<ScopedHistory | null>>
}

/**
 * Own the newest-page history request and its loading/failure state.
 * @param options - caller, guards, identity and shared request refs.
 * @returns the graph loader.
 */
export function useHistoryGraph(options: UseHistoryGraphOptions): () => Promise<void> {
  const {
    call,
    guard,
    identity,
    identityRef,
    repositoryKey,
    requests,
    offset,
    moreInFlight,
    setState,
  } = options

  return useCallback(async (): Promise<void> => {
    if (repositoryKey === null) {
      guard.invalidate()
      abortHistoryRequests(requests.current)
      offset.current = 0
      moreInFlight.current = false
      setState(null)
      return
    }
    const requestIdentity = identity
    const token = guard.begin()
    abortHistoryRequests(requests.current)
    moreInFlight.current = false
    const controller = new AbortController()
    requests.current.graph = controller
    if (guard.mounted()) {
      setState((previous) => ({
        ...historyBase(previous, requestIdentity),
        graphLoading: true,
        graphFailure: null,
        moreLoading: false,
        moreFailure: null,
      }))
    }
    try {
      const value = await call('history', undefined, { signal: controller.signal })
      if (
        controller.signal.aborted ||
        !guard.isCurrent(token) ||
        identityRef.current !== requestIdentity
      )
        return
      const rawCommits = Array.isArray(value.commits) ? value.commits : []
      const limit =
        typeof value.limit === 'number' && Number.isFinite(value.limit) && value.limit > 0
          ? Math.floor(value.limit)
          : MAX_LOADED_HISTORY_COMMITS
      const commits = rawCommits.length > limit ? rawCommits.slice(0, limit) : rawCommits
      const truncated = value.truncated === true || rawCommits.length > limit
      offset.current = commits.length
      setState((previous) => ({
        ...historyBase(previous, requestIdentity),
        graph: commits,
        references: isReferences(value.references) ? value.references : null,
        graphLoading: false,
        graphFailure: null,
        hasMore: value.hasMore === true && !truncated && commits.length < limit,
        truncated,
        limit,
        moreLoading: false,
        moreFailure: null,
      }))
    } catch (error) {
      if (
        controller.signal.aborted ||
        isCancelledFailure(error) ||
        !guard.isCurrent(token) ||
        identityRef.current !== requestIdentity
      )
        return
      const failure = toFailure(error)
      if (failure.code === 'not-a-repository') {
        offset.current = 0
        setState((previous) => ({
          ...historyBase(previous, requestIdentity),
          graph: [],
          references: null,
          graphLoading: false,
          graphFailure: null,
          hasMore: false,
          truncated: false,
          limit: MAX_LOADED_HISTORY_COMMITS,
          moreLoading: false,
          moreFailure: null,
        }))
      } else {
        setState((previous) => ({
          ...historyBase(previous, requestIdentity),
          graphLoading: false,
          graphFailure: failure,
        }))
      }
    } finally {
      if (requests.current.graph === controller) requests.current.graph = null
    }
  }, [call, guard, identity, identityRef, repositoryKey, requests, offset, moreInFlight, setState])
}
