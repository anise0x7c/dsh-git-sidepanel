/**
 * Composer for the Repositories partition's row state: the shared menu actions
 * and the adaptive sync/publish actions shown beside each row's menu.
 */

import type { RemoteInfo, RepositoryEntry, RepositoryStatus } from '../../types/domain.ts'
import {
  type RepositoryMenuState,
  type UseRepositoryMenuOptions,
  useRepositoryMenu,
} from './useRepositoryMenu.ts'
import { type RepositoryRowSyncState, useRepositorySyncStates } from './useRepositorySyncStates.ts'

/** Inputs of {@link useRepositoryRows}. */
export interface UseRepositoryRowsOptions extends UseRepositoryMenuOptions {
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Live summary of the selected repository, or null while loading. */
  readonly selectedRepo: RepositoryStatus | null
  /** Configured remotes already read for the selected repository, or null. */
  readonly selectedRemotes: readonly RemoteInfo[] | null
}

/** Repository-row menu and adaptive action state. */
export interface RepositoryRowsState extends RepositoryMenuState {
  /** Adaptive sync or publish action and divergence keyed by repository identity. */
  readonly syncActions: ReadonlyMap<string, RepositoryRowSyncState>
}

/**
 * Compose the repository-row menu actions with their adaptive sync actions.
 * @param options - shared source-control wiring plus the visible repository list.
 * @returns the row menu actions and adaptive actions.
 */
export function useRepositoryRows(options: UseRepositoryRowsOptions): RepositoryRowsState {
  const menu = useRepositoryMenu(options)
  const sync = useRepositorySyncStates({
    sessionCall: options.sessionCall,
    repositories: options.repositories,
    visible: options.repositoriesVisible,
    selectedRepoId: options.repoId,
    selectedRepo: options.selectedRepo,
    selectedRemotes: options.selectedRemotes,
    refs: options.refs,
  })
  return {
    scm: menu.scm,
    selectRepository: menu.selectRepository,
    toggleRepositoryMenu: menu.toggleRepositoryMenu,
    syncRepository: menu.syncRepository,
    syncActions: sync.actions,
  }
}
