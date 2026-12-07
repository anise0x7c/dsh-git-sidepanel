/**
 * Repository data for the panel: the status, commit-history and live-update
 * hooks composed into the derived rows the views render, plus the refresh that
 * returns the graph pane to the top. Watcher behavior and the status fallback
 * stay with the composited hooks.
 */

import type { RefObject } from 'react'
import { useCallback, useMemo } from 'react'
import type { ChangeEntry, ChangeSort, RepositoryStatus } from '../../types/domain.ts'
import type { UseContextMenu } from '../../types/dsh.ts'
import type { ChangeGroupMode, ChangeGroups } from '../change-groups.ts'
import { groupChangeEntries, visibleChangeGroups } from '../change-groups.ts'
import type { PanelRefs } from '../menu.ts'
import type { HistoryState } from './useHistory.ts'
import { useHistory } from './useHistory.ts'
import { useLiveUpdates } from './useLiveUpdates.ts'
import type { RepoStatusState } from './useRepoStatus.ts'
import { useRepoStatus } from './useRepoStatus.ts'

/** Inputs of {@link usePanelRepository}. */
export interface UsePanelRepositoryOptions {
  /** Session the panel is bound to. */
  readonly sessionId: string
  /** Host context-menu trigger hook; undefined when menus are unavailable. */
  readonly useContextMenu: UseContextMenu | undefined
  /** Whether the tab is visible. */
  readonly visible: boolean
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Graph pane whose scroll position a history refresh resets. */
  readonly graphPane: RefObject<HTMLDivElement | null>
  /** Display order of the change groups; defaults to the path order. */
  readonly sort?: ChangeSort
}

/** Repository status, history and the rows derived from them. */
export interface PanelRepositoryState {
  /** Status state, its loader and the panel wiring. */
  readonly statusState: RepoStatusState
  /** Commit-history state and its loaders. */
  readonly history: HistoryState
  /** Reload the newest history page and return the graph pane to the top. */
  readonly reloadHistory: () => Promise<void>
  /** Repository summary of the latest status, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Absolute directory the Session runs in, from the latest status. */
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
 * Compose the panel's status, history and live-update state.
 * @param options - Session identity, visibility, shared refs and the graph pane.
 * @returns the status/history states and the rows they derive.
 */
export function usePanelRepository(options: UsePanelRepositoryOptions): PanelRepositoryState {
  const { sessionId, useContextMenu, visible, refs, graphPane } = options
  const sort = options.sort ?? 'path'
  const statusState = useRepoStatus({ sessionId, useContextMenu, visible, refs })
  const { call, panelId, status, loadStatus } = statusState
  const history = useHistory({ call, refs })
  const { graph, refreshReferences, loadGraph } = history

  // A history refresh starts a new first page and returns the pane to the top,
  // so the shorter list cannot page further by clamping its scroll position.
  const reloadHistory = useCallback(async (): Promise<void> => {
    await loadGraph()
    if (graphPane.current !== null) graphPane.current.scrollTop = 0
  }, [loadGraph, graphPane])

  const repo = status?.repo ?? null
  // The change list uses repository-relative paths, so the directory that
  // makes them absolute is the repository root, not the Session directory.
  // A no-repository status carries only the Session directory.
  const sessionDirectory = status?.cwd ?? status?.repo?.cwd
  const repoRoot = repo?.root ?? sessionDirectory
  const files = status?.files ?? []
  const groups = useMemo(() => groupChangeEntries(files, sort), [files, sort])
  const { mergeRows, stagedRows, changedRows } = groups
  const clean =
    repo !== null && mergeRows.length === 0 && stagedRows.length === 0 && changedRows.length === 0
  // The workspace pane keeps only its headers once the Workspace section is
  // closed or every group it renders is collapsed; a clean workspace renders no
  // group, so its pane keeps its share.
  const changeGroups = useMemo(() => visibleChangeGroups(groups), [groups])

  // Watched repository updates are scoped: a working-tree or index change only
  // needs the status, while a reference move re-reads the fixed-color
  // references and reloads the newest page only when the checked-out commit is
  // not among the loaded rows.
  const handleWorktreeChange = useCallback((): void => {
    void loadStatus({ silent: true })
  }, [loadStatus])
  const handleReferencesChange = useCallback(async (): Promise<void> => {
    const next = await refreshReferences()
    await loadStatus({ silent: true })
    const revision = next?.current?.revision
    if (revision === undefined || graph === null) return
    if (graph.some((commit) => commit.oid === revision)) return
    await reloadHistory()
  }, [refreshReferences, loadStatus, graph, reloadHistory])
  useLiveUpdates({
    call,
    panelId,
    visible,
    repoRoot: repo?.root ?? null,
    refs,
    onWorktreeChange: handleWorktreeChange,
    onReferencesChange: handleReferencesChange,
  })

  return {
    statusState,
    history,
    reloadHistory,
    repo,
    sessionDirectory,
    repoRoot,
    files,
    groups,
    changeGroups,
    clean,
  }
}
