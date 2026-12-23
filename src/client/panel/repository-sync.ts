/**
 * Pure repository sync-state rules.
 *
 * The Host's `repository-sync-states` answer is normalized into row actions,
 * and the selected repository's live status and remote cache override that
 * answer. The panel model owns this state; these functions only compute the
 * next maps and row states.
 */

import type {
  RemoteInfo,
  RepositoryStatus,
  RepositorySyncAction,
  RepositorySyncActionEntry,
} from '../types/domain.ts'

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

/**
 * Clamp one floating count from the Host answer to a non-negative integer.
 * @param value - count reported by the Host.
 * @returns a usable divergence count.
 */
export function syncCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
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
export function sameRepositorySyncState(
  left: RepositoryRowSyncState | undefined,
  right: RepositoryRowSyncState | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right
  return left.action === right.action && left.ahead === right.ahead && left.behind === right.behind
}

/**
 * Normalize one Host sync-state answer into row actions.
 * Entries outside the requested identities, actions the row cannot run and
 * unusable counts are dropped or clamped.
 * @param entries - Host answer entries.
 * @param repoIds - identities the request asked for.
 * @returns row states keyed by repository identity.
 */
export function normalizeRepositorySyncStates(
  entries: readonly RepositorySyncActionEntry[],
  repoIds: readonly string[],
): ReadonlyMap<string, RepositoryRowSyncState> {
  const allowed = new Set(repoIds)
  const next = new Map<string, RepositoryRowSyncState>()
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue
    if (!allowed.has(entry.repoId)) continue
    if (entry.action === 'sync' || entry.action === 'publish') {
      next.set(entry.repoId, {
        action: entry.action,
        ahead: syncCount(entry.ahead),
        behind: syncCount(entry.behind),
      })
    }
  }
  return next
}

/**
 * Keep only the previous row states of the identities a failed request asked for.
 * @param actions - previous row states.
 * @param repoIds - identities the failed request asked for.
 * @returns row states for the requested identities in request order.
 */
export function retainRepositorySyncStates(
  actions: ReadonlyMap<string, RepositoryRowSyncState>,
  repoIds: readonly string[],
): ReadonlyMap<string, RepositoryRowSyncState> {
  const next = new Map<string, RepositoryRowSyncState>()
  for (const id of repoIds) {
    const action = actions.get(id)
    if (action !== undefined) next.set(id, action)
  }
  return next
}

/**
 * Replace or remove one identity's remembered row state.
 * @param actions - previous row states.
 * @param repoId - identity whose remembered state changes.
 * @param state - state to remember, or undefined to remove the identity.
 * @returns the same map when unchanged, otherwise a copy with the update.
 */
export function rememberRepositorySyncState(
  actions: ReadonlyMap<string, RepositoryRowSyncState>,
  repoId: string,
  state: RepositoryRowSyncState | undefined,
): ReadonlyMap<string, RepositoryRowSyncState> {
  const current = actions.get(repoId)
  if (sameRepositorySyncState(current, state)) return actions
  const next = new Map(actions)
  if (state === undefined) next.delete(repoId)
  else next.set(repoId, state)
  return next
}
