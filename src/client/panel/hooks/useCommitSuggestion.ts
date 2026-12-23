/**
 * Commit-message drafting and model-assisted suggestion binding for the
 * selected repository. The draft and suggestion request state live in the
 * panel store; the write runtime owns the generation request, timeout and
 * abort controller. This hook only subscribes and dispatches model events.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import { selectMessage, selectSuggestionBusy } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

export { SUGGEST_TIMEOUT_MS } from '../panel-write-runtime.ts'

/** Inputs of {@link useCommitSuggestion}. */
export interface UseCommitSuggestionOptions {
  /** Panel store holding drafts and suggestion state. */
  readonly store: PanelStore
  /** Panel runtime owning the generation request and request identity. */
  readonly runtime: PanelRuntime
}

/** Commit-message draft text and its model-assisted suggestion controls. */
export interface CommitSuggestionState {
  /** Commit message draft. */
  readonly message: string
  /** Update the commit message draft. */
  readonly setMessage: Dispatch<SetStateAction<string>>
  /** Whether the model is writing the current commit message. */
  readonly suggesting: boolean
  /** Ask the session's model for a commit message and fill the box. */
  readonly suggest: () => void
  /** Invalidate any in-flight suggestion answer, as a commit does. */
  readonly invalidateSuggestion: () => void
}

/**
 * Bind the commit-message draft and suggestion controls to the panel store.
 * @param options - store and panel runtime.
 * @returns the draft, its setter and the suggestion controls.
 */
export function useCommitSuggestion(options: UseCommitSuggestionOptions): CommitSuggestionState {
  const { store, runtime } = options
  const message = usePanelSelector(store, selectMessage)
  const suggesting = usePanelSelector(store, selectSuggestionBusy)
  const setMessage = useCallback<Dispatch<SetStateAction<string>>>(
    (next) => {
      const current = selectMessage(store.getState())
      const value = typeof next === 'function' ? next(current) : next
      store.dispatch({ type: 'changes/message-set', text: value })
    },
    [store],
  )
  return {
    message,
    setMessage,
    suggesting,
    suggest: () => {
      void runtime.writes.request({ type: 'changes/suggestion-requested' })
    },
    invalidateSuggestion: () => {
      void runtime.writes.request({ type: 'changes/suggestion-invalidated' })
    },
  }
}
