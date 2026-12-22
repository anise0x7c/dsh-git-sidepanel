/**
 * Wires the shared menu command bus to one rendered panel: change, branch and
 * reference operations, confirmations and diff openers owned by the runtime.
 */

import type { CommandBus } from '../../menu/bus.ts'
import type { Notify } from '../../toast/notify.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelRequests } from '../panel-requests.ts'
import { useMenuCommands } from './useMenuCommands.ts'
import type { PanelCardsState } from './usePanelCards.ts'
import type { PanelOperationsState } from './usePanelOperations.ts'
import type { PanelRepositoryState } from './usePanelRepository.ts'
import type { PanelSurfaceControls } from './usePanelSurfaces.ts'

/** Inputs of {@link usePanelCommands}. */
export interface UsePanelCommandsOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Host Toast delivery for stale/busy feedback. */
  readonly notify: Notify
  /** Plugin-owned bus the panel subscribes to. */
  readonly commands: CommandBus
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository state and derived rows. */
  readonly repository: PanelRepositoryState
  /** Operation controllers. */
  readonly operations: PanelOperationsState
  /** Card and diff controllers. */
  readonly cards: PanelCardsState
  /** Shared surface state and controls. */
  readonly surfaces: PanelSurfaceControls
  /** Guarded request callbacks. */
  readonly requests: PanelRequests
}

/**
 * Subscribe the panel to the shared menu command bus.
 * @param options - runtime controllers and request callbacks.
 */
export function usePanelCommands(options: UsePanelCommandsOptions): void {
  const { t, refs, repository, operations, cards, surfaces, requests } = options
  const { statusState, history, files, groups } = repository
  const { actions, branch, reference } = operations
  const { mergeRows, stagedRows, changedRows } = groups
  const { dispatch } = surfaces
  const { panelId } = statusState
  useMenuCommands(options.commands, {
    sessionId: options.sessionId,
    panelId,
    repo: repository.repo,
    busyRef: refs.busy,
    t,
    files,
    stagedFiles: stagedRows,
    changedFiles: changedRows,
    mergeFiles: mergeRows,
    refreshAll: requests.refreshAll,
    stage: actions.stage,
    unstage: actions.unstage,
    ignore: actions.ignore,
    checkout: branch.checkout,
    checkoutDetached: reference.checkoutDetached,
    createBranch: (oid) => requests.requestReference(() => reference.createBranch(oid)),
    createTag: (oid) => requests.requestReference(() => reference.createTag(oid)),
    deleteBranch: (name) => requests.requestReference(() => reference.deleteBranch(name)),
    viewCommit: (oid) => {
      const commit = history.graph?.find((candidate) => candidate.oid === oid)
      if (commit === undefined) return false
      dispatch({ type: 'show-details', commit })
      return true
    },
    setConfirm: requests.requestConfirmation,
    notify: options.notify,
    openDiff: cards.diff.openDiff,
  })
}
