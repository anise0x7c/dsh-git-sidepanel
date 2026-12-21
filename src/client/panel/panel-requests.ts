/**
 * Panel-level request callbacks shared by the repository controls, the
 * command bus and the operation prompts. Pure factory: no React state.
 */

import type { CommitMode } from './commit-mode.ts'
import type { ConfirmState } from './confirm.ts'
import type { ChangeActionsState } from './hooks/useChangeActions.ts'
import type { CommitDetailsState } from './hooks/useCommitDetails.ts'
import type { OutputLogState } from './hooks/useOutputLog.ts'
import type { PanelRepositoryState } from './hooks/usePanelRepository.ts'
import type { PanelSurfaceControls, PanelSurfaceState } from './hooks/usePanelSurfaces.ts'
import type { PanelRefs } from './menu.ts'

/** Inputs of {@link createPanelRequests}. */
export interface PanelRequestsOptions {
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Surface state and confirm controls. */
  readonly surfaces: PanelSurfaceControls
  /** Surface dispatcher. */
  readonly dispatch: PanelSurfaceControls['dispatch']
  /** Change actions and draft state. */
  readonly actions: ChangeActionsState
  /** Repository discovery state. */
  readonly repositories: PanelRepositoryState['repositories']
  /** Status loader owned by the repository hook. */
  readonly loadStatus: PanelRepositoryState['statusState']['loadStatus']
  /** History reload owned by the repository hook. */
  readonly reloadHistory: PanelRepositoryState['reloadHistory']
  /** Open covering card, or null. */
  readonly card: PanelSurfaceState['card']
  /** Selected commit details state. */
  readonly details: CommitDetailsState
  /** Active output channel state. */
  readonly output: OutputLogState
}

/** Guarded callbacks the panel passes to its controls and menus. */
export interface PanelRequests {
  /** Open or close the confirmation prompt, guarding a running write. */
  readonly requestConfirmation: (next: ConfirmState | null) => void
  /** Run an operation that opens a reference form, guarding a running write. */
  readonly requestReference: (open: () => void) => void
  /** Run one commit variant through the draft and confirmation path. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Refresh the repository list, status, history, details and output. */
  readonly refreshAll: () => void
}

/**
 * Build the panel's guarded request callbacks.
 * @param options - refs, surface controls, actions, loaders and card state.
 * @returns the guarded callbacks.
 */
export function createPanelRequests(options: PanelRequestsOptions): PanelRequests {
  const { refs, surfaces, dispatch, actions, repositories, loadStatus, reloadHistory } = options
  const { message } = actions
  const requestConfirmation = (next: ConfirmState | null): void => {
    if (refs.busy.current !== null) return
    if (next !== null) actions.setActionFailure(null)
    surfaces.confirm.open(next)
  }
  const requestReference = (open: () => void): void => {
    if (refs.busy.current !== null) return
    actions.setActionFailure(null)
    open()
  }
  const requestCommit = (mode: CommitMode): void => {
    if (refs.busy.current !== null || message.trim() === '') return
    dispatch({ type: 'prepare-commit' })
    actions.setActionFailure(null)
    actions.requestCommit(mode)
  }
  const refreshAll = (): void => {
    actions.setActionFailure(null)
    void repositories.reload()
    void loadStatus({ silent: true })
    void reloadHistory()
    if (options.card?.kind === 'details') options.details.retryCommit()
    if (options.card?.kind === 'output') options.output.refresh()
  }
  return { requestConfirmation, requestReference, requestCommit, refreshAll }
}
