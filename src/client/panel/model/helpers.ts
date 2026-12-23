/**
 * Shared pure helpers used by more than one slice transition module.
 */

import type { Failure, StatusResult } from '../../types/domain.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { EffectScope, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import type { PanelState, PanelSurfaceState, RepositoryIdentitySlice } from './state.ts'

/** The core transition callback, injected to keep slice modules acyclic. */
export type CoreTransition = (state: PanelState, event: PanelEvent) => TransitionResult

/**
 * Whether an event scope still names the selected repository generation.
 * @param state - current panel state.
 * @param scope - repository key and generation the request started in.
 * @returns true while the scope is current.
 */
export function matchesScope(
  state: PanelState,
  scope: { readonly repoKey: string; readonly epoch: number },
): boolean {
  return (
    state.repository.key !== null &&
    state.repository.key === scope.repoKey &&
    state.repository.epoch === scope.epoch
  )
}

/** Build the null-operation scope for one repository identity. */
export function repositoryEffectScope(repository: RepositoryIdentitySlice): EffectScope {
  return {
    repoKey: repository.key,
    repoId: repository.repoId,
    epoch: repository.epoch,
    operationId: null,
  }
}

/**
 * Whether a canonical root names the active repository or one selected in the
 * Workspace view.
 * @param state - current panel state.
 * @param key - canonical repository root.
 * @returns true when the repository may be targeted by a workspace action.
 */
export function isSelectedRepository(state: PanelState, key: string): boolean {
  if (state.repository.key === key) return true
  if (!state.discovery.selectedKeys.includes(key)) return false
  return state.discovery.repositories.some((entry) => entry.root === key)
}

/** Resolved target of a repository-scoped workspace action. */
export interface TargetRepository {
  /** Canonical root of the target repository. */
  readonly key: string
  /** Current Host-assigned identity, or null when unknown. */
  readonly repoId: string | null
  /** Latest status answer, or null before it loaded. */
  readonly status: StatusResult | null
  /** Whether a visible status load is running. */
  readonly loading: boolean
  /** Failed status read, or null. */
  readonly failure: Failure | null
}

/**
 * Resolve the repository a workspace action targets. Omitting the root targets
 * the active repository; an explicit root must be selected in the Workspace.
 * @param state - current panel state.
 * @param requestedKey - explicit canonical root, or undefined for the active one.
 * @returns the target repository information, or null when unavailable.
 */
export function targetRepository(
  state: PanelState,
  requestedKey?: string,
): TargetRepository | null {
  const key = requestedKey ?? state.repository.key
  if (key === null) return null
  if (key === state.repository.key) {
    return {
      key,
      repoId: state.repository.repoId,
      status: state.status.status,
      loading: state.status.loading,
      failure: state.status.failure,
    }
  }
  if (!isSelectedRepository(state, key)) return null
  const entry = state.discovery.repositories.find((candidate) => candidate.root === key)
  if (entry === undefined) return null
  const workspace = state.workspace.entries[key]
  return {
    key,
    repoId: entry.repoId,
    status: workspace?.status ?? null,
    loading: workspace?.loading ?? false,
    failure: workspace?.failure ?? null,
  }
}

/**
 * Read the commit-message draft of one repository.
 * @param state - current panel state.
 * @param key - canonical repository root.
 * @returns the stored draft text, or an empty string.
 */
export function draftText(state: PanelState, key: string | null): string {
  return key === null ? '' : (state.changes.drafts[key] ?? '')
}

/** Set one repository's draft text; omitting the key targets the active one. */
export function setDraftText(state: PanelState, text: string, repoKey?: string): PanelState {
  const key = repoKey ?? state.repository.key
  if (key === null) return state
  if (draftText(state, key) === text) return state
  return {
    ...state,
    changes: {
      ...state.changes,
      drafts: { ...state.changes.drafts, [key]: text },
    },
  }
}

/** Close the picker prompt and any panel menu before a menu checkout starts. */
export function closePickerAndMenu(surfaces: PanelSurfaceState): PanelSurfaceState {
  let next = surfaces
  if (next.prompt?.kind === 'picker') {
    next = transitionSurfaces(next, { type: 'close-prompt', kind: 'picker' })
  }
  if (next.menu !== null) {
    next = transitionSurfaces(next, { type: 'close-menu', menu: next.menu })
  }
  return next
}
