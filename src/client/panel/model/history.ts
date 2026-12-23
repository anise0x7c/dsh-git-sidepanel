/**
 * Commit-history page and reference transitions.
 */

import { MAX_LOADED_HISTORY_COMMITS } from '../../constants.ts'
import type { GraphReferences, HistoryResult } from '../../types/domain.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { matchesScope } from './helpers.ts'
import type { HistorySlice, PanelState } from './state.ts'

/**
 * Read one Host history limit, bounded to the panel's maximum.
 * @param value - limit reported by the Host.
 * @returns a positive integer limit.
 */
export function historyLimit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : MAX_LOADED_HISTORY_COMMITS
}

/**
 * Whether an answer carries a graph references object.
 * @param value - candidate.
 * @returns true for an object with a `current` slot.
 */
export function isGraphReferences(value: unknown): value is GraphReferences {
  return typeof value === 'object' && value !== null && 'current' in value
}

/** Empty history reset fields for a fresh generation. */
export function resetHistory(
  generation: number,
  referencesRequestId: number,
  moreRequestId: number,
): HistorySlice {
  return {
    graph: null,
    references: null,
    graphLoading: false,
    graphFailure: null,
    hasMore: false,
    truncated: false,
    limit: MAX_LOADED_HISTORY_COMMITS,
    moreLoading: false,
    moreFailure: null,
    offset: 0,
    generation,
    referencesRequestId,
    moreRequestId,
  }
}

/**
 * Append one earlier history page within the total limit, dropping duplicates.
 * @param state - current panel state.
 * @param value - Host page answer.
 * @returns next history slice.
 */
export function appendHistoryPage(state: PanelState, value: HistoryResult): HistorySlice {
  const base = state.history
  const page = Array.isArray(value.commits) ? value.commits : []
  const limit = Math.min(base.limit, historyLimit(value.limit))
  const loaded = base.graph ?? []
  const known = new Set(loaded.map((commit) => commit.oid))
  const remaining = Math.max(0, limit - loaded.length)
  const unique = page.filter((commit) => !known.has(commit.oid))
  const appended = unique.slice(0, remaining)
  const graph = [...loaded, ...appended]
  const pageTruncated = value.truncated === true
  const reachedLimit =
    pageTruncated ||
    unique.length > appended.length ||
    (graph.length >= limit && value.hasMore === true)
  const truncated = base.truncated || reachedLimit
  const hasMore = page.length > 0 && value.hasMore === true && !truncated && graph.length < limit
  return {
    ...base,
    graph,
    references: isGraphReferences(value.references) ? value.references : base.references,
    hasMore,
    truncated,
    limit,
    moreFailure: null,
    moreLoading: false,
    offset: base.offset + page.length,
  }
}

type HistoryEvent = Extract<PanelEvent, { type: `history/${string}` }>

/**
 * Apply one commit-history event.
 */
export function transitionHistory(state: PanelState, event: HistoryEvent): TransitionResult {
  switch (event.type) {
    case 'history/graph-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            generation: state.history.generation + 1,
            graphLoading: true,
            graphFailure: null,
            moreLoading: false,
            moreFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'history/graph-loaded': {
      if (!matchesScope(state, event) || state.history.generation !== event.generation) {
        return { state, effects: [] }
      }
      const rawCommits = Array.isArray(event.value.commits) ? event.value.commits : []
      const limit = historyLimit(event.value.limit)
      const commits = rawCommits.length > limit ? rawCommits.slice(0, limit) : rawCommits
      const truncated = event.value.truncated === true || rawCommits.length > limit
      const hasMore = event.value.hasMore === true && !truncated && commits.length < limit
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            graph: commits,
            references: isGraphReferences(event.value.references) ? event.value.references : null,
            graphLoading: false,
            graphFailure: null,
            hasMore,
            truncated,
            limit,
            moreLoading: false,
            moreFailure: null,
            offset: commits.length,
          },
        },
        effects: [],
      }
    }
    case 'history/graph-failed': {
      if (!matchesScope(state, event) || state.history.generation !== event.generation) {
        return { state, effects: [] }
      }
      if (event.failure.code === 'not-a-repository') {
        return {
          state: {
            ...state,
            history: {
              ...state.history,
              graph: [],
              references: null,
              graphLoading: false,
              graphFailure: null,
              hasMore: false,
              truncated: false,
              limit: MAX_LOADED_HISTORY_COMMITS,
              moreLoading: false,
              moreFailure: null,
              offset: 0,
            },
          },
          effects: [],
        }
      }
      return {
        state: {
          ...state,
          history: { ...state.history, graphLoading: false, graphFailure: event.failure },
        },
        effects: [],
      }
    }
    case 'history/references-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            referencesRequestId: state.history.referencesRequestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'history/references-loaded': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.referencesRequestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: { ...state.history, references: event.references },
        },
        effects: [],
      }
    }
    case 'history/more-requested': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      const history = state.history
      if (
        history.moreLoading ||
        history.graphLoading ||
        !history.hasMore ||
        history.truncated ||
        (history.graph !== null && history.graph.length >= history.limit)
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: {
            ...history,
            moreRequestId: history.moreRequestId + 1,
            moreLoading: true,
            moreFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'history/more-loaded': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.moreRequestId !== event.requestId ||
        !state.history.moreLoading
      ) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, history: appendHistoryPage(state, event.value) },
        effects: [],
      }
    }
    case 'history/more-failed': {
      if (
        !matchesScope(state, event) ||
        state.history.generation !== event.generation ||
        state.history.moreRequestId !== event.requestId ||
        !state.history.moreLoading
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          history: {
            ...state.history,
            moreLoading: false,
            moreFailure: event.failure,
          },
        },
        effects: [],
      }
    }
    case 'history/cleared': {
      return {
        state: {
          ...state,
          history: resetHistory(
            state.history.generation + 1,
            state.history.referencesRequestId + 1,
            state.history.moreRequestId + 1,
          ),
        },
        effects: [],
      }
    }
  }
}
