/**
 * Narrow state guards and selectors.
 */

import type { Failure, RepositoryStatus, StatusResult } from '../../types/domain.ts'
import type { CollapsedFolders } from '../change-view.ts'
import type { RepositoryRowSyncState } from '../repository-sync.ts'
import type {
  ActiveWrite,
  BranchCacheSlice,
  ChangesSlice,
  CommitDetailsSlice,
  DiscoverySlice,
  ExpansionEntry,
  HistorySlice,
  LiveSlice,
  OutputChannelState,
  OutputSlice,
  PanelState,
  PanelSurfaceState,
  PendingSuggestion,
  RemoteSlice,
  RepositoryIdentitySlice,
  RepositorySyncSlice,
  ScmListsSlice,
  StatusSlice,
  WorkspaceSlice,
} from './state.ts'

/**
 * Whether a write may start now.
 * @param state - current panel state.
 * @returns true while no write is running.
 */
export function canStartWrite(state: PanelState): boolean {
  return state.changes.busy === null
}

/**
 * Whether the selected repository may switch now.
 * @param state - current panel state.
 * @returns true while no write is running.
 */
export function canSwitchRepository(state: PanelState): boolean {
  return canStartWrite(state)
}

/**
 * Whether the open confirmation may be accepted now.
 * @param state - current panel state.
 * @returns true for an idle panel showing a confirmation.
 */
export function canAcceptConfirm(state: PanelState): boolean {
  return canStartWrite(state) && state.surfaces.prompt?.kind === 'confirm'
}

/**
 * Current commit-message draft of the selected repository.
 * @param state - current panel state.
 * @returns the draft text, or empty outside a repository.
 */
export function selectMessage(state: PanelState): string {
  const key = state.repository.key
  return key === null ? '' : (state.changes.drafts[key] ?? '')
}

/** Current commit-message draft of one selected repository. */
export function selectMessageFor(state: PanelState, repoKey: string | null): string {
  return repoKey === null ? '' : (state.changes.drafts[repoKey] ?? '')
}

/** Select the workspace slice. */
export const selectWorkspace = (state: PanelState): WorkspaceSlice => state.workspace

/** Select the workspace status entries. */
export const selectWorkspaceEntries = (state: PanelState): WorkspaceSlice['entries'] =>
  state.workspace.entries

/** Select whether any non-active Workspace status read is running. */
export const selectWorkspaceLoading = (state: PanelState): boolean => {
  for (const entry of Object.values(state.workspace.entries)) {
    if (entry.loading || entry.inFlight) return true
  }
  return false
}

/** Select the active commit-message suggestion request, or null. */
export const selectSuggestionActive = (state: PanelState): PendingSuggestion | null =>
  state.suggestion.active

/** Select the repository whose commit action menu is open. */
export const selectCommitMenuKey = (state: PanelState): string | null =>
  state.workspace.commitMenuKey ?? state.repository.key

/** Select the draft the open commit action menu belongs to. */
export const selectCommitMenuMessage = (state: PanelState): string => {
  const key = state.workspace.commitMenuKey ?? state.repository.key
  return key === null ? '' : (state.changes.drafts[key] ?? '')
}

/** Select the canonical roots included in the Workspace view. */
export const selectSelectedRepositoryKeys = (state: PanelState): readonly string[] =>
  state.discovery.selectedKeys

/** Select the repository identity slice. */
export const selectRepository = (state: PanelState): RepositoryIdentitySlice => state.repository

/** Select the surfaces slice. */
export const selectSurfaces = (state: PanelState): PanelSurfaceState => state.surfaces

/** Select the changes slice. */
export const selectChanges = (state: PanelState): ChangesSlice => state.changes

/** Select the current busy operation name. */
export const selectBusyName = (state: PanelState): string | null => state.changes.busy?.name ?? null

/** Select the failed action. */
export const selectActionFailure = (state: PanelState): Failure | null =>
  state.changes.actionFailure

