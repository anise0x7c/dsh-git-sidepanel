/**
 * Derived presentation state of one panel render: the branch label, picker
 * model, split fold, initial-load phase and captured menu target factories.
 * Pure factory over the repository and operation controllers.
 */

import type { LocaleBinder } from '../types/dsh.ts'
import type { PanelFoldState, PanelLayoutState } from './hooks/usePanelLayout.ts'
import { panelFoldState } from './hooks/usePanelLayout.ts'
import type { PanelOperationsState } from './hooks/usePanelOperations.ts'
import type { PanelRepositoryState } from './hooks/usePanelRepository.ts'
import { createMenuTargets, type MenuTargetFactories } from './menu.ts'
import type { InitialPanelPhase } from './views/InitialPanelState.tsx'
import { initialPanelPhase } from './views/InitialPanelState.tsx'
import type { PickerPanelModel } from './views/PickerPanel.tsx'

/** Inputs of {@link createPanelPresentation}. */
export interface PanelPresentationOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Layout state, including open sections. */
  readonly layout: PanelLayoutState
  /** Repository state, including the selected repository and history. */
  readonly repository: PanelRepositoryState
  /** Action and picker controllers. */
  readonly operations: PanelOperationsState
  /** Close the toolbar picker and restore focus to its trigger. */
  readonly closePicker: () => void
}

/** Derived values the panel views and controls render. */
export interface PanelPresentation {
  /** Resolved branch label, or null outside a repository. */
  readonly branchLabel: string | null
  /** Toolbar picker model. */
  readonly pickerModel: PickerPanelModel
  /** Folded state of both split panes. */
  readonly fold: PanelFoldState
  /** Initial-load phase, or null when the split owns the body. */
  readonly initialPhase: InitialPanelPhase | null
  /** Captured menu target factories. */
  readonly targets: MenuTargetFactories
}

/**
 * Derive the presentation values for one panel render.
 * @param options - locale, layout, repository, operations and picker closer.
 * @returns the derived presentation values.
 */
export function createPanelPresentation(options: PanelPresentationOptions): PanelPresentation {
  const { t, layout, repository, operations, closePicker } = options
  const { repo, repositories, statusState, changeGroups } = repository
  const { status, loading, loadFailure, panelId } = statusState
  const { actions, branch } = operations
  const branchLabel =
    repo === null
      ? (repositories.loading || loading) && status === null
        ? t('loading')
        : null
      : repo.detached === true
        ? t('branch.detached')
        : repo.unborn === true
          ? t('branch.unborn')
          : repo.branch
  const pickerModel: PickerPanelModel = {
    repositories: repositories.repositories,
    selectedRepoId: branch.picker.repoId,
    repositoryLoading: repositories.loading,
    repositoryFailure: repositories.failure,
    repositoryTruncated: repositories.truncated,
    hasRepository: branch.picker.hasRepository,
    branches: branch.branches,
    remoteBranches: branch.remoteBranches,
    branchLoading: branch.branchLoading,
    branchFailure: branch.branchFailure,
    onSelectRepository: branch.picker.chooseRepository,
    onRetryRepositories: (): void => {
      void repositories.reload()
    },
    onSelectBranch: branch.picker.chooseBranch,
    onRetryBranches: (): void => {
      void branch.loadBranches()
    },
    onClose: closePicker,
  }
  const fold = panelFoldState(layout.openSections, changeGroups)
  const discoveryFailure =
    repositories.failure !== null &&
    repositories.repositories.length === 0 &&
    repositories.selectedRepoId === null
  const initialPhase =
    repositories.selectedRepoId === null
      ? discoveryFailure
        ? ({ kind: 'failure', failure: repositories.failure } as const)
        : repositories.sessionDirectory === null || repositories.loading
          ? ({ kind: 'loading' } as const)
          : ({ kind: 'no-repository' } as const)
      : initialPanelPhase({
          loading,
          hasStatus: status !== null,
          hasRepository: repo !== null,
          failure: loadFailure,
        })
  const targets = createMenuTargets({
    sessionId: options.sessionId,
    panelId,
    busy: actions.busy,
    ...(repository.repoRoot === undefined ? {} : { cwd: repository.repoRoot }),
  })
  return { branchLabel, pickerModel, fold, initialPhase, targets }
}
