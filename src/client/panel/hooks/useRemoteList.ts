/**
 * Cached remote list of the panel's repository.
 *
 * The list is read when the overflow menu opens and reused while it stays
 * open. One read per repository generation is in flight at a time, a second
 * caller joins it, and an answer for an earlier repository never fills the
 * current one. A failed read keeps its failure until the next attempt starts.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type {
  Failure,
  RemoteInfo,
  RemotesResult,
  RepositoryCall,
  RepositoryStatus,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { type RepositoryGeneration, useRepositoryGeneration, useRequestGuard } from './guards.ts'

/** One remote-list read result, including the failure an intent may report. */
export interface RemoteRead {
  /** Configured remotes, or null when the read failed. */
  readonly list: RemoteInfo[] | null
  /** Localized failure when the read failed, otherwise null. */
  readonly failure: Failure | null
}

/** Cached remote list for one identity generation. */
interface RemoteCache {
  /** Generation the cache was read for. */
  readonly token: number
  /** Configured remotes, or null when this generation has no successful read. */
  readonly remotes: RemoteInfo[] | null
  /** Failed read for this generation, or null. */
  readonly failure: Failure | null
}

/** Inputs of {@link useRemoteList}. */
export interface UseRemoteListOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Stable selected repository key. */
  readonly repositoryKey: string | null
  /** Whether the panel shows the overflow menu open. */
  readonly menuOpen: boolean
}

/** The cached remote list and the reads behind it. */
export interface RemoteListState {
  /** Configured remotes, or null before the current repository has loaded them. */
  readonly remotes: RemoteInfo[] | null
  /** Whether the remote list is loading for the current repository. */
  readonly remotesLoading: boolean
  /** Failed remote-list read for the current repository. */
  readonly remotesFailure: Failure | null
  /** Repository generation every cached read belongs to. */
  readonly generation: RepositoryGeneration
  /** Read the configured remotes, reusing one in-flight read. */
  readonly readRemotes: () => Promise<RemoteRead>
  /** Read the configured remotes and return only the list. */
  readonly loadRemotes: () => Promise<RemoteInfo[] | null>
}

/**
 * Own the remote list cache of one repository.
 * @param options - hook inputs.
 * @returns the cached list, its flags and its loaders.
 */
export function useRemoteList(options: UseRemoteListOptions): RemoteListState {
  const { call, refs, t, repo, repositoryKey, menuOpen } = options
  const [cache, setCache] = useState<RemoteCache | null>(null)
  const [pendingToken, setPendingToken] = useState<number | null>(null)
  const generation = useRepositoryGeneration({
    root: repo === null ? null : repo.root,
    call,
    repoId: repositoryKey,
  })
  const guard = useRequestGuard(refs)
  // The newest in-flight read, kept per generation so a second caller joins it
  // instead of starting a competing read.
  const request = useRef<{
    readonly token: number
    readonly controller: AbortController
    readonly promise: Promise<RemoteRead>
  } | null>(null)

  const abortActive = useCallback((): void => {
    const active = request.current
    if (active === null) return
    active.controller.abort()
    request.current = null
  }, [])

  const readRemotes = useCallback(async (): Promise<RemoteRead> => {
    const token = generation.current()
    const active = request.current
    if (active !== null) {
      if (active.token === token) return active.promise
      abortActive()
    }
    const controller = new AbortController()
    const entry: {
      readonly token: number
      readonly controller: AbortController
      promise: Promise<RemoteRead>
    } = {
      token,
      controller,
      promise: Promise.resolve({ list: null, failure: null }),
    }
    const task = (async (): Promise<RemoteRead> => {
      if (guard.mounted()) {
        setPendingToken(token)
        // A new attempt owes the reader a fresh inline state; the old failure
        // stays only until this read starts.
        setCache((previous) =>
          previous !== null && previous.token === token && previous.failure !== null
            ? { ...previous, failure: null }
            : previous,
        )
      }
      try {
        const value: RemotesResult = await call('remotes', undefined, { signal: controller.signal })
        const list = Array.isArray(value.remotes) ? value.remotes : []
        if (guard.mounted() && generation.isCurrent(token)) {
          setCache({ token, remotes: list, failure: null })
        }
        return { list, failure: null }
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error)) {
          return { list: null, failure: null }
        }
        const raw = toFailure(error)
        const failure: Failure =
          raw.message === undefined ? { code: 'remotes', message: t('remote.loadFailed') } : raw
        if (guard.mounted() && generation.isCurrent(token)) {
          setCache((previous) => ({
            token,
            remotes: previous !== null && previous.token === token ? previous.remotes : null,
            failure,
          }))
        }
        return { list: null, failure }
      } finally {
        if (request.current?.promise === entry.promise) request.current = null
        if (guard.mounted()) {
          setPendingToken((current) => (current === token ? null : current))
        }
      }
    })()
    entry.promise = task
    request.current = entry
    return task
  }, [abortActive, call, generation, guard, t])

  const loadRemotes = useCallback(async (): Promise<RemoteInfo[] | null> => {
    const result = await readRemotes()
    return result.list
  }, [readRemotes])

  // Opening the menu is the only implicit read trigger. The repository token is
  // watched too, so a repository change while the menu is open loads the new
  // list instead of leaving it empty until a re-open; a failed read for the
  // same token is not retried by the cache update itself.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an open edge or repository change may start a read.
  useEffect(() => {
    if (!menuOpen) return undefined
    const token = generation.current()
    // A cache row with neither a list nor a failure is only the cleared inline
    // state of a read that has not answered yet; it is not a reason to skip.
    const cached =
      cache !== null && cache.token === token && (cache.remotes !== null || cache.failure !== null)
    if (cached) return undefined
    void readRemotes()
  }, [menuOpen, generation.token])

  // Abort the in-flight list read when the repository generation changes or
  // the panel unmounts; closing the menu alone must not cancel a publish/remove
  // read that is already feeding its intent.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the generation token triggers the cleanup.
  useEffect(() => {
    return () => {
      abortActive()
    }
  }, [abortActive, generation.token])

  const currentCache = cache !== null && cache.token === generation.token ? cache : null
  return {
    remotes: currentCache === null ? null : currentCache.remotes,
    remotesFailure: currentCache === null ? null : currentCache.failure,
    remotesLoading: pendingToken === generation.token,
    generation,
    readRemotes,
    loadRemotes,
  }
}
