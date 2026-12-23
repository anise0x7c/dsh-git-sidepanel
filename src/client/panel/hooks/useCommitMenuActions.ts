/**
 * Commit-row mutations and their name/deletion dialogs. Menu commands only
 * choose an operation; the pure model decides every guard, form validation,
 * completion target and refresh policy, and the write runtime executes the
 * Host writes under the shared busy lock. The panel surfaces own the open
 * prompt; this hook binds the row invoker, observes prompt changes for focus
 * restoration and dispatches the model's intents.
 */

import { useLayoutEffect, useRef } from 'react'
import { resolveFocusOrigin, restoreFocus as restoreFocusOrigin } from '../focus-origin.ts'
import type { PanelRefs } from '../menu.ts'
import type { CommitMenuDialog, CommitMenuInvoker, ReferencePrompt } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'

export type { CommitMenuDialog, CommitMenuInvoker, ReferencePrompt }

/** Inputs of {@link useCommitMenuActions}. */
export interface UseCommitMenuActionsOptions {
  /** Shared panel refs; `mounted` guards focus restoration. */
  readonly refs: PanelRefs
  /** Panel store owning the open reference form and failure state. */
  readonly store: PanelStore
  /** Panel runtime owning write execution and the busy lock. */
  readonly runtime: PanelRuntime
  /** Reference form currently shown by the panel surfaces, or null. */
  readonly prompt: ReferencePrompt | null
}

/** Commit actions and the current dialog's state. */
export interface CommitMenuActionsState {
  /** Open dialog, or null while only the graph is shown. */
  readonly dialog: CommitMenuDialog | null
  /** Remember the row that opened its native context menu. */
  readonly rememberTrigger: (element: CommitMenuInvoker) => void
  /** Check out a full commit id with detached HEAD. */
  readonly checkoutDetached: (oid: string) => void
  /** Ask for a new branch name at this commit. */
  readonly createBranch: (oid: string) => void
  /** Ask for a new tag name and optional annotation at this commit. */
  readonly createTag: (oid: string) => void
  /** Ask before deleting a non-current local branch. */
  readonly deleteBranch: (branch: string) => void
  /** Edit the branch or tag name. */
  readonly setName: (name: string) => void
  /** Edit the optional tag annotation. */
  readonly setMessage: (message: string) => void
  /** Cancel without Git and return focus to the row that opened the form. */
  readonly closeDialog: () => void
  /** Submit the validated dialog through the busy-locked write path. */
  readonly submitDialog: () => void
}

/**
 * Bind graph mutations and their dialog state to the panel model. Branch
 * creation checks out the new branch; an empty tag message makes a lightweight
 * tag, otherwise an annotated one. Deletes use Git's safe, non-forced branch
 * deletion.
 * @param options - shared refs, store, runtime and the current reference form.
 * @returns command entry points and dialog state.
 */
export function useCommitMenuActions(options: UseCommitMenuActionsOptions): CommitMenuActionsState {
  const { refs, store, runtime, prompt } = options
  // A native context menu can close without choosing a command, so a recorded
  // row stays pending until a form actually opens on it.
  const pendingInvoker = useRef<CommitMenuInvoker | null>(null)
  const previousPrompt = useRef<ReferencePrompt | null>(prompt)

  // Closing the form returns focus to the row that opened it once the closing
  // render commits. A newer prompt that replaced it keeps its own focus.
  useLayoutEffect(() => {
    const previous = previousPrompt.current
    previousPrompt.current = prompt
    if (previous === null || prompt !== null) return
    if (store.getState().surfaces.prompt !== null) return
    restoreFocusOrigin(previous.invoker, () => refs.mounted.current)
  }, [prompt, refs, store])

  const rememberTrigger = (element: CommitMenuInvoker): void => {
    pendingInvoker.current = element
  }

  /** Consume the recorded row, falling back to the element that had focus. */
  const takeInvoker = (): CommitMenuInvoker | null => {
    const recorded = pendingInvoker.current
    pendingInvoker.current = null
    if (recorded !== null) return recorded
    return resolveFocusOrigin()
  }

  const openDialog = (next: CommitMenuDialog): void => {
    const recorded = pendingInvoker.current
    // The form carries the row and its own id, so editing a field keeps the
    // same prompt and a replacing form never returns focus to this one's row.
    const nextPrompt: ReferencePrompt = {
      dialog: next,
      invoker: takeInvoker(),
      id: Symbol('reference prompt'),
    }
    store.dispatch({ type: 'changes/reference-requested', prompt: nextPrompt })
    const current = store.getState().surfaces.prompt
    if (current?.kind !== 'reference' || current.value.id !== nextPrompt.id) {
      // The model refused the request (a write holds the lock); keep the
      // recorded row pending for the next form that actually opens.
      pendingInvoker.current = recorded
    }
  }

  const closeDialog = (): void => {
    store.dispatch({ type: 'changes/reference-close-requested' })
  }

  const checkoutDetached = (oid: string): void => {
    void runtime.writes.request({ type: 'changes/checkout-detached-requested', oid })
  }

  const createBranch = (oid: string): void => {
    openDialog({ kind: 'createBranch', oid, name: '' })
  }

  const createTag = (oid: string): void => {
    openDialog({ kind: 'createTag', oid, name: '', message: '' })
  }

  const deleteBranch = (branch: string): void => {
    openDialog({ kind: 'deleteBranch', branch })
  }

  const setName = (name: string): void => {
    store.dispatch({ type: 'changes/reference-field-set', field: 'name', value: name })
  }

  const setMessage = (message: string): void => {
    store.dispatch({ type: 'changes/reference-field-set', field: 'message', value: message })
  }

  const submitDialog = (): void => {
    void runtime.writes.request({ type: 'changes/reference-submit-requested' })
  }

  return {
    dialog: prompt?.dialog ?? null,
    rememberTrigger,
    checkoutDetached,
    createBranch,
    createTag,
    deleteBranch,
    setName,
    setMessage,
    closeDialog,
    submitDialog,
  }
}
