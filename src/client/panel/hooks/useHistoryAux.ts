/**
 * Reference refresh and earlier-page loaders for commit history.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import { MAX_LOADED_HISTORY_COMMITS } from '../../constants.ts'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { GraphReferences, RepositoryCall } from '../../types/domain.ts'
import type { RequestGuard } from './guards.ts'
import {
  type HistoryRequests,
  historyBase,
  isReferences,
  type ScopedHistory,
} from './history-state.ts'

/** Inputs of {@link useHistoryAux}. */
export interface UseHistoryAuxOptions {
  readonly call: RepositoryCall
  readonly guard: RequestGuard
  readonly identity: string
  readonly identityRef: { readonly current: string }
  readonly repositoryKey: string | null
  readonly requests: { current: HistoryRequests }
  readonly offset: { current: number }
  readonly moreInFlight: { current: boolean }
  readonly setState: Dispatch<SetStateAction<ScopedHistory | null>>
  readonly current: ScopedHistory
}

/** Reference refresh and earlier-page loaders. */
export interface HistoryAuxLoaders {
  readonly refreshReferences: () => Promise<GraphReferences | null>
  readonly loadMore: () => Promise<void>
}

/**
 * Own the reference refresh and earlier-page requests of one history hook.
 * @param options - caller, guards, identity and shared request refs.
 * @returns the reference and paging loaders.
 */
export function useHistoryAux(options: UseHistoryAuxOptions): HistoryAuxLoaders {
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
    current,
  } = options

  const refreshReferences = useCallback(async (): Promise<GraphReferences | null> => {
    if (repositoryKey === null) return null
    const requestIdentity = identity
    const token = guard.current()
    requests.current.references?.abort()
    const controller = new AbortController()
    requests.current.references = controller
    try {
      const value = await call('references', undefined, { signal: controller.signal })
      if (
        controller.signal.aborted ||
        !guard.mounted() ||
        !guard.isCurrent(token) ||
        identityRef.current !== requestIdentity
      )
        return null
      setState((previous) => ({
        ...historyBase(previous, requestIdentity),
        references: value,
      }))
      return value
    } catch (error) {
      // The fixed colors only; a failed or cancelled read keeps the previous
      // references and lets the next change or the manual refresh try again.
      if (!controller.signal.aborted && !isCancelledFailure(error)) {
        console.warn('[git-sidepanel] graph references could not be refreshed', error)
      }
      return null
    } finally {
      if (requests.current.references === controller) requests.current.references = null
    }
  }, [call, guard, identity, identityRef, repositoryKey, requests, setState])

  const loadMore = useCallback(async (): Promise<void> => {
    if (
      repositoryKey === null ||
      !guard.mounted() ||
      moreInFlight.current ||
      current.graphLoading ||
      !current.hasMore ||
      current.truncated ||
      (current.graph !== null && current.graph.length >= current.limit)
    )
      return
    const requestIdentity = identity
    const token = guard.current()
    requests.current.more?.abort()
    const controller = new AbortController()
    requests.current.more = controller
    moreInFlight.current = true
    setState((previous) => ({
      ...historyBase(previous, requestIdentity),
      moreLoading: true,
      moreFailure: null,
    }))
    try {
      const value = await call('history', { offset: offset.current }, { signal: controller.signal })
      if (
        controller.signal.aborted ||
        !guard.isCurrent(token) ||
        identityRef.current !== requestIdentity
      )
        return
      const page = Array.isArray(value.commits) ? value.commits : []
      const hostLimit =
        typeof value.limit === 'number' && Number.isFinite(value.limit) && value.limit > 0
          ? Math.floor(value.limit)
          : MAX_LOADED_HISTORY_COMMITS
      const pageTruncated = value.truncated === true
      offset.current += page.length
      setState((previous) => {
        const base = historyBase(previous, requestIdentity)
        const loaded = base.graph ?? []
        const known = new Set(loaded.map((commit) => commit.oid))
        const limit = Math.min(base.limit, hostLimit)
        const remaining = Math.max(0, limit - loaded.length)
        const unique = page.filter((commit) => !known.has(commit.oid))
        const appended = unique.slice(0, remaining)
        const graph = [...loaded, ...appended]
        const reachedLimit =
          pageTruncated ||
          unique.length > appended.length ||
          (graph.length >= limit && value.hasMore === true)
        const truncated = base.truncated || reachedLimit
        const hasMore =
          page.length > 0 && value.hasMore === true && !truncated && graph.length < limit
        return {
          ...base,
          graph,
          references: isReferences(value.references) ? value.references : base.references,
          hasMore,
          truncated,
          limit,
          moreFailure: null,
          moreLoading: false,
        }
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        isCancelledFailure(error) ||
        !guard.isCurrent(token) ||
        identityRef.current !== requestIdentity
      )
        return
      setState((previous) => ({
        ...historyBase(previous, requestIdentity),
        moreLoading: false,
        moreFailure: toFailure(error),
      }))
    } finally {
      if (requests.current.more === controller) {
        requests.current.more = null
        moreInFlight.current = false
      }
    }
  }, [
    call,
    guard,
    identity,
    identityRef,
    repositoryKey,
    requests,
    offset,
    moreInFlight,
    setState,
    current.graphLoading,
    current.hasMore,
    current.truncated,
    current.limit,
    current.graph,
  ])

  return { refreshReferences, loadMore }
}
