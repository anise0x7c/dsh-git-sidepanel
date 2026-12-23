/**
 * The panel's refresh command adapter: clear the last action failure and
 * refresh repository discovery, status, history and the open card's own read.
 * Built once from the narrow feature bindings it calls and provided to views
 * as a single refresh command.
 */

import type { PanelSurfaceState } from './usePanelSurfaces.ts'

/** Feature callbacks the refresh command invokes. */
export interface PanelRefreshSources {
  /** Clear the last failed action. */
  readonly clearActionFailure: () => void
  /** Reload repository discovery. */
  readonly reloadRepositories: () => unknown
  /** Reload status without showing the loading state. */
  readonly reloadStatus: () => unknown
  /** Refresh the status of every non-active selected repository. */
  readonly reloadWorkspaceStatuses?: () => unknown
  /** Reload the newest history page and reset the graph scroll. */
  readonly reloadHistory: () => unknown
  /** Retry the open commit-details read. */
  readonly retryDetails: () => void
  /** Refresh the active output channel. */
  readonly refreshOutput: () => void
  /** Covering card currently shown, or null. */
  readonly card: PanelSurfaceState['card']
}

/**
 * Build the refresh command for the current panel render.
 * @param sources - feature callbacks and the open card kind.
 * @returns the refresh callback.
 */
export function usePanelRefresh(sources: PanelRefreshSources): () => void {
  const {
    clearActionFailure,
    reloadRepositories,
    reloadStatus,
    reloadWorkspaceStatuses,
    reloadHistory,
    retryDetails,
    refreshOutput,
    card,
  } = sources
  return () => {
    clearActionFailure()
    void reloadRepositories()
    void reloadStatus()
    if (reloadWorkspaceStatuses !== undefined) void reloadWorkspaceStatuses()
    void reloadHistory()
    if (card?.kind === 'details') retryDetails()
    if (card?.kind === 'output') refreshOutput()
  }
}
