/**
 * Adaptive sync actions for the shown repository rows.
 *
 * The Host reads one lightweight state per listed repository. The selected
 * repository's live status and remote cache take precedence, so a publish or
 * remote-configuration change updates its row immediately while other rows keep
 * the last Host answer until the list reloads.
 */

import { useEffect, useMemo, useState } from 'react'
import { isCancelledFailure } from '../../data/caller.ts'
import type {
  RemoteInfo,
  RepositoryEntry,
  RepositoryStatus,
  RepositorySyncAction,
  SessionCall,
} from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** An action a repository row can actually run. */
export type ActiveRepositorySyncAction = Exclude<RepositorySyncAction, 'none'>

/** One row's adaptive action and its upstream divergence. */
export interface RepositoryRowSyncState {
  /** Action the row offers. */
  readonly action: ActiveRepositorySyncAction
  /** Commits ahead of the upstream. */
  readonly ahead: number
  /** Commits behind the upstream. */
  readonly behind: number
}

/** Inputs of {@link useRepositorySyncStates}. */
export interface UseRepositorySyncStatesOptions {
  /** Session-addressed RPC caller. */
  readonly sessionCall: SessionCall
  /** Discovered repositories in display order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Whether the Repositories partition is shown. */
  readonly visible: boolean
  /** Selected Host-assigned repository identity, or null. */
  readonly selectedRepoId: string | null
  /** Live summary of the selected repository, or null while loading. */
  readonly selectedRepo: RepositoryStatus | null
  /** Configured remotes already read for the selected repository, or null. */
  readonly selectedRemotes: readonly RemoteInfo[] | null
  /** Shared panel refs. */
  readonly refs: PanelRefs
}

/** Adaptive actions and divergence keyed by repository identity. */
export interface RepositorySyncStatesState {
  /** Repository identity to the state its row offers. */
  readonly actions: ReadonlyMap<string, RepositoryRowSyncState>
}

/**
 * Resolve one row's state from the selected repository's live facts when
 * available, otherwise from the Host answer.
 * @param repo - live repository summary, or null when not selected or loading.
 * @param remotes - configured remotes of the selected repository, or null.
 * @param fallback - Host answer for the row.
 * @returns the state the row offers, or undefined when it should show none.
 */
export function repositorySyncState(
  repo: RepositoryStatus | null,
  remotes: readonly RemoteInfo[] | null,
  fallback: RepositoryRowSyncState | undefined,
): RepositoryRowSyncState | undefined {
  if (repo === null) return fallback
  if (repo.detached || repo.unborn) return undefined
  const hasRemote =
    repo.upstream !== null || (remotes === null ? fallback !== undefined : remotes.length > 0)
  if (!hasRemote) return undefined
  if (repo.upstream === null) return { action: 'publish', ahead: 0, behind: 0 }
  return { action: 'sync', ahead: repo.ahead, behind: repo.behind }
}

/**
 * Whether two row states show the same action and counts.
 * @param left - first state, or undefined.
 * @param right - second state, or undefined.
 * @returns true when both states are equivalent.
 */
function sameSyncState(
  left: RepositoryRowSyncState | undefined,
  right: RepositoryRowSyncState | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right
  return left.action === right.action && left.ahead === right.ahead && left.behind === right.behind
}

/**
 * Clamp one floating count from the Host answer to a non-negative integer.
 * @param value - count reported by the Host.
 * @returns a usable divergence count.
 */
function syncCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/**
 * Read the adaptive row actions while the Repositories partition is shown.
 * @param options - session caller, visible list and selected repository facts.
 * @returns actions keyed by repository identity.
 */
export function useRepositorySyncStates(
  options: UseRepositorySyncStatesOptions,
): RepositorySyncStatesState {
  const {
    sessionCall,
    repositories,
    visible,
    selectedRepoId,
    selectedRepo,
    selectedRemotes,
    refs,
  } = options
  const [stored, setStored] = useState<ReadonlyMap<string, RepositoryRowSyncState>>(() => new Map())
  const guard = useRequestGuard(refs)

  useEffect(() => {
    if (!visible || repositories.length === 0) return undefined
    const token = guard.begin()
    const controller = new AbortController()
    const ids = repositories.map((entry) => entry.repoId)
    void (async () => {
      try {
        const result = await sessionCall(
          'repository-sync-states',
          { repoIds: ids },
          { signal: controller.signal },
        )
        if (controller.signal.aborted || !guard.isCurrent(token)) return
        const next = new Map<string, RepositoryRowSyncState>()
        for (const entry of Array.isArray(result.actions) ? result.actions : []) {
          if (!ids.includes(entry.repoId)) continue
          if (entry.action === 'sync' || entry.action === 'publish') {
            next.set(entry.repoId, {
              action: entry.action,
              ahead: syncCount(entry.ahead),
              behind: syncCount(entry.behind),
            })
          }
        }
        setStored(next)
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error) || !guard.isCurrent(token))
          return
        setStored((previous) => {
          const next = new Map<string, RepositoryRowSyncState>()
          for (const id of ids) {
            const action = previous.get(id)
            if (action !== undefined) next.set(id, action)
          }
          return next
        })
      }
    })()
    return () => {
      controller.abort()
    }
  }, [guard, repositories, sessionCall, visible])

  const selectedState =
    selectedRepoId === null
      ? undefined
      : repositorySyncState(selectedRepo, selectedRemotes, stored.get(selectedRepoId))

  // Remember what the selected row proved, so switching away keeps its newest
  // sync/publish action instead of the answer from the last list read.
  useEffect(() => {
    if (selectedRepoId === null || selectedRepo === null) return
    setStored((previous) => {
      const current = previous.get(selectedRepoId)
      if (sameSyncState(current, selectedState)) return previous
      const next = new Map(previous)
      if (selectedState === undefined) next.delete(selectedRepoId)
      else next.set(selectedRepoId, selectedState)
      return next
    })
  }, [selectedRepoId, selectedRepo, selectedState])

  const actions = useMemo(() => {
    if (selectedRepoId === null || selectedRepo === null) return stored
    if (sameSyncState(stored.get(selectedRepoId), selectedState)) return stored
    const next = new Map(stored)
    if (selectedState === undefined) next.delete(selectedRepoId)
    else next.set(selectedRepoId, selectedState)
    return next
  }, [selectedRepo, selectedRepoId, selectedState, stored])

  return { actions }
}
