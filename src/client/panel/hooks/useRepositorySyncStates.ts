/**
 * Adaptive sync actions for the shown repository rows.
 *
 * The Host reads one lightweight state per listed repository. The row actions
 * live in the panel store's `repositorySync` slice: the read runtime owns the
 * batch request, abort and stale-answer checks, while the model starts and
 * cancels reads from the visible list and remembers the selected repository's
 * live status and remote cache. This hook only binds the slice and reports the
 * partition visibility to the model.
 */

import { useEffect } from 'react'
import { selectRepositorySyncActions } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import type { RepositoryRowSyncState } from '../repository-sync.ts'
import { usePanelSelector } from './usePanelStore.ts'

export type {
  ActiveRepositorySyncAction,
  RepositoryRowSyncState,
} from '../repository-sync.ts'
export { repositorySyncState } from '../repository-sync.ts'

/** Inputs of {@link useRepositorySyncStates}. */
export interface UseRepositorySyncStatesOptions {
  /** Panel store holding the row sync-state slice. */
  readonly store: PanelStore
  /** Whether the Repositories partition is shown. */
  readonly visible: boolean
}

/** Adaptive actions and divergence keyed by repository identity. */
export interface RepositorySyncStatesState {
  /** Repository identity to the state its row offers. */
  readonly actions: ReadonlyMap<string, RepositoryRowSyncState>
}

/**
 * Bind the adaptive row actions and report partition visibility.
 * @param options - panel store and whether the Repositories partition is shown.
 * @returns actions keyed by repository identity.
 */
export function useRepositorySyncStates(
  options: UseRepositorySyncStatesOptions,
): RepositorySyncStatesState {
  const { store, visible } = options
  const actions = usePanelSelector(store, selectRepositorySyncActions)
  // Visibility belongs to the layout hook; the model decides whether the list
  // starts, keeps or cancels its read.
  useEffect(() => {
    store.dispatch({ type: 'repository-sync/visibility-set', visible })
  }, [store, visible])
  return { actions }
}
