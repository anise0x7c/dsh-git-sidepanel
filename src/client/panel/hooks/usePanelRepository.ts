/**
 * Repository data for the panel: discovery and selection, the status,
 * commit-history and live-update hooks composed for the selected repository,
 * the derived rows the views render, and the refresh that returns the graph
 * pane to the top.
 */

import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { bindRepository, makeFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type {
  CallOptions,
  ChangeEntry,
  ChangeSort,
  RepositoryCall,
  RepositoryStatus,
  SessionCall,
} from '../../types/domain.ts'
import type { LocaleBinder, UseContextMenu } from '../../types/dsh.ts'
import type { ChangeGroupMode, ChangeGroups } from '../change-groups.ts'
import { groupChangeEntries, visibleChangeGroups } from '../change-groups.ts'
import type { PanelRefs } from '../menu.ts'
import { usePanelMenu } from '../menu.ts'
import type { HistoryState } from './useHistory.ts'
import { useHistory } from './useHistory.ts'
import { useLiveUpdates } from './useLiveUpdates.ts'
import type { RepoStatusState } from './useRepoStatus.ts'
import { useRepoStatus } from './useRepoStatus.ts'
import type { DiscoverySelection, RepositoryDiscoveryState } from './useRepositoryDiscovery.ts'
import { useRepositoryDiscovery } from './useRepositoryDiscovery.ts'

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
  /** Native Toast delivery for repository fallback notices. */
  readonly notify: Notify
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Reset repository-owned surfaces after a switch. */
  readonly onRepositoryChanged: () => void
}

/** Repository status, history, discovery and the rows derived from them. */
export interface PanelRepositoryState {
  /** Status state, its loader and the panel wiring. */
  readonly statusState: RepoStatusState
  /** Commit-history state and its loaders. */
  readonly history: HistoryState
  /** Reload the newest history page and return the graph pane to the top. */
  readonly reloadHistory: () => Promise<void>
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
  /** Repository list, selection and discovery lifecycle. */
  readonly repositories: RepositoryDiscoveryState
  /** Session-addressed caller for output, clone and creation operations. */
  readonly sessionCall: SessionCall
}

/** Caller used while no repository is selected; it never reaches the Host. */
const noRepositoryCall = (async () => {
  throw makeFailure('no-repository', 'No Git repository is selected.')
}) as RepositoryCall

/**
 * Whether one thrown value is the Host's missing-repository failure.
 * @param error - value caught from a caller request.
 * @returns true for a `repository-not-found` failure.
 */
function isRepositoryNotFound(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    (error as { readonly code?: unknown }).code === 'repository-not-found'
  )
}

/**
 * Compose repository discovery, status, history and live updates.
 * @param options - Session identity, visibility, shared refs and view flag.
 * @returns repository state, discovery state and derived rows.
 */
export function usePanelRepository(options: UsePanelRepositoryOptions): PanelRepositoryState {
  const { sessionId, useContextMenu, visible, refs, graphPane, notify, t } = options
  const sort = options.sort ?? 'path'
  const menu = usePanelMenu({ sessionId, useContextMenu })
  const { call: sessionCall, menuTrigger, panelId } = menu
  const repositories = useRepositoryDiscovery({
    call: sessionCall,
    refs,
    visible,
    notify,
    t,
  })
  const { selectedRepoId, selectedRepositoryKey, reload } = repositories
  const selectionRef = useRef({ key: selectedRepositoryKey, repoId: selectedRepoId })
  useLayoutEffect(() => {
    selectionRef.current = { key: selectedRepositoryKey, repoId: selectedRepoId }
  }, [selectedRepositoryKey, selectedRepoId])
  // Concurrent failures of the same root share one in-flight rediscovery.
  const rediscoveryRef = useRef<{
    readonly root: string
    readonly promise: Promise<DiscoverySelection | null>
  } | null>(null)
  const repositoryCall = useMemo<RepositoryCall>(() => {
    if (selectedRepositoryKey === null || selectedRepoId === null) return noRepositoryCall
    const root = selectedRepositoryKey
    const bound = bindRepository(sessionCall, selectedRepoId)
    return (async (
      op: Parameters<RepositoryCall>[0],
      ...args: [Record<string, unknown>?, CallOptions?]
    ): Promise<unknown> => {
      try {
        return await bound(op, ...args)
      } catch (error) {
        if (!isRepositoryNotFound(error)) throw error
        // A failure from a repository the panel already left must not
        // rediscover or disturb the current selection.
        if (selectionRef.current.key !== root) throw error
        const active = rediscoveryRef.current
        let rediscovery: Promise<DiscoverySelection | null>
        if (active !== null && active.root === root) {
          rediscovery = active.promise
        } else {
          const promise = reload()
          rediscoveryRef.current = { root, promise }
          void promise.finally(() => {
            if (rediscoveryRef.current?.promise === promise) rediscoveryRef.current = null
          })
          rediscovery = promise
        }
        const discovered = await rediscovery
        if (discovered === null || discovered.key !== root || discovered.repoId === null) {
          throw error
        }
        if (selectionRef.current.key !== root) throw error
        const retry = bindRepository(sessionCall, discovered.repoId)
        try {
          return await retry(op, ...args)
        } catch {
          throw error
        }
      }
    }) as RepositoryCall
  }, [reload, selectedRepoId, selectedRepositoryKey, sessionCall])
  const statusState = useRepoStatus({
    call: repositoryCall,
    repositoryKey: selectedRepositoryKey,
    menuTrigger,
    panelId,
    visible,
    refs,
  })
  const { status, loadStatus } = statusState
  const history = useHistory({ call: repositoryCall, refs, repositoryKey: selectedRepositoryKey })
  const { graph, refreshReferences, loadGraph } = history

  const reloadHistory = useCallback(async (): Promise<void> => {
    await loadGraph()
    if (graphPane.current !== null) graphPane.current.scrollTop = 0
  }, [loadGraph, graphPane])

  // A repository switch closes the previous repository's surfaces; the first
  // render has none to close.
  const resetRef = useRef(options.onRepositoryChanged)
  useLayoutEffect(() => {
    resetRef.current = options.onRepositoryChanged
  }, [options.onRepositoryChanged])
  const previousSelected = useRef(selectedRepositoryKey)
  useEffect(() => {
    if (previousSelected.current === selectedRepositoryKey) return
    previousSelected.current = selectedRepositoryKey
    resetRef.current()
  }, [selectedRepositoryKey])

  const repo = status?.repo ?? null
  const sessionDirectory = repositories.sessionDirectory ?? undefined
  const repoRoot = repo?.root ?? sessionDirectory
  const files = status?.files ?? []
  const groups = useMemo(() => groupChangeEntries(files, sort), [files, sort])
  const { mergeRows, stagedRows, changedRows } = groups
  const clean =
    repo !== null && mergeRows.length === 0 && stagedRows.length === 0 && changedRows.length === 0
  const changeGroups = useMemo(() => visibleChangeGroups(groups), [groups])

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
    call: repositoryCall,
    sessionCall,
    panelId,
    visible,
    repositoryKey: selectedRepositoryKey,
    targetRepoId: selectedRepoId,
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
    repositories,
    sessionCall,
  }
}
