/**
 * Adaptive sync actions for the shown repository rows.
 *
 * The Host reads one lightweight state per listed repository. The selected
 * repository's live status and remote cache take precedence, so a publish or
 * remote-configuration change updates its row immediately while other rows keep
 * the last Host answer until the list reloads.
 */

import { useEffect, useMemo, useState } from 'react'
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

/** Inputs of {@link useRepositorySyncStates}. */
export interface UseRepositorySyncStatesOptions {
  /** Session-scoped RPC caller. */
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

/** Adaptive actions keyed by repository identity; missing means unavailable. */
export interface RepositorySyncStatesState {
  /** Repository identity to the action its row offers. */
  readonly actions: ReadonlyMap<string, ActiveRepositorySyncAction>
}

/**
 * Resolve one row's action from the selected repository's live facts when
 * available, otherwise from the Host answer.
 * @param repo - live repository summary, or null when not selected or loading.
 * @param remotes - configured remotes of the selected repository, or null.
 * @param fallback - Host answer for the row.
 * @returns the action the row offers, or undefined when it should show none.
 */
export function repositorySyncAction(
  repo: RepositoryStatus | null,
  remotes: readonly RemoteInfo[] | null,
  fallback: ActiveRepositorySyncAction | undefined,
): ActiveRepositorySyncAction | undefined {
  if (repo === null) return fallback
  if (repo.detached || repo.unborn) return undefined
  const hasRemote =
    repo.upstream !== null || (remotes === null ? fallback !== undefined : remotes.length > 0)
  if (!hasRemote) return undefined
  return repo.upstream !== null ? 'sync' : 'publish'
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
  const [stored, setStored] = useState<ReadonlyMap<string, ActiveRepositorySyncAction>>(
    () => new Map(),
  )
  const guard = useRequestGuard(refs)

  useEffect(() => {
    if (!visible || repositories.length === 0) return
    const token = guard.begin()
    const ids = repositories.map((entry) => entry.repoId)
    void (async () => {
      try {
        const result = await sessionCall('repository-sync-states', { repoIds: ids })
        if (!guard.isCurrent(token)) return
        const next = new Map<string, ActiveRepositorySyncAction>()
        for (const entry of Array.isArray(result.actions) ? result.actions : []) {
          if (!ids.includes(entry.repoId)) continue
          if (entry.action === 'sync' || entry.action === 'publish') {
            next.set(entry.repoId, entry.action)
          }
        }
        setStored(next)
      } catch {
        if (!guard.isCurrent(token)) return
        setStored((previous) => {
          const next = new Map<string, ActiveRepositorySyncAction>()
          for (const id of ids) {
            const action = previous.get(id)
            if (action !== undefined) next.set(id, action)
          }
          return next
        })
      }
    })()
  }, [guard, repositories, sessionCall, visible])

  const selectedAction =
    selectedRepoId === null
      ? undefined
      : repositorySyncAction(selectedRepo, selectedRemotes, stored.get(selectedRepoId))

  // Remember what the selected row proved, so switching away keeps its newest
  // sync/publish action instead of the answer from the last list read.
  useEffect(() => {
    if (selectedRepoId === null || selectedRepo === null) return
    setStored((previous) => {
      const current = previous.get(selectedRepoId)
      if (current === selectedAction) return previous
      const next = new Map(previous)
      if (selectedAction === undefined) next.delete(selectedRepoId)
      else next.set(selectedRepoId, selectedAction)
      return next
    })
  }, [selectedRepoId, selectedRepo, selectedAction])

  const actions = useMemo(() => {
    if (selectedRepoId === null || selectedRepo === null) return stored
    if (stored.get(selectedRepoId) === selectedAction) return stored
    const next = new Map(stored)
    if (selectedAction === undefined) next.delete(selectedRepoId)
    else next.set(selectedRepoId, selectedAction)
    return next
  }, [selectedAction, selectedRepo, selectedRepoId, stored])

  return { actions }
}
