/**
 * The remote form's editable values and its submit.
 *
 * Add, Remove and Publish share one form surface: this hook edits the open
 * form's fields and turns a submit into the matching Host write. Add and Remove
 * re-read the configured remotes afterwards, so the list a form offers always
 * matches the repository.
 */

import { useLayoutEffect, useRef } from 'react'
import type { OkResult, RemoteInfo, RepositoryCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import type { Perform } from './useChangeActions.ts'

/** Inputs of {@link useRemoteForm}. */
export interface UseRemoteFormOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Open remote form, or null when none is showing. */
  readonly dialog: RemoteDialogState | null
  /** Ask the panel to close the open remote form. */
  readonly closeDialog: () => void
  /** Ask the panel to replace the open remote form. */
  readonly updateDialog: (update: (dialog: RemoteDialogState) => RemoteDialogState) => void
  /** Read the configured remotes, reusing one in-flight read. */
  readonly loadRemotes: () => Promise<RemoteInfo[] | null>
  /** Push the current branch to one named remote. */
  readonly runPublish: (remote: string) => void
}

/** The open remote form's bindings. */
export interface RemoteFormState {
  /** Change the remote name of the open form. */
  readonly setName: (name: string) => void
  /** Change the URL of the open Add Remote form. */
  readonly setUrl: (url: string) => void
  /** Submit the open form. */
  readonly submitDialog: () => void
}

/**
 * Own the open remote form's fields and submit.
 * @param options - hook inputs.
 * @returns the form bindings.
 */
export function useRemoteForm(options: UseRemoteFormOptions): RemoteFormState {
  const { call, t, refs, perform, dialog, closeDialog, updateDialog, loadRemotes, runPublish } =
    options
  // A completion may land after the panel re-rendered; it closes and re-reads
  // through the newest callbacks instead of the render that started the write.
  const callbacks = useRef({ closeDialog, loadRemotes })
  useLayoutEffect(() => {
    callbacks.current = { closeDialog, loadRemotes }
  }, [closeDialog, loadRemotes])

  const setName = (name: string): void => {
    updateDialog((current) => ({ ...current, name }))
  }

  const setUrl = (url: string): void => {
    updateDialog((current) => ({ ...current, url }))
  }

  const runAddRemote = (name: string, url: string): void => {
    void perform('add-remote', () => call('add-remote', { name, url }), {
      graph: true,
      refreshOnFailure: true,
      notice: t('remote.addDone', { name }),
      after: async () => {
        callbacks.current.closeDialog()
        await callbacks.current.loadRemotes()
      },
    })
  }

  const runRemoveRemote = (name: string): void => {
    void perform(
      'remove-remote',
      async (): Promise<OkResult> => {
        try {
          return await call('remove-remote', { name })
        } catch (error) {
          // The form stays open with its values, but the list it offers must
          // match the repository after a refusal.
          await callbacks.current.loadRemotes()
          throw error
        }
      },
      {
        graph: true,
        refreshOnFailure: true,
        notice: t('remote.removeDone', { name }),
        after: async () => {
          callbacks.current.closeDialog()
          await callbacks.current.loadRemotes()
        },
      },
    )
  }

  const submitDialog = (): void => {
    const current = dialog
    if (current === null || refs.busy.current !== null) return
    if (current.kind === 'publish') {
      if (current.name === '') return
      runPublish(current.name)
      return
    }
    if (current.kind === 'add') {
      const name = current.name.trim()
      const url = current.url.trim()
      if (name === '' || url === '') return
      runAddRemote(name, url)
      return
    }
    if (current.name === '') return
    runRemoveRemote(current.name)
  }

  return { setName, setUrl, submitDialog }
}
