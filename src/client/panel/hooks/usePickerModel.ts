/**
 * The toolbar picker model: repository and branch lists from narrow store
 * slices, composed with the existing picker controllers.
 */

import { useMemo } from 'react'
import { selectBranches, selectDiscovery, selectRepoId } from '../panel-model.ts'
import { usePanelSelector } from '../panel-store-context.tsx'
import type { PickerPanelModel } from '../views/PickerPanel.tsx'
import type { BranchesState } from './useBranches.ts'

/** Controllers the picker model borrows for its row actions. */
export interface PickerModelSources {
  /** Reload repository discovery. */
  readonly reloadRepositories: () => Promise<unknown>
  /** Branch picker and loader owned by the branches binding. */
  readonly branch: BranchesState
  /** Close the picker prompt and restore its trigger focus. */
  readonly closePicker: () => void
}

/**
 * Derive the picker model for the current panel render.
 * @param sources - discovery reload, branch controller and picker closer.
 * @returns the picker model passed to the picker prompt.
 */
export function usePickerModel(sources: PickerModelSources): PickerPanelModel {
  const { reloadRepositories, branch, closePicker } = sources
  const discovery = usePanelSelector(selectDiscovery)
  const repoId = usePanelSelector(selectRepoId)
  const branchState = usePanelSelector(selectBranches)
  return useMemo(
    () => ({
      repositories: discovery.repositories,
      selectedRepoId: repoId,
      repositoryLoading: discovery.loading,
      repositoryFailure: discovery.failure,
      repositoryTruncated: discovery.truncated,
      hasRepository: repoId !== null,
      branches: branchState.branches,
      remoteBranches: branchState.remoteBranches,
      branchLoading: branchState.loading,
      branchFailure: branchState.failure,
      onSelectRepository: branch.picker.chooseRepository,
      onRetryRepositories: () => {
        void reloadRepositories()
      },
      onSelectBranch: branch.picker.chooseBranch,
      onRetryBranches: () => {
        void branch.loadBranches()
      },
      onClose: closePicker,
    }),
    [discovery, repoId, branchState, branch, closePicker, reloadRepositories],
  )
}
