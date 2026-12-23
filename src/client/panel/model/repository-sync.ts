/**
 * Repository-row adaptive sync-state transitions and triggers.
 */

import {
  normalizeRepositorySyncStates,
  rememberRepositorySyncState,
  repositorySyncState,
  retainRepositorySyncStates,
  sameRepositorySyncState,
} from '../repository-sync.ts'
import type { CancelRepositorySyncStatesEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { selectCurrentRepo } from './selectors.ts'
import type { PanelState } from './state.ts'

/**
 * Start one sync-state read for the current list and invalidate older answers.
 * @param state - panel state after the trigger.
 * @param repoIds - shown repository identities in display order.
 * @returns next state and its read effect.
 */
export function startRepositorySync(
  state: PanelState,
  repoIds: readonly string[],
): TransitionResult {
  const requestId = state.repositorySync.requestId + 1
  const requested = [...repoIds]
  return {
    state: {
      ...state,
      repositorySync: {
        ...state.repositorySync,
        requestId,
        requestedIds: requested,
        loading: true,
      },
    },
    effects: [{ type: 'read-repository-sync-states', requestId, repoIds: requested }],
  }
}

/**
 * Invalidate and abort one in-flight sync-state read.
 * @param state - panel state whose read should be cancelled.
 * @returns next state and abort effect, or null when no read is in flight.
 */
export function cancelRepositorySync(
  state: PanelState,
): { readonly state: PanelState; readonly effect: CancelRepositorySyncStatesEffect } | null {
  if (!state.repositorySync.loading) return null
  const requestId = state.repositorySync.requestId
  return {
    state: {
      ...state,
      repositorySync: {
        ...state.repositorySync,
        requestId: requestId + 1,
        requestedIds: [],
        loading: false,
      },
    },
    effect: { type: 'cancel-repository-sync-states', requestId },
  }
}

/**
 * Remember the selected repository's live sync state, so switching away keeps
 * the newest sync or publish action instead of the last Host answer.
 * @param state - panel state after a transition.
 * @returns the state with the selected identity's remembered action updated.
 */
export function reconcileSelectedRepositorySync(state: PanelState): PanelState {
  const repoId = state.repository.repoId
  if (repoId === null) return state
  const repo = selectCurrentRepo(state)
  if (repo === null) return state
  const current = state.repositorySync.actions.get(repoId)
  const selected = repositorySyncState(repo, state.remote.remotes, current)
  if (sameRepositorySyncState(current, selected)) return state
  return {
    ...state,
    repositorySync: {
      ...state.repositorySync,
      actions: rememberRepositorySyncState(state.repositorySync.actions, repoId, selected),
    },
  }
}

/**
 * Start, replace or cancel the sync-state read when the partition visibility or
 * the repository list changes. Hidden or empty list states read nothing.
 * @param before - state before the transition.
 * @param result - transition result after the core transition.
 * @returns the result with its sync read effect reconciled.
 */
export function reconcileRepositorySyncTriggers(
  before: PanelState,
  result: TransitionResult,
): TransitionResult {
  const after = result.state
  const visibilityChanged = before.repositorySync.visible !== after.repositorySync.visible
  const listChanged = before.discovery.repositories !== after.discovery.repositories
  if (!visibilityChanged && !listChanged) return result
  if (!after.repositorySync.visible || after.discovery.repositories.length === 0) {
    const cancelled = cancelRepositorySync(after)
    if (cancelled === null) return result
    return { state: cancelled.state, effects: [...result.effects, cancelled.effect] }
  }
  const started = startRepositorySync(
    after,
    after.discovery.repositories.map((entry) => entry.repoId),
  )
  return {
    state: started.state,
    effects: [...result.effects, ...started.effects],
  }
}

type RepositorySyncEvent = Extract<PanelEvent, { type: `repository-sync/${string}` }>

/**
 * Apply one repository-row sync-state event.
 */
export function transitionRepositorySync(
  state: PanelState,
  event: RepositorySyncEvent,
): TransitionResult {
  switch (event.type) {
    case 'repository-sync/visibility-set': {
      if (state.repositorySync.visible === event.visible) return { state, effects: [] }
      return {
        state: {
          ...state,
          repositorySync: { ...state.repositorySync, visible: event.visible },
        },
        effects: [],
      }
    }
    case 'repository-sync/loaded': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      const actions = normalizeRepositorySyncStates(
        Array.isArray(event.actions) ? event.actions : [],
        state.repositorySync.requestedIds,
      )
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            actions,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
    case 'repository-sync/load-failed': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      const actions = retainRepositorySyncStates(
        state.repositorySync.actions,
        state.repositorySync.requestedIds,
      )
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            actions,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
    case 'repository-sync/load-finished': {
      if (state.repositorySync.requestId !== event.requestId || !state.repositorySync.loading) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          repositorySync: {
            ...state.repositorySync,
            requestedIds: [],
            loading: false,
          },
        },
        effects: [],
      }
    }
  }
}
