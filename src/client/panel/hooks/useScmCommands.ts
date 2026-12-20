/**
 * The Source Control menu's commands.
 *
 * One entry point runs every row: the hook merges the shared remote and
 * checkout tables with this menu's own declarations and the commands it
 * borrows from the hooks that already own them, so a row never re-spells a
 * guard, a request or a notice. Adding a command is a table entry plus a menu
 * row.
 */

import type {
  ChangeSort,
  ChangeView,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
  StashEntry,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { CHECKOUT_COMMANDS, type CheckoutCommandArgs } from '../commands/checkout.ts'
import type { CommandContext, CommandSurface, PanelCommand } from '../commands/context.ts'
import { REMOTE_COMMANDS, type RemoteCommandArgs } from '../commands/remote.ts'
import { delegate, runCommand } from '../commands/run.ts'
import {
  type CommandCallArgs,
  SCM_COMMANDS,
  type ScmBorrowedCommandArgs,
  type ScmCommandArgs,
  type ScmCommandId,
  type ScmCommandRunner,
  type ScmDeclaredCommandArgs,
} from '../commands/scm.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelRefs } from '../menu.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import type { Perform } from './useChangeActions.ts'

/** Remote commands the menu borrows from the remote action hook. */
export type ScmRemoteActions = {
  /** Start the publish flow. */
  readonly publish: () => void
  /** Open the Add Remote form. */
  readonly openAddRemote: () => void
  /** Read the remotes and open the Remove Remote form. */
  readonly openRemoveRemote: () => void
}

/** Reference commands the menu borrows from the commit-menu action hook. */
export type ScmReferenceActions = {
  /** Ask for a new branch name at one commit. */
  readonly createBranch: (oid: string) => void
  /** Ask for a new tag name at one commit. */
  readonly createTag: (oid: string) => void
  /** Ask before deleting one local branch. */
  readonly deleteBranch: (branch: string) => void
}

/** Inputs of {@link useScmCommands}. */
export interface UseScmCommandsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for command contexts. */
  readonly sessionCall: SessionCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Busy-locked action wrapper, already invalidating the reference caches. */
  readonly perform: Perform
  /** Ask the panel to close the toolbar menu. */
  readonly close: () => void
  /** Ask the panel to show a confirmation. */
  readonly setConfirm: (confirm: ConfirmState) => void
  /** Ask the panel to open an SCM form. */
  readonly openDialog: (dialog: ScmDialogState) => void
  /** Run one commit variant through the panel's confirm/refresh wrapper. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Stage every unstaged change, through the panel's existing action. */
  readonly stageAll: () => void
  /** Unstage every staged change, through the panel's existing action. */
  readonly unstageAll: () => void
  /** Ask before discarding every unstaged change. */
  readonly discardAll: () => void
  /** Open the output card. */
  readonly onShowOutput: () => void
  /** Open the details card for one stash commit. */
  readonly onShowStash: (entry: StashEntry) => void
  /** Switch every change group to one file view. */
  readonly onView: (view: ChangeView) => void
  /** Change the change-list order. */
  readonly onSort: (sort: ChangeSort) => void
  /** Remote commands owned by `useRemoteActions`. */
  readonly remote: ScmRemoteActions
  /** Reference commands owned by `useCommitMenuActions`. */
  readonly reference: ScmReferenceActions
  /** Stashes the menu has read, counted for the drop-all confirmation. */
  readonly stashCount: number
}

/** The Source Control menu's command entry point. */
export interface ScmCommandsState {
  /** Run one menu command by name. */
  readonly run: ScmCommandRunner
}

/** Every declared command id, including the ones only another surface uses. */
type DeclaredCommandId =
  | keyof RemoteCommandArgs
  | keyof CheckoutCommandArgs
  | keyof ScmDeclaredCommandArgs
  | keyof ScmBorrowedCommandArgs

/**
 * Own the Source Control menu's commands.
 * @param options - hook inputs.
 * @returns the menu's single command entry point.
 */
export function useScmCommands(options: UseScmCommandsOptions): ScmCommandsState {
  const {
    call,
    sessionCall,
    t,
    refs,
    repo,
    perform,
    close,
    setConfirm,
    openDialog,
    requestCommit,
    stageAll,
    unstageAll,
    discardAll,
    onShowOutput,
    onShowStash,
    onView,
    onSort,
    remote,
    reference,
    stashCount,
  } = options
  const context: CommandContext = { call, sessionCall, t, repo, refs }
  const surface: CommandSurface = { prepare: close, perform, setConfirm, openForm: openDialog }
  const headOid = repo === null ? null : repo.headOid

  const borrowed = {
    chooseView: delegate<ChangeView>('none', onView),
    chooseSort: delegate<ChangeSort>('none', onSort),
    commit: delegate<CommitMode>('none', requestCommit),
    stageAllChanges: delegate('none', stageAll),
    unstageAllChanges: delegate('none', unstageAll),
    discardAllChanges: delegate('none', discardAll),
    createBranch: delegate('head', () => {
      if (headOid !== null) reference.createBranch(headOid)
    }),
    deleteBranch: delegate<string>('repository', reference.deleteBranch),
    publish: delegate('branch', remote.publish),
    addRemote: delegate('repository', remote.openAddRemote),
    removeRemote: delegate('repository', remote.openRemoveRemote),
    dropAllStashes: {
      ...delegate('repository', () => {
        setConfirm({ kind: 'dropAllStashes', count: stashCount })
      }),
      // An empty stash list has nothing to drop, so the menu stays open.
      ready: () => stashCount > 0,
    },
    viewStash: delegate<StashEntry>('none', onShowStash),
    createTag: delegate('head', () => {
      if (headOid !== null) reference.createTag(headOid)
    }),
    showOutput: delegate('none', onShowOutput),
  }

  const commands: Readonly<Record<DeclaredCommandId, PanelCommand<never>>> = {
    ...REMOTE_COMMANDS,
    ...CHECKOUT_COMMANDS,
    ...SCM_COMMANDS,
    ...borrowed,
  }

  const run = <Key extends ScmCommandId>(
    id: Key,
    ...args: CommandCallArgs<ScmCommandArgs[Key]>
  ): void => {
    // The table is keyed by command id, so one lookup serves every row; the
    // declaration's own argument type is checked where the table is written.
    runCommand(commands[id], context, surface, args[0] as never)
  }

  return { run }
}
