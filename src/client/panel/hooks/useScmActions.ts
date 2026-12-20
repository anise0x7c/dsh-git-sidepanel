/**
 * Source Control menu state and commands.
 *
 * The toolbar is presentational, so GitPanel calls this hook once and hands the
 * returned slices to `ScmToolbar` and to the SCM prompt. The hook itself only
 * composes: `useScmLists` reads the five lazy lists, `useScmCommands` builds the
 * menu's single command entry point from the shared command tables, and
 * `useScmDialog` owns the forms.
 */

import { useRef } from 'react'
import type {
  ChangeSort,
  ChangeView,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
  StashEntry,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelRefs } from '../menu.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import type { ScmMenuData } from '../scm-lists.ts'
import type { Perform } from './useChangeActions.ts'
import {
  type ScmCommandsState,
  type ScmReferenceActions,
  type ScmRemoteActions,
  useScmCommands,
} from './useScmCommands.ts'
import { type ScmFormState, useScmDialog } from './useScmDialog.ts'
import { type ScmListsState, useScmLists } from './useScmLists.ts'

export type { ScmListState, ScmMenuData } from '../scm-lists.ts'
export type { ScmFormState } from './useScmDialog.ts'

/** Element that can take focus back when an idle SCM form is cancelled. */
interface ScmFocusTarget {
  focus(): void
  readonly isConnected?: boolean
}

/** Read the currently focused document element when it can regain focus. */
function activeFocusTarget(): ScmFocusTarget | null {
  if (typeof document === 'undefined') return null
  const active = document.activeElement as unknown as Partial<ScmFocusTarget> | null
  return active !== null && active !== undefined && typeof active.focus === 'function'
    ? (active as ScmFocusTarget)
    : null
}

/** The prompt-layer subset of {@link ScmActionsState}. */
export type ScmPromptModel = ScmFormState

/** Inputs of {@link useScmActions}. */
export interface UseScmActionsOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for clone and creation. */
  readonly sessionCall: SessionCall
  /** Refresh the repository list after a successful clone. */
  readonly onRepositoryCloned?: () => void
  /** Refresh the list and select the repository created by `init`. */
  readonly onRepositoryCreated?: (repoId: string) => void
  /** Shared panel refs; `busy` guards every write and `mounted` guards reads. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Selected repository identity. */
  readonly repoId: string | null
  /** Whether the toolbar menu is open. Opening is the lazy-read trigger. */
  readonly open: boolean
  /** Ask the panel to open or close the toolbar menu. */
  readonly onOpenChange: (open: boolean) => void
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Run one commit variant through the panel's confirm/refresh wrapper. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Ask the panel to show a confirmation. */
  readonly setConfirm: (confirm: ConfirmState) => void
  /** Discard cached reference lists after a menu write (the toolbar picker). */
  readonly onReferencesChanged?: () => void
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
  /** Open SCM form, or null. */
  readonly dialog: ScmDialogState | null
  /** Ask the panel to open an SCM form. */
  readonly openDialog: (dialog: ScmDialogState) => void
  /** Ask the panel to close the SCM form without running Git. */
  readonly closeDialog: () => void
  /** Ask the panel to replace the open SCM form. */
  readonly updateDialog: (update: (dialog: ScmDialogState) => ScmDialogState) => void
}

/** State and commands the toolbar renders. */
export interface ScmActionsState {
  /** Lazy lists, loading flags and failures per submenu. */
  readonly lists: ScmMenuData
  /** Re-read every list; failed submenus offer this through their note. */
  readonly reload: () => void
  /** The open form and its bindings. */
  readonly form: ScmFormState
  /** The menu's command entry point. */
  readonly commands: ScmCommandsState
}

/**
 * Own the Source Control menu's lists, commands and forms.
 *
 * Every command closes the menu before it starts (a form prompt closes it and
 * then opens), guards the shared busy lock again, and reports success through
 * the same `perform` wrapper as the inline controls. Reference writes also
 * clear the toolbar picker's lazy branch cache, so every menu write goes through one
 * wrapper here.
 * @param options - panel wiring, repository summary and the borrowed commands.
 * @returns the menu's lists, form bindings and command entry point.
 */
export function useScmActions(options: UseScmActionsOptions): ScmActionsState {
  const { t, call, sessionCall, refs, repo, open, onOpenChange, perform, onReferencesChanged } =
    options
  const lists: ScmListsState = useScmLists({ call, refs, repo, repoId: options.repoId, open })
  const formTrigger = useRef<ScmFocusTarget | null>(null)

  // Every SCM form opens through one entry point, so it can remember the
  // control that held focus before the menu retired or the prompt took over.
  const openForm = (dialog: ScmDialogState): void => {
    formTrigger.current = activeFocusTarget()
    options.openDialog(dialog)
  }

  const closeFormAfterSubmit = (): void => {
    formTrigger.current = null
    options.closeDialog()
  }

  const cancelForm = (): void => {
    const target = formTrigger.current
    formTrigger.current = null
    options.closeDialog()
    if (target === null) return
    queueMicrotask(() => {
      if (target.isConnected !== false) target.focus()
    })
  }

  // Reference writes clear the toolbar picker's lazy branch cache as well; every menu
  // write uses this wrapper, so a fetch that changes nothing only costs one
  // later read.
  const run: Perform = (name, operation, actionOptions) =>
    perform(name, operation, {
      ...actionOptions,
      after: async (result) => {
        await actionOptions?.after?.(result)
        onReferencesChanged?.()
      },
    })

  const commands = useScmCommands({
    call,
    sessionCall,
    t,
    refs,
    repo,
    perform: run,
    close: () => {
      onOpenChange(false)
    },
    setConfirm: options.setConfirm,
    openDialog: openForm,
    requestCommit: options.requestCommit,
    stageAll: options.stageAll,
    unstageAll: options.unstageAll,
    discardAll: options.discardAll,
    onShowOutput: options.onShowOutput,
    onShowStash: options.onShowStash,
    onView: options.onView,
    onSort: options.onSort,
    remote: options.remote,
    reference: options.reference,
    stashCount: lists.lists.stashes.items.length,
  })

  const form = useScmDialog({
    call,
    sessionCall,
    t,
    refs,
    repo,
    perform: run,
    dialog: options.dialog,
    closeDialog: closeFormAfterSubmit,
    updateDialog: options.updateDialog,
    ...(options.onRepositoryCloned === undefined
      ? {}
      : { onRepositoryCloned: options.onRepositoryCloned }),
    ...(options.onRepositoryCreated === undefined
      ? {}
      : { onRepositoryCreated: options.onRepositoryCreated }),
  })

  return {
    lists: lists.lists,
    reload: lists.reload,
    form: { ...form, closeDialog: cancelForm },
    commands,
  }
}
