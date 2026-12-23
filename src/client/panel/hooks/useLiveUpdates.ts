/**
 * Live repository updates: keep the panel in step with changes made outside
 * DSH without re-reading Git on a timer.
 *
 * The Host watches the repository and exposes two monotonic counters. The
 * runtime service subscribes the panel for the selected repository, polls the
 * counters while the tab is visible, classifies moved counters and refreshes
 * the smallest relevant read; this hook only binds the subscription and poll
 * lifecycles and reads the migrated state from the panel store.
 */

import { useEffect, useLayoutEffect } from 'react'
import { selectLive, selectRepository } from '../panel-model.ts'
import type { PanelReadRuntime } from '../panel-read-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'
import { useWatchPoll } from './useWatchPoll.ts'

/** Inputs of {@link useLiveUpdates}. */
export interface UseLiveUpdatesOptions {
  /** Panel store holding live watch state and repository identity. */
  readonly store: PanelStore
  /** Panel read runtime owning watch subscriptions and polls. */
  readonly runtime: PanelReadRuntime
  /** Per-panel identity the Host keys the subscription by. */
  readonly panelId: string
  /** Whether the tab is visible. */
  readonly visible: boolean
}

/** Live-update state. */
export interface LiveUpdatesState {
  /** Whether the Host is watching the panel's repository. */
  readonly watching: boolean
}

/**
 * Subscribe, poll and classify repository change signals.
 * @param options - hook inputs.
 * @returns whether the Host is watching the repository.
 */
export function useLiveUpdates(options: UseLiveUpdatesOptions): LiveUpdatesState {
  const { store, runtime, panelId, visible } = options
  const repository = usePanelSelector(store, selectRepository)
  const watching = usePanelSelector(store, selectLive).watching

  // Remember the latest non-null subscription target for unmount release.
  useLayoutEffect(() => {
    runtime.live.rememberTarget(repository.repoId)
  }, [runtime, repository.repoId])

  // Subscribe while a repository is selected; a switch replaces the
  // subscription through the new watch call instead of releasing it here.
  useEffect(() => {
    if (repository.key === null || repository.repoId === null) {
      runtime.live.suspend()
      return undefined
    }
    runtime.live.subscribe(panelId)
    return () => {
      runtime.live.cancelSubscription()
    }
  }, [runtime, panelId, repository.key, repository.repoId])

  // Release this panel's Host subscription when the panel truly unmounts.
  useEffect(
    () => () => {
      void runtime.live.release(panelId)
    },
    [runtime, panelId],
  )

  useWatchPoll({
    runtime,
    panelId,
    visible,
    watching,
    repositoryKey: repository.key,
  })

  return { watching }
}
