/**
 * Source Control menu state and commands.
 *
 * The toolbar is presentational, so GitPanel calls this hook once and hands the
 * returned slices to `ScmToolbar` and to the SCM prompt. The hook itself only
 * composes: `useScmLists` binds the five lazy lists and their reload intent,
 * `useScmCommands` maps the menu's single entry point onto model events, and
 * `useScmDialog` owns the forms' focus origin and model-backed submissions.
 */

import type { ChangeSort, ChangeView, StashEntry } from '../../types/domain.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { PanelRefs } from '../menu.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import type { ScmMenuData } from '../scm-lists.ts'
import { type ScmCommandsState, type ScmRemoteActions, useScmCommands } from './useScmCommands.ts'
import { type ScmFormState, useScmDialog } from './useScmDialog.ts'
import { type ScmListsState, useScmLists } from './useScmLists.ts'

export type { ScmListState, ScmMenuData } from '../scm-lists.ts'
export type { ScmFormState } from './useScmDialog.ts'

/** The prompt-layer subset of {@link ScmActionsState}. */
export type ScmPromptModel = ScmFormState

/** Inputs of {@link useScmActions}. */
export interface UseScmActionsOptions {
  /** Panel store owning the open form and its values. */
  readonly store: PanelStore
  /** Panel runtime owning write execution and the shared busy lock. */
  readonly runtime: PanelRuntime
  /** Shared panel refs; `mounted` guards reads and focus restoration. */
  readonly refs: PanelRefs
  /** Ask the panel to open or close the toolbar menu. */
  readonly onOpenChange: (open: boolean) => void
  /** Run one commit variant through the model's commit intent. */
  readonly requestCommit: (mode: CommitMode) => void
  /** Remember the control that will open the next confirmation. */
  readonly captureConfirm: () => void
  /** Open the details card for one stash commit. */
  readonly onShowStash: (entry: StashEntry) => void
  /** Switch every change group to one file view. */
  readonly onView: (view: ChangeView) => void
  /** Change the change-list order. */
  readonly onSort: (sort: ChangeSort) => void
  /** Remote commands owned by `useRemoteActions`. */
  readonly remote: ScmRemoteActions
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
 * @param options - panel wiring and borrowed callbacks.
 * @returns the menu's lists, form bindings and command entry point.
 */
export function useScmActions(options: UseScmActionsOptions): ScmActionsState {
  const { refs } = options
  const lists: ScmListsState = useScmLists({
    store: options.store,
  })
  const form = useScmDialog({
    store: options.store,
    runtime: options.runtime,
    refs,
  })
  const commands = useScmCommands({
    runtime: options.runtime,
    close: () => {
      options.onOpenChange(false)
    },
    requestCommit: options.requestCommit,
    onShowStash: options.onShowStash,
    onView: options.onView,
    onSort: options.onSort,
    remote: options.remote,
    stashCount: lists.lists.stashes.items.length,
    captureFormOrigin: form.captureOrigin,
    captureConfirmOrigin: options.captureConfirm,
  })

  return {
    lists: lists.lists,
    reload: lists.reload,
    form,
    commands,
  }
}
