/**
 * Wires the shared menu command bus to one rendered panel: change, branch and
 * reference operations, confirmations and diff openers owned by the runtime.
 * The root composition supplies the narrow feature callbacks and this hook
 * subscribes the panel to the bus once.
 */

import type { CommandBus } from '../../menu/bus.ts'
import type { Notify } from '../../toast/notify.ts'
import type { ChangeEntry, CommitSummary, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelStore } from '../panel-store.ts'
import type { BranchesState } from './useBranches.ts'
import type { ChangeActionsState } from './useChangeActions.ts'
import type { CommitMenuActionsState } from './useCommitMenuActions.ts'
import { useMenuCommands } from './useMenuCommands.ts'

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
  /** Panel store holding the live busy lock the bus guard reads. */
  readonly store: PanelStore
  /** Per-panel id used to keep commands scoped to this panel. */
  readonly panelId: string
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Loaded graph commits, for resolving viewed commits. */
  readonly historyGraph: readonly CommitSummary[] | null
  /** All changed files. */
  readonly files: readonly ChangeEntry[]
  /** Staged files. */
  readonly stagedFiles: readonly ChangeEntry[]
  /** Unstaged files. */
  readonly changedFiles: readonly ChangeEntry[]
  /** Conflicted files. */
  readonly mergeFiles: readonly ChangeEntry[]
  /** Refresh status and history. */
  readonly refreshAll: () => void
  /** Stage entries. */
  readonly stage: ChangeActionsState['stage']
  /** Unstage entries. */
  readonly unstage: ChangeActionsState['unstage']
  /** Resolve one unresolved conflict path. */
  readonly resolveConflict: ChangeActionsState['resolveConflict']
  /** Add a repository-relative path to .gitignore. */
  readonly ignore: ChangeActionsState['ignore']
  /** Check out one local branch head. */
  readonly checkout: BranchesState['checkout']
  /** Check out a commit without attaching a branch. */
  readonly checkoutDetached: CommitMenuActionsState['checkoutDetached']
  /** Ask for a new branch name at a commit. */
  readonly createBranch: CommitMenuActionsState['createBranch']
  /** Ask for a new tag name at a commit. */
  readonly createTag: CommitMenuActionsState['createTag']
  /** Open the branch-deletion confirmation. */
  readonly deleteBranch: CommitMenuActionsState['deleteBranch']
  /** Show one listed commit's details card. */
  readonly showDetails: (commit: CommitSummary) => void
  /** Open the confirmation dialog. */
  readonly setConfirm: (confirm: ConfirmState | null) => void
  /** Open one file's diff. */
  readonly openDiff: (entry: ChangeEntry, mode: 'staged' | 'changes', repoKey?: string) => void
  /** Resolve another selected repository's change pools by canonical root. */
  readonly repositoryEntries?: (repoKey: string) => {
    readonly repo: RepositoryStatus | null
    readonly files: readonly ChangeEntry[]
    readonly stagedFiles: readonly ChangeEntry[]
    readonly changedFiles: readonly ChangeEntry[]
    readonly mergeFiles: readonly ChangeEntry[]
  } | null
}

/**
 * Subscribe the panel to the shared menu command bus.
 * @param options - panel wiring and narrow feature callbacks.
 */
export function usePanelCommands(options: UsePanelCommandsOptions): void {
  const {
    sessionId,
    t,
    notify,
    commands,
    store,
    panelId,
    repo,
    historyGraph,
    files,
    stagedFiles,
    changedFiles,
    mergeFiles,
    refreshAll,
    stage,
    unstage,
    resolveConflict,
    ignore,
    checkout,
    checkoutDetached,
    createBranch,
    createTag,
    deleteBranch,
    showDetails,
    setConfirm,
    openDiff,
    repositoryEntries,
  } = options
  useMenuCommands(commands, {
    sessionId,
    panelId,
    repo,
    isBusy: () => store.getState().changes.busy !== null,
    t,
    files,
    stagedFiles,
    changedFiles,
    mergeFiles,
    refreshAll,
    stage,
    unstage,
    resolveConflict,
    ignore,
    checkout,
    checkoutDetached,
    createBranch,
    createTag,
    deleteBranch,
    viewCommit: (oid) => {
      const commit = historyGraph?.find((candidate) => candidate.oid === oid)
      if (commit === undefined) return false
      showDetails(commit)
      return true
    },
    setConfirm,
    notify,
    openDiff,
    ...(repositoryEntries === undefined ? {} : { repositoryEntries }),
  })
}
