/**
 * Commit-details binding: the pure model owns the selection, request generation,
 * details cache and folder state; the read runtime owns the request and its
 * abort controller. This hook only selects the slice and dispatches the open
 * selection's retry and folder toggle intents.
 */

import { useCallback } from 'react'
import type { CommitSummary } from '../../types/domain.ts'
import { type CommitDetailsSlice, NO_DETAIL_FOLDERS, selectCommitDetails } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** The fields a graph row carries into the details header before the Host answers. */
export type CommitSummaryPreview = Pick<
  CommitSummary,
  'oid' | 'shortOid' | 'subject' | 'author' | 'authoredAt' | 'refs'
>

/** One open commit selection. */
export interface CommitSelection {
  /** Graph row the user activated. */
  readonly commit: CommitSummary
}

export type { LoadedCommitDetails } from '../panel-model.ts'

/** Inputs of {@link useCommitDetails}. */
export interface UseCommitDetailsOptions {
  /** Panel store holding the details slice. */
  readonly store: PanelStore
  /** Panel runtime whose read service executes the details request. */
  readonly runtime: PanelRuntime
  /**
   * The commit whose details the panel shows, or null while the change list
   * shows. The surface transition opens a new selection for every details card.
   */
  readonly selection: CommitSelection | null
}

/** The details state derived for the current selection. */
export interface CommitDetailsState {
  /** Fetched details, or null while loading, before a selection, or on failure. */
  readonly details: CommitDetailsSlice['details']
  /** Whether the read for the current selection is running. */
  readonly loading: boolean
  /** Failed details read for the current selection. */
  readonly failure: CommitDetailsSlice['failure']
  /** Folder paths whose subtrees the open details tree hides. */
  readonly collapsedFolders: ReadonlySet<string>
  /** Retry the failed details read for the current selection. */
  readonly retryCommit: () => void
  /** Collapse or expand one folder of the open details tree. */
  readonly toggleFolder: (path: string) => void
}

/**
 * Bind the selected commit's details state and intents.
 * @param options - store, runtime and open selection.
 * @returns details, flags and handlers for the current selection.
 */
export function useCommitDetails(options: UseCommitDetailsOptions): CommitDetailsState {
  const { store, selection } = options
  const slice = usePanelSelector(store, selectCommitDetails)
  const open = selection !== null
  const current = open && slice.selectionId !== 0
  const selectionId = current ? slice.selectionId : 0

  const retryCommit = useCallback((): void => {
    if (!current || selectionId === 0) return
    store.dispatch({ type: 'commit-details/retry-requested', selectionId })
  }, [store, current, selectionId])

  const toggleFolder = useCallback(
    (path: string): void => {
      if (!current || selectionId === 0) return
      store.dispatch({ type: 'commit-details/folder-toggled', selectionId, path })
    },
    [store, current, selectionId],
  )

  return {
    details: current ? slice.details : null,
    loading: open && (slice.selectionId === 0 || slice.loading),
    failure: current ? slice.failure : null,
    collapsedFolders: current ? slice.collapsedFolders : NO_DETAIL_FOLDERS,
    retryCommit,
    toggleFolder,
  }
}
