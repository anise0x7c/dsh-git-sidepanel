/**
 * Repository status state for the selected repository: the initial load, the
 * silent refresh actions use, and the 5 s visibility-aware poll that remains as
 * the fallback while the Host cannot watch the repository.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { POLL_INTERVAL_MS } from '../../constants.ts'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { Failure, RepositoryCall, StatusResult } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'

/** Inputs of {@link useRepoStatus}. */
export interface UseRepoStatusOptions {
  /** Repository-scoped caller bound to the selected identity. */
  readonly call: RepositoryCall
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Per-panel id. */
  readonly panelId: string
  /** Whether the tab is visible. */
  readonly visible: boolean
  /** Shared panel refs. */
  readonly refs: PanelRefs
}

/** Options of one status load. */
export interface LoadStatusOptions {
  /** Skip the visible loading state. */
  readonly silent?: boolean
}

/** One request queued behind the status read that is already in flight. */
interface QueuedStatusRead {
  /** Identity the follow-up read belongs to. */
  readonly identity: string
  /** Whether the follow-up read also skips the visible loading state. */
  readonly silent: boolean
}

/** The status read currently in flight. */
interface ActiveStatusRead {
  /** Identity the read belongs to. */
  readonly identity: string
  /** Promise callers join. */
  readonly promise: Promise<void>
}

/** Status state, its loader and the panel wiring. */
export interface RepoStatusState {
  /** RPC caller bound to the selected repository. */
  readonly call: RepositoryCall
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Per-panel id. */
  readonly panelId: string
  /** Latest status for the selected identity, or null before the first answer. */
  readonly status: StatusResult | null
  /** Whether the first/visible load is running. */
  readonly loading: boolean
  /** Failed status load for the selected identity. */
  readonly loadFailure: Failure | null
  /** Clear the failed status load so an explicit retry can report again. */
  readonly setLoadFailure: Dispatch<SetStateAction<Failure | null>>
  /** Load the status once, waiting for a queued follow-up when required. */
  readonly loadStatus: (options?: LoadStatusOptions) => Promise<void>
}

/**
 * Load the repository status for one selected repository identity, then keep
 * it fresh. A switch of identity immediately hides the previous answer and
 * drops its in-flight read. Explicit requests that arrive while a
 * read is in flight fold into at most one follow-up read, and every caller
 * receives a promise that settles after the read satisfying its request.
 * @param options - hook inputs.
 * @returns status state, its loader and the panel wiring.
 */
export function useRepoStatus(options: UseRepoStatusOptions): RepoStatusState {
  const { call, repositoryKey, menuTrigger, panelId, visible, refs } = options
  const identity = repositoryKey ?? ''
  const identityRef = useRef(identity)
  useLayoutEffect(() => {
    identityRef.current = identity
  }, [identity])
  const [answer, setAnswer] = useState<{ identity: string; status: StatusResult } | null>(null)
  const [failureAnswer, setFailureAnswer] = useState<{
    identity: string
    failure: Failure
  } | null>(null)
  const [loadingAnswer, setLoadingAnswer] = useState<{ identity: string; loading: boolean } | null>(
    null,
  )
  const activeRead = useRef<ActiveStatusRead | null>(null)
  const queuedRead = useRef<QueuedStatusRead | null>(null)
  const readAbort = useRef<AbortController | null>(null)

  const drain = useCallback(
    async (firstSilent: boolean, requestIdentity: string): Promise<void> => {
      refs.inFlight.current = true
      let silent = firstSilent
      try {
        for (;;) {
          if (identityRef.current !== requestIdentity) return
          if (!silent) setLoadingAnswer({ identity: requestIdentity, loading: true })
          const controller = new AbortController()
          readAbort.current?.abort()
          readAbort.current = controller
          try {
            const value = await call('status', undefined, { signal: controller.signal })
            if (!refs.mounted.current || identityRef.current !== requestIdentity) return
            setAnswer({ identity: requestIdentity, status: value })
            setFailureAnswer((previous) =>
              previous !== null && previous.identity === requestIdentity ? null : previous,
            )
          } catch (error) {
            if (controller.signal.aborted || isCancelledFailure(error)) return
            if (!refs.mounted.current || identityRef.current !== requestIdentity) return
            setFailureAnswer({ identity: requestIdentity, failure: toFailure(error) })
          }
          const queued = queuedRead.current
          if (queued === null || queued.identity !== requestIdentity) return
          queuedRead.current = null
          silent = queued.silent
        }
      } finally {
        // Only the read that still owns this identity may release its flag;
        // an abandoned read must not clear a newer identity's state.
        if (activeRead.current?.identity === requestIdentity) {
          activeRead.current = null
          queuedRead.current = null
          readAbort.current = null
          refs.inFlight.current = false
          if (refs.mounted.current && identityRef.current === requestIdentity) {
            setLoadingAnswer({ identity: requestIdentity, loading: false })
          }
        }
      }
    },
    [call, refs],
  )

  const loadStatus = useCallback(
    (loadOptions: LoadStatusOptions = {}): Promise<void> => {
      if (repositoryKey === null) return Promise.resolve()
      const requestIdentity = identity
      const silent = loadOptions.silent === true
      const active = activeRead.current
      if (active !== null && active.identity === requestIdentity) {
        const queued = queuedRead.current
        queuedRead.current = {
          identity: requestIdentity,
          silent: (queued?.silent ?? true) && silent,
        }
        return active.promise
      }
      const promise = drain(silent, requestIdentity)
      activeRead.current = { identity: requestIdentity, promise }
      return promise
    },
    [drain, identity, repositoryKey],
  )

  // Switching repository hides the previous answer immediately, drops its
  // queued work and reads the new identity once.
  useEffect(() => {
    setAnswer(null)
    setFailureAnswer(null)
    setLoadingAnswer({ identity, loading: repositoryKey !== null })
    if (repositoryKey === null) {
      activeRead.current = null
      queuedRead.current = null
      refs.inFlight.current = false
      return
    }
    activeRead.current = null
    queuedRead.current = null
    refs.inFlight.current = false
    void loadStatus()
    return () => {
      readAbort.current?.abort()
      readAbort.current = null
    }
  }, [identity, repositoryKey, loadStatus, refs])

  useEffect(() => {
    if (!visible) return undefined
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (refs.watching.current) return
      if (refs.inFlight.current || refs.busy.current !== null || refs.confirm.current !== null)
        return
      void loadStatus({ silent: true })
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [visible, loadStatus, refs])

  const status =
    answer !== null && answer.identity === identity && repositoryKey !== null ? answer.status : null
  const loadFailure =
    failureAnswer !== null && failureAnswer.identity === identity && repositoryKey !== null
      ? failureAnswer.failure
      : null
  const loading =
    repositoryKey !== null &&
    (loadingAnswer === null || loadingAnswer.identity !== identity ? true : loadingAnswer.loading)
  const setLoadFailure = useCallback<Dispatch<SetStateAction<Failure | null>>>((next) => {
    const currentIdentity = identityRef.current
    setFailureAnswer((previous) => {
      const currentFailure =
        previous !== null && previous.identity === currentIdentity ? previous.failure : null
      const value = typeof next === 'function' ? next(currentFailure) : next
      return value === null ? null : { identity: currentIdentity, failure: value }
    })
  }, [])

  return { call, menuTrigger, panelId, status, loading, loadFailure, setLoadFailure, loadStatus }
}
