/**
 * Inline commit expansion in the graph (Code OSS's expanded history item): which
 * commits list their changed files below their rows, the file list read for
 * each one, its loading/failure flags, and the toggle/retry transitions.
 * The expansion state and its read requests live in the panel model/runtime;
 * this hook only selects the expanded map and dispatches the model intents.
 */

import { useCallback } from 'react'
import type { CommitExpansion } from '../panel-model.ts'
import { selectExpanded } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

export type { CommitExpansion } from '../panel-model.ts'

/** Inputs of {@link useCommitExpansion}. */
export interface UseCommitExpansionOptions {
  /** Panel store holding the expanded commits. */
  readonly store: PanelStore
}

/** Expanded commits and their transitions. */
export interface CommitExpansionState {
  /** Expanded commits by full id, in expansion order. */
  readonly expanded: ReadonlyMap<string, CommitExpansion>
  /** Expand a collapsed commit and read its files, or collapse an expanded one. */
  readonly toggleCommit: (commit: { readonly oid: string } | null | undefined) => void
  /** Read an expanded commit's file list again. */
  readonly retryCommit: (commit: { readonly oid: string } | null | undefined) => void
  /** Drop every expanded commit and its in-flight read. */
  readonly reset: () => void
}

/**
 * Bind the expanded commits and dispatch their toggle, retry and reset intents.
 * Every commit has its own model request id, so collapsing a commit or reading
 * it again discards a slow answer for the earlier request without touching the
 * others; the read runtime owns the RPC and its abort controller.
 * @param options - hook inputs.
 * @returns expanded commits and toggle/retry handlers.
 */
export function useCommitExpansion(options: UseCommitExpansionOptions): CommitExpansionState {
  const { store } = options
  const expanded = usePanelSelector(store, selectExpanded)

  const toggleCommit = useCallback(
    (commit: { readonly oid: string } | null | undefined): void => {
      if (commit === null || commit === undefined || typeof commit.oid !== 'string') return
      const oid = commit.oid
      if (store.getState().expansion.expanded.has(oid)) {
        store.dispatch({ type: 'expansion/close-requested', oid })
        return
      }
      store.dispatch({ type: 'expansion/open-requested', oid })
    },
    [store],
  )

  const retryCommit = useCallback(
    (commit: { readonly oid: string } | null | undefined): void => {
      if (commit === null || commit === undefined || typeof commit.oid !== 'string') return
      if (!store.getState().expansion.expanded.has(commit.oid)) return
      store.dispatch({ type: 'expansion/retry-requested', oid: commit.oid })
    },
    [store],
  )

  const reset = useCallback((): void => {
    store.dispatch({ type: 'expansion/clear' })
  }, [store])

  return { expanded, toggleCommit, retryCommit, reset }
}
