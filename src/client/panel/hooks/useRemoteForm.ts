/**
 * Bindings of the open remote form.
 *
 * The form state lives only in `surfaces.prompt`; validation, busy guards and
 * completion belong to the pure model. This hook only forwards field edits,
 * cancel and submit to the store and write runtime and decides nothing about
 * state or request validity.
 */

import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'

/** The open remote form's bindings. */
export interface RemoteFormState {
  /** Change the remote name of the open form. */
  readonly setName: (name: string) => void
  /** Change the URL of the open Add Remote form. */
  readonly setUrl: (url: string) => void
  /** Submit the open form through the model's busy-locked transition. */
  readonly submitDialog: () => void
  /** Close the open remote form without running Git. */
  readonly closeDialog: () => void
}

/**
 * Bind one remote form to the store and write runtime.
 * @param store - panel store owning the prompt.
 * @param runtime - panel runtime owning write execution.
 * @returns field, submit and cancel bindings.
 */
export function useRemoteForm(store: PanelStore, runtime: PanelRuntime): RemoteFormState {
  return {
    setName: (name: string) => {
      store.dispatch({ type: 'remote/field-set', field: 'name', value: name })
    },
    setUrl: (url: string) => {
      store.dispatch({ type: 'remote/field-set', field: 'url', value: url })
    },
    submitDialog: () => {
      void runtime.writes.request({ type: 'remote/submit-requested' })
    },
    closeDialog: () => {
      store.dispatch({ type: 'remote/close-requested' })
    },
  }
}