/** Select whether the model is writing the current commit message. */
export const selectSuggestionBusy = (state: PanelState): boolean => state.suggestion.active !== null

/** Select the active write plan. */
export const selectWritePlan = (state: PanelState): ActiveWrite | null => state.write.active

/** Select the current repository key. */
export const selectRepositoryKey = (state: PanelState): string | null => state.repository.key

/** Select the current repository generation. */
export const selectRepositoryEpoch = (state: PanelState): number => state.repository.epoch

/** Select the expanded commits map. */
export const selectExpanded = (state: PanelState): ReadonlyMap<string, ExpansionEntry> =>
  state.expansion.expanded

/** Select the branch cache slice. */
export const selectBranches = (state: PanelState): BranchCacheSlice => state.branches

/** Select the Source Control menu lazy-list slice. */
export const selectScmLists = (state: PanelState): ScmListsSlice => state.scmLists

/** Select the configured remote-list slice. */
export const selectRemote = (state: PanelState): RemoteSlice => state.remote

/** Select the repository-row sync-state slice. */
export const selectRepositorySync = (state: PanelState): RepositorySyncSlice => state.repositorySync

/** Select the commit-details slice. */
export const selectCommitDetails = (state: PanelState): CommitDetailsSlice => state.details

/** Select the output channels slice. */
export const selectOutput = (state: PanelState): OutputSlice => state.output

/** Select the Git output channel. */
export const selectOutputGit = (state: PanelState): OutputChannelState => state.output.git

/** Select the AI commit output channel. */
export const selectOutputCommit = (state: PanelState): OutputChannelState => state.output.commit

/** Select the Plugin output channel. */
export const selectOutputPlugin = (state: PanelState): OutputChannelState => state.output.plugin

/** Select the adaptive sync actions keyed by repository identity. */
export const selectRepositorySyncActions = (
  state: PanelState,
): ReadonlyMap<string, RepositoryRowSyncState> => state.repositorySync.actions

/** Select the collapsed change-group folders. */
export const selectCollapsedFolders = (state: PanelState): CollapsedFolders =>
  state.changeView.collapsedFolders

/** Select the repository discovery slice. */
export const selectDiscovery = (state: PanelState): DiscoverySlice => state.discovery

/** Select the repository status slice. */
export const selectStatus = (state: PanelState): StatusSlice => state.status

/** Select the commit-history slice. */
export const selectHistory = (state: PanelState): HistorySlice => state.history

/** Select the live watch slice. */
export const selectLive = (state: PanelState): LiveSlice => state.live

/** Select whether the Host is watching the selected repository. */
export const selectWatching = (state: PanelState): boolean => state.live.watching

/** Select whether a repository is selected. */
export const selectHasRepository = (state: PanelState): boolean => state.repository.key !== null

/** Select the current repository's status answer, or null outside a repository. */
export const selectCurrentStatus = (state: PanelState): StatusResult | null =>
  selectHasRepository(state) ? state.status.status : null

/** Select the selected repository's summary, or null when no status names one. */
export const selectCurrentRepo = (state: PanelState): RepositoryStatus | null =>
  selectCurrentStatus(state)?.repo ?? null

/** Select whether the selected repository's status read is running. */
export const selectStatusLoading = (state: PanelState): boolean =>
  selectHasRepository(state) && state.status.loading

/** Select the selected repository's status failure, or null outside a repository. */
export const selectLoadFailure = (state: PanelState): Failure | null =>
  selectHasRepository(state) ? state.status.failure : null

/** Select the selected Host-assigned repository identity, or null. */
export const selectRepoId = (state: PanelState): string | null => state.repository.repoId

/** Select the repository root used as the panel's display-only work directory. */
export const selectRepoRoot = (state: PanelState): string | undefined =>
  selectCurrentRepo(state)?.root ?? state.discovery.sessionDirectory ?? undefined
