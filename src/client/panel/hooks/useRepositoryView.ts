/**
 * Read-only repository views derived from narrow store selectors. These hooks
 * derive presentation data in `useMemo` and combine the repository-read
 * binding for the history callbacks views invoke; they never add state or run
 * requests themselves.
 */

import { useMemo } from 'react'
import type {
  ChangeEntry,
  ChangeSort,
  CommitSummary,
  Failure,
  GraphReferences,
  RepositoryStatus,
} from '../../types/domain.ts'
import type { ChangeGroupMode, ChangeGroups } from '../change-groups.ts'
import { groupChangeEntries, visibleChangeGroups } from '../change-groups.ts'
import { useRepositoryReadsBinding } from '../panel-feature-context.tsx'
import {
  selectCurrentRepo,
  selectCurrentStatus,
  selectDiscovery,
  selectHistory,
} from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from '../panel-store-context.tsx'
import { usePanelSelector as useStoreSelector } from './usePanelStore.ts'

/** Empty changed-file list shared while no repository status has loaded. */
const NO_FILES: readonly ChangeEntry[] = []

/** Repository summary, change rows and group visibility for one panel render. */
export interface RepositoryViewData {
  /** Repository summary of the latest status, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Absolute directory the Session runs in, from the latest discovery. */
  readonly sessionDirectory: string | undefined
  /** Absolute repository root, or the Session directory outside a repository. */
  readonly repoRoot: string | undefined
  /** Changed-file rows of the latest status. */
  readonly files: readonly ChangeEntry[]
  /** The three sorted change groups. */
  readonly groups: ChangeGroups
  /** Ids of the change groups that have rows, in display order. */
  readonly changeGroups: readonly ChangeGroupMode[]
  /** Whether the repository exists and its workspace and index are clean. */
  readonly clean: boolean
}

/**
 * Derive the workspace rows for the selected repository from narrow selectors.
 * @param sort - display order of the change groups; defaults to path order.
 * @param store - panel store; passed explicitly by the root composition,
 *   which runs before its store Provider is mounted.
 * @returns repository summary, rows and group visibility.
 */
export function useRepositoryViewData(
  sort: ChangeSort = 'path',
  store: PanelStore,
): RepositoryViewData {
  const status = useStoreSelector(store, selectCurrentStatus)
  const repo = useStoreSelector(store, selectCurrentRepo)
  const sessionDirectory = useStoreSelector(store, selectDiscovery).sessionDirectory ?? undefined
  const repoRoot = repo?.root ?? sessionDirectory
  const files = status?.files ?? NO_FILES
  const groups = useMemo(() => groupChangeEntries(files, sort), [files, sort])
  const { mergeRows, stagedRows, changedRows } = groups
  const clean =
    repo !== null && mergeRows.length === 0 && stagedRows.length === 0 && changedRows.length === 0
  const changeGroups = useMemo(() => visibleChangeGroups(groups), [groups])
  return {
    repo,
    sessionDirectory,
    repoRoot,
    files,
    groups,
    changeGroups,
    clean,
  }
}

/** Commit-history state and paging callback a graph view reads. */
export interface PanelHistoryView {
  /** Graph commits loaded so far, or null before the first answer. */
  readonly graph: readonly CommitSummary[] | null
  /** Checked-out, upstream and base references of the last answer. */
  readonly references: GraphReferences | null
  /** Whether the first-page load is running. */
  readonly graphLoading: boolean
  /** Failed first-page load. */
  readonly graphFailure: Failure | null
  /** Whether commits older than the loaded ones remain. */
  readonly hasMore: boolean
  /** Whether older commits exist beyond the Host's total history bound. */
  readonly truncated: boolean
  /** Total commits this history allows across all pages. */
  readonly limit: number
  /** Whether an earlier page is loading. */
  readonly moreLoading: boolean
  /** Failed earlier page; the loaded rows stay visible. */
  readonly moreFailure: Failure | null
  /** Append the next page of earlier commits. */
  readonly loadMore: () => Promise<void>
}

/**
 * Select the history slice and bind its paging callback to the panel's
 * repository-read lifecycle.
 * @returns history state the graph renders and its load-more callback.
 */
export function usePanelHistoryView(): PanelHistoryView {
  const slice = usePanelSelector(selectHistory)
  const reads = useRepositoryReadsBinding()
  return {
    graph: slice.graph,
    references: slice.references,
    graphLoading: slice.graphLoading,
    graphFailure: slice.graphFailure,
    hasMore: slice.hasMore,
    truncated: slice.truncated,
    limit: slice.limit,
    moreLoading: slice.moreLoading,
    moreFailure: slice.moreFailure,
    loadMore: reads.loadMoreHistory,
  }
}
