/**
 * Branch picker state: the toolbar picker's repository and branch choices, the
 * applied repository's local and remote-tracking branch lists, and the
 * checkouts those choices run. The branch cache lives in the panel store and
 * the read/write runtimes own its reads and refreshes; this hook only
 * subscribes to the slice and binds the picker row events.
 */

import type { BranchInfo, Failure, RemoteBranchInfo } from '../../types/domain.ts'
import { selectBranches } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { PickerBranchChoice } from '../picker-branches.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Choices the toolbar picker applies at once while its panel stays open. */
export interface PickerState {
  /** Repository the picker targets, or null without one. */
  readonly repoId: string | null
  /** Whether the target repository can show branches. */
  readonly hasRepository: boolean
  /** Switch the applied repository; the picker panel stays open. */
  readonly chooseRepository: (repoId: string) => void
  /** Check out one branch in the applied repository; the picker panel stays open. */
  readonly chooseBranch: (branch: PickerBranchChoice) => void
}

/** Inputs of {@link useBranches}. */
export interface UseBranchesOptions {
  /** Current Host-assigned identity of the applied repository, or null. */
  readonly repoId: string | null
  /** Panel store holding the branch cache. */
  readonly store: PanelStore
  /** Panel runtime owning abort tracking, scope checks and write execution. */
  readonly runtime: PanelRuntime
  /** Apply one repository selection to the panel. */
  readonly selectRepository: (repoId: string) => void
}

/** Branch-picker state and handlers. */
export interface BranchesState {
  /** Local branch list, or null before it has loaded. */
  readonly branches: readonly BranchInfo[] | null
  /** Remote-tracking branch list, or null before it has loaded. */
  readonly remoteBranches: readonly RemoteBranchInfo[] | null
  /** Whether the list is loading. */
  readonly branchLoading: boolean
  /** Failed branch-list read. */
  readonly branchFailure: Failure | null
  /** Load the applied repository's branch list. */
  readonly loadBranches: () => Promise<void>
  /** Check out one local branch in the applied repository. */
  readonly checkout: (branch: string) => void
  /** Discard the cached branch list after a reference mutation. */
  readonly resetBranches: () => void
  /** Repository and branch choices of the toolbar picker. */
  readonly picker: PickerState
}

/**
 * Own the toolbar picker's repository and branch choices. The applied
 * repository's list loads lazily through the model's picker-open effect, and
 * each choice applies at once: a repository row switches the panel and a
 * branch row checks out, while the floating panel stays open so the next
 * choice can follow. Checkout decisions and writes belong to the pure model
 * and write runtime.
 * @param options - hook inputs.
 * @returns branch state and handlers.
 */
export function useBranches(options: UseBranchesOptions): BranchesState {
  const { repoId, store, runtime, selectRepository } = options
  const {
    branches,
    remoteBranches,
    loading: branchLoading,
    failure: branchFailure,
  } = usePanelSelector(store, selectBranches)
  const { load: loadBranches, reset: resetBranches } = runtime.reads.branches

  const chooseRepository = (nextRepoId: string): void => {
    if (nextRepoId === repoId) return
    selectRepository(nextRepoId)
  }

  const chooseBranch = (branch: PickerBranchChoice): void => {
    void runtime.writes.request({ type: 'branches/picker-checkout-requested', choice: branch })
  }

  const checkout = (branch: string): void => {
    void runtime.writes.request({ type: 'branches/checkout-requested', branch })
  }

  return {
    branches,
    remoteBranches,
    branchLoading,
    branchFailure,
    loadBranches,
    checkout,
    resetBranches,
    picker: {
      repoId,
      hasRepository: repoId !== null,
      chooseRepository,
      chooseBranch,
    },
  }
}
