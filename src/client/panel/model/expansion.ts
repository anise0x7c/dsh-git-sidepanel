/**
 * Inline commit-expansion file-list transitions.
 */

import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { repositoryEffectScope } from './helpers.ts'
import type { PanelState } from './state.ts'

/**
 * Whether a commit-expansion result still names the current expanded entry
 * and its newest request.
 * @param state - current panel state.
 * @param event - result event to check.
 * @returns true while the entry is expanded, loading and in this scope.
 */
export function matchesExpansionResult(
  state: PanelState,
  event: {
    readonly repoKey: string | null
    readonly epoch: number
    readonly oid: string
    readonly requestId: number
  },
): boolean {
  if (state.repository.key !== event.repoKey) return false
  if (state.repository.epoch !== event.epoch) return false
  const entry = state.expansion.expanded.get(event.oid)
  return entry !== undefined && entry.requestId === event.requestId && entry.loading
}

type ExpansionEvent = Extract<PanelEvent, { type: `expansion/${string}` }>

/**
 * Apply one inline commit-expansion event.
 */
export function transitionExpansion(state: PanelState, event: ExpansionEvent): TransitionResult {
  switch (event.type) {
    case 'expansion/open-requested': {
      if (state.expansion.expanded.has(event.oid)) return { state, effects: [] }
      const requestId = state.expansion.nextRequestId + 1
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: true,
        failure: null,
        files: [],
        truncated: false,
        requestId,
      })
      const nextState: PanelState = {
        ...state,
        expansion: { expanded: next, nextRequestId: requestId },
      }
      return {
        state: nextState,
        effects: [
          {
            type: 'read-commit-expansion',
            scope: repositoryEffectScope(nextState.repository),
            oid: event.oid,
            requestId,
          },
        ],
      }
    }
    case 'expansion/close-requested': {
      const entry = state.expansion.expanded.get(event.oid)
      if (entry === undefined) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.delete(event.oid)
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [
          {
            type: 'cancel-commit-expansion',
            oid: event.oid,
            requestId: entry.requestId,
          },
        ],
      }
    }
    case 'expansion/retry-requested': {
      if (!state.expansion.expanded.has(event.oid)) return { state, effects: [] }
      const requestId = state.expansion.nextRequestId + 1
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: true,
        failure: null,
        files: [],
        truncated: false,
        requestId,
      })
      const nextState: PanelState = {
        ...state,
        expansion: { expanded: next, nextRequestId: requestId },
      }
      return {
        state: nextState,
        effects: [
          {
            type: 'read-commit-expansion',
            scope: repositoryEffectScope(nextState.repository),
            oid: event.oid,
            requestId,
          },
        ],
      }
    }
    case 'expansion/clear': {
      if (state.expansion.expanded.size === 0) return { state, effects: [] }
      return {
        state: {
          ...state,
          expansion: { ...state.expansion, expanded: new Map() },
        },
        effects: [{ type: 'cancel-all-commit-expansions' }],
      }
    }
    case 'expansion/load-succeeded': {
      if (!matchesExpansionResult(state, event)) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: false,
        failure: null,
        files: event.files,
        truncated: event.truncated,
        requestId: event.requestId,
      })
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [],
      }
    }
    case 'expansion/load-failed': {
      if (!matchesExpansionResult(state, event)) return { state, effects: [] }
      const next = new Map(state.expansion.expanded)
      next.set(event.oid, {
        loading: false,
        failure: event.failure,
        files: [],
        truncated: false,
        requestId: event.requestId,
      })
      return {
        state: { ...state, expansion: { ...state.expansion, expanded: next } },
        effects: [],
      }
    }
  }
}
