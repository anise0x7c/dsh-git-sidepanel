/**
 * Commit-row mutations and their name/deletion dialogs. Menu commands only
 * choose an operation; every Git write uses the same busy and refresh wrapper as
 * the change actions, and dialog text and focus survive a failed operation.
 * The panel surfaces own the open prompt; this hook owns what the prompt means,
 * which row opened it and when it has completed.
 */

import { useRef } from 'react'
import type { RepositoryCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'
import type { Perform } from './useChangeActions.ts'

/** Open dialog for a graph operation, with editable fields where applicable. */
export type CommitMenuDialog =
  | { readonly kind: 'createBranch'; readonly oid: string; readonly name: string }
  | {
      readonly kind: 'createTag'
      readonly oid: string
      readonly name: string
      readonly message: string
    }
  | { readonly kind: 'deleteBranch'; readonly branch: string }

/** A commit row that can regain focus after its dialog closes. */
export interface CommitMenuInvoker {
  /** Bring the originating row back into the keyboard order. */
  focus(): void
  /** Detached rows cannot be focused after a graph refresh. */
  readonly isConnected?: boolean
}

/** One reference form together with the row that opened it and its identity. */
export interface ReferencePrompt {
  /** Editable fields of the running operation. */
  readonly dialog: CommitMenuDialog
  /** Row that opened the form, or null when no row can take focus back. */
  readonly invoker: CommitMenuInvoker | null
  /** Stable identity; editing a field keeps it, a new form replaces it. */
  readonly id: symbol
}

/** Inputs of {@link useCommitMenuActions}. */
export interface UseCommitMenuActionsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Invalidate the lazy branch list after a successful reference change. */
  readonly onReferencesChanged: () => void
  /** Reference form currently shown by the panel surfaces, or null. */
  readonly prompt: ReferencePrompt | null
  /** Show a reference form, replacing whichever prompt was open. */
  readonly openPrompt: (prompt: ReferencePrompt) => void
  /** Take the reference form away without restoring its row's focus. */
  readonly closePrompt: () => void
  /** Replace the fields of the current form while keeping its identity. */
  readonly updateDialog: (update: (dialog: CommitMenuDialog) => CommitMenuDialog) => void
  /** Whether this form is still the one the panel shows. */
  readonly isCurrentPrompt: (prompt: ReferencePrompt) => boolean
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
  /** Submit the validated dialog through the busy-locked action wrapper. */
  readonly submitDialog: () => void
}

/**
 * Own graph mutations and their dialog state. Branch creation checks out the
 * new branch; an empty tag message makes a lightweight tag, otherwise an
 * annotated one. Deletes use Git's safe, non-forced branch deletion.
 * @param options - RPC, shared wrappers and lazy-list invalidation.
 * @returns command entry points and dialog state.
 */
export function useCommitMenuActions(options: UseCommitMenuActionsOptions): CommitMenuActionsState {
  const {
    call,
    t,
    refs,
    perform,
    onReferencesChanged,
    prompt,
    openPrompt,
    closePrompt,
    updateDialog,
    isCurrentPrompt,
  } = options
  // A native context menu can close without choosing a command, so a recorded
  // row stays pending until a form actually opens on it.
  const pendingInvoker = useRef<CommitMenuInvoker | null>(null)
  const guard = useRequestGuard(refs)

  const rememberTrigger = (element: CommitMenuInvoker): void => {
    pendingInvoker.current = element
  }

  /** Consume the recorded row, falling back to the element that had focus. */
  const takeInvoker = (): CommitMenuInvoker | null => {
    const recorded = pendingInvoker.current
    pendingInvoker.current = null
    if (recorded !== null) return recorded
    if (typeof document === 'undefined') return null
    // A non-browser test runtime has no HTMLElement; the row fallback is then
    // simply absent, exactly as when no element holds focus.
    if (typeof HTMLElement === 'undefined') return null
    const active = document.activeElement
    return active instanceof HTMLElement ? active : null
  }

  const restoreFocus = (element: CommitMenuInvoker | null): void => {
    if (element === null) return
    queueMicrotask(() => {
      if (guard.mounted() && element.isConnected !== false) element.focus()
    })
  }

  const openDialog = (next: CommitMenuDialog): void => {
    // The form carries the row and its own id, so editing a field keeps the
    // same prompt and a replacing form never returns focus to this one's row.
    openPrompt({ dialog: next, invoker: takeInvoker(), id: Symbol('reference prompt') })
  }

  const closeDialog = (): void => {
    // A write in flight owns the form: cancel is inert until it settles, so a
    // stale click cannot clear the prompt the completion still has to close.
    if (refs.busy.current !== null) return
    if (prompt === null || !isCurrentPrompt(prompt)) return
    closePrompt()
    restoreFocus(prompt.invoker)
  }

  const finishDialog = (target: ReferencePrompt): void => {
    // A completion for a form the panel already replaced still refreshes the
    // branch list, but must not close the newer form or steal its focus.
    if (isCurrentPrompt(target)) {
      closePrompt()
      restoreFocus(target.invoker)
    }
    onReferencesChanged()
  }

  const checkoutDetached = (oid: string): void => {
    void perform('checkout', () => call('checkout-detached', { oid }), {
      graph: true,
      notice: t('menu.detached'),
      after: onReferencesChanged,
    })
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
    updateDialog((current) => (current.kind === 'deleteBranch' ? current : { ...current, name }))
  }

  const setMessage = (message: string): void => {
    updateDialog((current) => (current.kind === 'createTag' ? { ...current, message } : current))
  }

  const submitDialog = (): void => {
    if (prompt === null || refs.busy.current !== null) return
    const target = prompt
    const dialog = prompt.dialog
    if (dialog.kind === 'deleteBranch') {
      const branch = dialog.branch
      void perform('deleteBranch', () => call('delete-branch', { branch }), {
        graph: true,
        notice: t('menu.branchDeleted', { name: branch }),
        after: () => finishDialog(target),
      })
      return
    }
    const name = dialog.name.trim()
    if (name === '') return
    if (dialog.kind === 'createBranch') {
      const oid = dialog.oid
      void perform('createBranch', () => call('create-branch', { oid, name }), {
        graph: true,
        notice: t('menu.branchCreated', { name }),
        after: () => finishDialog(target),
      })
      return
    }
    const oid = dialog.oid
    const message = dialog.message.trim()
    void perform('createTag', () => call('create-tag', { oid, name, message }), {
      graph: true,
      notice: t('menu.tagCreated', { name }),
      after: () => finishDialog(target),
    })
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
