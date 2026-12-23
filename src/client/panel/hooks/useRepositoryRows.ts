/**
 * Composer for the Repositories partition's row state: the shared menu actions
 * and the adaptive sync/publish actions shown beside each row's menu.
 */

import type { PanelStore } from '../panel-store.ts'
import {
  type RepositoryMenuState,
  type UseRepositoryMenuOptions,
  useRepositoryMenu,
} from './useRepositoryMenu.ts'
import { type RepositoryRowSyncState, useRepositorySyncStates } from './useRepositorySyncStates.ts'

/** Inputs of {@link useRepositoryRows}. */
export interface UseRepositoryRowsOptions extends UseRepositoryMenuOptions {
  /** Panel store holding the row sync-state slice. */
  readonly store: PanelStore
  /** Replace the selected Workspace repositories and make one active. */
  readonly selectRepositories: (repoKeys: readonly string[], activeKey: string) => void
}

/** Repository-row menu and adaptive action state. */
export interface RepositoryRowsState extends RepositoryMenuState {
  /** Adaptive sync or publish action and divergence keyed by repository identity. */
  readonly syncActions: ReadonlyMap<string, RepositoryRowSyncState>
  /** Replace the selected Workspace repositories and make one active. */
  readonly selectRepositories: (repoKeys: readonly string[], activeKey: string) => void
}

/**
 * Compose the repository-row menu actions with their adaptive sync actions.
 * @param options - shared source-control wiring plus the visible repository list.
 * @returns the row menu actions and adaptive actions.
 */
export function useRepositoryRows(options: UseRepositoryRowsOptions): RepositoryRowsState {
  const menu = useRepositoryMenu(options)
  const sync = useRepositorySyncStates({
    store: options.store,
    visible: options.repositoriesVisible,
  })
  return {
    selectRepository: menu.selectRepository,
    toggleRepositoryMenu: menu.toggleRepositoryMenu,
    syncRepository: menu.syncRepository,
    syncActions: sync.actions,
    selectRepositories: options.selectRepositories,
  }
}
