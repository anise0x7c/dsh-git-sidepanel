/**
 * The Source Control menu's forms.
 *
 * The panel surfaces own which form is open; this hook edits its fields and
 * turns a submit into the matching Host write. The clone folder follows the
 * typed URL until the user edits the folder itself, and leaving the clone form
 * re-arms that suggestion for next time.
 */

import { useEffect, useRef } from 'react'
import type { RepositoryCall, RepositoryStatus, SessionCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommandContext, CommandSurface } from '../commands/context.ts'
import { runCommand } from '../commands/run.ts'
import { SCM_SUBMISSIONS } from '../commands/scm.ts'
import type { PanelRefs } from '../menu.ts'
import { cloneFolderName, type InitDialogValues, type ScmDialogState } from '../scm-dialog.ts'
import type { Perform } from './useChangeActions.ts'

/** Inputs of {@link useScmDialog}. */
export interface UseScmDialogOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for clone and creation. */
  readonly sessionCall: SessionCall
  /** Refresh the repository list after a successful clone. */
  readonly onRepositoryCloned?: () => void
  /** Refresh the list and select the repository created by `init`. */
  readonly onRepositoryCreated?: (repoId: string) => void
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Open SCM form, or null. */
  readonly dialog: ScmDialogState | null
  /** Ask the panel to close the SCM form without running Git. */
  readonly closeDialog: () => void
  /** Ask the panel to replace the open SCM form. */
  readonly updateDialog: (update: (dialog: ScmDialogState) => ScmDialogState) => void
}

/** The prompt-layer subset of the Source Control menu. */
export interface ScmFormState {
  /** Open form, or null. */
  readonly dialog: ScmDialogState | null
  /** Close the open form without running Git. */
  readonly closeDialog: () => void
  /** Submit the open form through the shared busy lock. */
  readonly submitDialog: () => void
  /** Edit the clone URL; an untouched folder follows its suggested name. */
  readonly setCloneUrl: (url: string) => void
  /** Edit the clone folder and stop following the URL. */
  readonly setClonePath: (path: string) => void
  /** Edit one New Repository form field. */
  readonly setInit: (patch: Partial<InitDialogValues>) => void
  /** Edit the create-branch-from or rename-branch name. */
  readonly setName: (name: string) => void
  /** Edit the tag of the Delete Remote Tag form. */
  readonly setTag: (tag: string) => void
  /** Edit the ref of the Checkout Commit form. */
  readonly setRef: (ref: string) => void
}

/**
 * Own the Source Control menu's form bindings.
 * @param options - hook inputs.
 * @returns the open form and its bindings.
 */
export function useScmDialog(options: UseScmDialogOptions): ScmFormState {
  const { call, sessionCall, t, refs, repo, perform, dialog, closeDialog, updateDialog } = options
  // The clone folder follows the URL until the user edits the folder itself.
  const pathEdited = useRef(false)

  // Leaving the clone form re-arms the URL-to-folder suggestion for next time.
  const dialogKind = dialog === null ? null : dialog.kind
  useEffect(() => {
    if (dialogKind !== 'clone') pathEdited.current = false
  }, [dialogKind])

  const context: CommandContext = { call, sessionCall, t, repo, refs }
  // A submit runs from the open form, which the menu already retired.
  const surface: CommandSurface = { prepare: () => {}, perform }

  const submitDialog = (): void => {
    const current = dialog
    if (current === null) return
    const after = (result: unknown): void => {
      closeDialog()
      if (current.kind === 'clone') options.onRepositoryCloned?.()
      if (current.kind === 'init') {
        const repoId =
          result !== null &&
          typeof result === 'object' &&
          'repoId' in result &&
          typeof result.repoId === 'string'
            ? result.repoId
            : null
        if (repoId === null) options.onRepositoryCloned?.()
        else options.onRepositoryCreated?.(repoId)
      }
    }
    if (current.kind === 'clone') {
      runCommand(
        SCM_SUBMISSIONS.clone,
        context,
        surface,
        { url: current.url.trim(), path: current.path.trim() },
        { after },
      )
      return
    }
    if (current.kind === 'init') {
      runCommand(
        SCM_SUBMISSIONS.init,
        context,
        surface,
        {
          branch: current.branch.trim(),
          objectFormat: current.objectFormat,
        },
        { after },
      )
      return
    }
    if (current.kind === 'checkoutRef') {
      runCommand(
        SCM_SUBMISSIONS.checkoutRef,
        context,
        surface,
        { ref: current.ref.trim() },
        { after },
      )
      return
    }
    if (current.kind === 'createBranchFrom') {
      runCommand(
        SCM_SUBMISSIONS.createBranchFrom,
        context,
        surface,
        { source: current.source, name: current.name.trim() },
        { after },
      )
      return
    }
    if (current.kind === 'renameBranch') {
      runCommand(
        SCM_SUBMISSIONS.renameBranch,
        context,
        surface,
        { name: current.name.trim() },
        { after },
      )
      return
    }
    runCommand(
      SCM_SUBMISSIONS.deleteRemoteTag,
      context,
      surface,
      { remote: current.remote, tag: current.tag.trim() },
      { after },
    )
  }

  const setCloneUrl = (url: string): void => {
    updateDialog((current) => {
      if (current.kind !== 'clone') return current
      return pathEdited.current
        ? { ...current, url }
        : { ...current, url, path: cloneFolderName(url) }
    })
  }

  const setClonePath = (path: string): void => {
    pathEdited.current = true
    updateDialog((current) => (current.kind === 'clone' ? { ...current, path } : current))
  }

  const setInit = (patch: Partial<InitDialogValues>): void => {
    updateDialog((current) => (current.kind === 'init' ? { ...current, ...patch } : current))
  }

  const setName = (name: string): void => {
    updateDialog((current) => {
      if (current.kind !== 'createBranchFrom' && current.kind !== 'renameBranch') return current
      return { ...current, name }
    })
  }

  const setTag = (tag: string): void => {
    updateDialog((current) => (current.kind === 'deleteRemoteTag' ? { ...current, tag } : current))
  }

  const setRef = (ref: string): void => {
    updateDialog((current) => (current.kind === 'checkoutRef' ? { ...current, ref } : current))
  }

  return {
    dialog,
    closeDialog,
    submitDialog,
    setCloneUrl,
    setClonePath,
    setInit,
    setName,
    setTag,
    setRef,
  }
}
