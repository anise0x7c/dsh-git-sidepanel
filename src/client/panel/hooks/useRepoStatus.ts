/**
 * Repository status state for the selected repository: the initial load, the
 * silent refresh actions use, and the 5 s visibility-aware poll that remains as
 * the fallback while the Host cannot watch the repository. The status slice
 * lives in the panel store; the runtime service owns the read queue and its
 * completion promises, while this hook only binds the repository lifecycle and
 * the fallback timer.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect } from 'react'
import { POLL_INTERVAL_MS } from '../../constants.ts'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { Failure, StatusResult } from '../../types/domain.ts'
import { selectRepository, selectStatus } from '../panel-model.ts'
import type { LoadStatusOptions, PanelReadRuntime } from '../panel-read-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

export type { LoadStatusOptions } from '../panel-read-runtime.ts'

/** Inputs of {@link useRepoStatus}. */
export interface UseRepoStatusOptions {
  /** Panel store holding the status slice and repository identity. */
  readonly store: PanelStore
  /** Panel read runtime owning status requests. */
  readonly runtime: PanelReadRuntime
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Per-panel id. */
  readonly panelId: string
  /** Whether the tab is visible. */
  readonly visible: boolean
}

/** Status state, its loader and the panel wiring. */
export interface RepoStatusState {
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Per-panel id. */
  readonly panelId: string
  /** Latest status for the selected repository, or null before the first answer. */
  readonly status: StatusResult | null
  /** Whether the first/visible load is running. */
  readonly loading: boolean
  /** Failed status load for the selected repository. */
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
  const { store, runtime, menuTrigger, panelId, visible } = options
  const repository = usePanelSelector(store, selectRepository)
  const slice = usePanelSelector(store, selectStatus)

  const loadStatus = useCallback(
    (loadOptions: LoadStatusOptions = {}): Promise<void> => runtime.status.loadStatus(loadOptions),
    [runtime],
  )
  const setLoadFailure = useCallback<Dispatch<SetStateAction<Failure | null>>>(
    (next) => {
      const current = store.getState().status.failure
      const value = typeof next === 'function' ? next(current) : next
      runtime.status.setFailure(value)
    },
    [runtime, store],
  )

  // Switching repository hides the previous answer immediately through the
  // model transition; this lifecycle binding reads the new identity once.
  useEffect(() => {
    if (repository.key === null) return
    void runtime.status.loadStatus()
  }, [repository.key, runtime])

  // The periodic check stays only as a fallback while the Host cannot watch.
  useEffect(() => {
    if (!visible) return undefined
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const state = store.getState()
      if (state.live.watching) return
      if (
        state.status.inFlight ||
        state.changes.busy !== null ||
        state.surfaces.prompt?.kind === 'confirm'
      ) {
        return
      }
      void runtime.status.loadStatus({ silent: true })
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [visible, runtime, store])

  const hasRepository = repository.key !== null
  return {
    menuTrigger,
    panelId,
    status: hasRepository ? slice.status : null,
    loading: hasRepository && slice.loading,
    loadFailure: hasRepository ? slice.failure : null,
    setLoadFailure,
    loadStatus,
  }
}
