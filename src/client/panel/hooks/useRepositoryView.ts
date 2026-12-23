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
  StatusResult,
} from '../../types/domain.ts'
import type { ChangeGroupMode, ChangeGroups } from '../change-groups.ts'
import { groupChangeEntries, visibleChangeGroups } from '../change-groups.ts'
import { useRepositoryReadsBinding } from '../panel-feature-context.tsx'
import {
  selectBusyName,
  selectChanges,
  selectCurrentRepo,
  selectCurrentStatus,
  selectDiscovery,
  selectHistory,
  selectRepository,
  selectStatus,
  selectSuggestionActive,
  selectWorkspaceEntries,
  selectWritePlan,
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

/** One selected repository's Workspace data, derived for rendering. */
export interface WorkspaceRepositoryView {
  /** Canonical root of the repository. */
  readonly key: string
  /** Current Host-assigned identity, or null when unknown. */
  readonly repoId: string | null
  /** Display name from discovery. */
  readonly name: string
  /** Repository root path used for diff copy context. */
  readonly root: string
  /** Repository summary from the latest status, or null. */
  readonly repo: RepositoryStatus | null
  /** Latest status answer, or null before it loaded. */
  readonly status: StatusResult | null
  /** Changed-file rows of the latest status. */
  readonly files: readonly ChangeEntry[]
  /** The three sorted change groups. */
  readonly groups: ChangeGroups
  /** Ids of the change groups that have rows, in display order. */
  readonly changeGroups: readonly ChangeGroupMode[]
  /** Whether the repository exists and its workspace and index are clean. */
  readonly clean: boolean
  /** Whether a visible status load is running. */
  readonly loading: boolean
  /** Failed status read, or null. */
  readonly failure: Failure | null
  /** Commit-message draft of this repository. */
  readonly message: string
  /** Whether the model is writing this repository's commit message. */
  readonly suggesting: boolean
  /** Whether this repository is the active repository shown in the graph. */
  readonly isActive: boolean
  /** Operation name while this repository's write runs, or null. */
  readonly busy: string | null
  /** Whether another repository's write runs and locks this one. */
  readonly locked: boolean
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

/**
 * Derive the Workspace view list for every selected repository. The active
 * repository reads the ordinary status slice; other selected repositories
 * read their own workspace entries.
 * @param sort - display order of the change groups.
 * @param store - panel store passed explicitly by the root composition.
 * @returns one view per selected repository in discovery order.
 */
export function useWorkspaceRepositoryViews(
  sort: ChangeSort,
  store: PanelStore,
): readonly WorkspaceRepositoryView[] {
  const discovery = useStoreSelector(store, selectDiscovery)
  const entries = useStoreSelector(store, selectWorkspaceEntries)
  const changes = useStoreSelector(store, selectChanges)
  const suggestion = useStoreSelector(store, selectSuggestionActive)
  const status = useStoreSelector(store, selectStatus)
  const repository = useStoreSelector(store, selectRepository)
  const write = useStoreSelector(store, selectWritePlan)
  const busyName = useStoreSelector(store, selectBusyName)
  return useMemo(() => {
    const byKey = new Map(discovery.repositories.map((entry) => [entry.root, entry]))
    const selected = new Set(discovery.selectedKeys)
    if (repository.key !== null) selected.add(repository.key)
    const keys = discovery.repositories
      .filter((entry) => selected.has(entry.root))
      .map((entry) => entry.root)
    if (repository.key !== null && !keys.includes(repository.key)) keys.unshift(repository.key)
    return keys.map((key) => {
      const entry = byKey.get(key)
      const isActive = repository.key === key
      const workspace = entries[key]
      const statusResult = isActive ? status.status : (workspace?.status ?? null)
      const loading = isActive ? status.loading : (workspace?.loading ?? true)
      const failure = isActive ? status.failure : (workspace?.failure ?? null)
      const repo = statusResult?.repo ?? null
      const repoId = isActive ? repository.repoId : (entry?.repoId ?? workspace?.repoId ?? null)
      const files = statusResult?.files ?? NO_FILES
      const groups = groupChangeEntries(files, sort)
      const clean =
        repo !== null &&
        groups.mergeRows.length === 0 &&
        groups.stagedRows.length === 0 &&
        groups.changedRows.length === 0
      const writeTarget = write?.repoKey ?? null
      return {
        key,
        repoId,
        name: entry?.name ?? key,
        root: entry?.root ?? key,
        repo,
        status: statusResult,
        files,
        groups,
        changeGroups: visibleChangeGroups(groups),
        clean,
        loading,
        failure,
        message: changes.drafts[key] ?? '',
        suggesting: suggestion?.repoKey === key,
        isActive,
        busy: busyName !== null && writeTarget === key ? busyName : null,
        locked: busyName !== null && writeTarget !== key,
      }
    })
  }, [busyName, changes, discovery, entries, repository, sort, status, suggestion, write])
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
