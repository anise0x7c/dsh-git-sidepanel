/**
 * Repository discovery state for one panel: the discovered list, the Session
 * directory, loading/failure/truncation and selection, all read from the panel
 * store. The runtime service owns the discovery RPC and its latest-request
 * guard; this hook only binds the initial load and exposes the controls.
 */
import { useCallback, useEffect } from 'react'
import type { Failure, RepositoryEntry } from '../../types/domain.ts'
import type { DiscoverySelection } from '../panel-model.ts'
import { selectDiscovery, selectRepository } from '../panel-model.ts'
import type { PanelReadRuntime, ReloadRepositoriesOptions } from '../panel-read-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

export type { DiscoverySelection } from '../panel-model.ts'
export type { ReloadRepositoriesOptions } from '../panel-read-runtime.ts'

/** Inputs of {@link useRepositoryDiscovery}. */
export interface UseRepositoryDiscoveryOptions {
  /** Panel store holding discovery and selection state. */
  readonly store: PanelStore
  /** Panel read runtime owning discovery requests. */
  readonly runtime: PanelReadRuntime
}

/** Repository list, selection and discovery lifecycle. */
export interface RepositoryDiscoveryState {
  /** Absolute Session working directory, or null before the first answer. */
  readonly sessionDirectory: string | null
  /** Discovered repositories sorted by relative path. */
  readonly repositories: readonly RepositoryEntry[]
  /** Current Host-assigned identity of the selected repository, or null. */
  readonly selectedRepoId: string | null
  /** Stable canonical root of the selected repository, or null. */
  readonly selectedRepositoryKey: string | null
  /** Canonical roots of every repository selected in the Workspace view. */
  readonly selectedKeys: readonly string[]
  /** Whether a discovery request is running. */
  readonly loading: boolean
  /** Failed discovery request; the previous list and selection stay. */
  readonly failure: Failure | null
  /** Whether a discovery limit left the list incomplete. */
  readonly truncated: boolean
  /**
   * Discover again. Resolves to the selection the applied answer produced, or
   * null when the answer was superseded or failed.
   */
  readonly reload: (options?: ReloadRepositoriesOptions) => Promise<DiscoverySelection | null>
  /** Switch the selected repository; ignored while a write is running. */
  readonly select: (repoId: string) => void
  /** Replace the selected Workspace repositories and make one active. */
  readonly selectMany: (repoKeys: readonly string[], activeKey: string) => void
}

/**
 * Follow repository discovery for one panel.
 * @param options - panel store and runtime.
 * @returns discovery state and its operations.
 */
export function useRepositoryDiscovery(
  options: UseRepositoryDiscoveryOptions,
): RepositoryDiscoveryState {
  const { store, runtime } = options
  const discovery = usePanelSelector(store, selectDiscovery)
  const selected = usePanelSelector(store, selectRepository)
  const reload = useCallback(
    (reloadOptions: ReloadRepositoriesOptions = {}): Promise<DiscoverySelection | null> =>
      runtime.discovery.reload(reloadOptions),
    [runtime],
  )
  const select = useCallback(
    (repoId: string): void => {
      runtime.discovery.select(repoId)
    },
    [runtime],
  )
  const selectMany = useCallback(
    (repoKeys: readonly string[], activeKey: string): void => {
      runtime.discovery.selectMany(repoKeys, activeKey)
    },
    [runtime],
  )

  // The panel opening starts one discovery.
  useEffect(() => {
    void reload()
  }, [reload])

  return {
    sessionDirectory: discovery.sessionDirectory,
    repositories: discovery.repositories,
    selectedRepoId: selected.repoId,
    selectedRepositoryKey: selected.key,
    selectedKeys: discovery.selectedKeys,
    loading: discovery.loading,
    failure: discovery.failure,
    truncated: discovery.truncated,
    reload,
    select,
    selectMany,
  }
}
