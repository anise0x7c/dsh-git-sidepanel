/**
 * Commit-details selection, read and folder transitions.
 */

import type { ReadCommitDetailsEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { repositoryEffectScope } from './helpers.ts'
import type { CommitDetailsSlice, PanelState } from './state.ts'
import { NO_DETAIL_FOLDERS } from './state.ts'

/**
 * Whether one details result still names the open selection and scope.
 * @param state - current panel state.
 * @param event - result event to check.
 * @returns true while the selection and request are current.
 */
export function matchesDetailsResult(
  state: PanelState,
  event: {
    readonly repoKey: string | null
    readonly epoch: number
    readonly selectionId: number
    readonly requestId: number
  },
): boolean {
  return (
    state.repository.key === event.repoKey &&
    state.repository.epoch === event.epoch &&
    state.surfaces.card?.kind === 'details' &&
    state.details.selectionId !== 0 &&
    state.details.selectionId === event.selectionId &&
    state.details.requestId === event.requestId &&
    state.details.loading
  )
}

/**
 * Start a fresh details read when the surfaces transition to a details card,
 * and close/cancel the details state when that card leaves the surfaces.
 * @param before - state before the core transition.
 * @param event - event that was applied.
 * @param result - core transition result.
 * @returns the result with details triggers reconciled.
 */
export function reconcileCommitDetails(
  before: PanelState,
  event: PanelEvent,
  result: TransitionResult,
): TransitionResult {
  if (event.type === 'surfaces/event' && event.event.type === 'show-details') {
    const card = result.state.surfaces.card
    if (card?.kind !== 'details') return result
    const base = result.state.details
    const selectionId = base.lastSelectionId + 1
    const requestId = base.requestId + 1
    const details: CommitDetailsSlice = {
      ...base,
      selectionId,
      lastSelectionId: selectionId,
      requestId,
      details: null,
      loading: true,
      failure: null,
      collapsedFolders: NO_DETAIL_FOLDERS,
    }
    const effect: ReadCommitDetailsEffect = {
      type: 'read-commit-details',
      scope: repositoryEffectScope(result.state.repository),
      oid: card.commit.oid,
      selectionId,
      requestId,
    }
    return {
      state: { ...result.state, details },
      effects: [...result.effects, effect],
    }
  }
  if (result.state.surfaces.card?.kind !== 'details' && before.details.selectionId !== 0) {
    const previous = result.state.details
    const details: CommitDetailsSlice = {
      selectionId: 0,
      lastSelectionId: previous.lastSelectionId,
      requestId: previous.requestId,
      details: null,
      loading: false,
      failure: null,
      collapsedFolders: NO_DETAIL_FOLDERS,
    }
    return {
      state: { ...result.state, details },
      effects: [
        ...result.effects,
        { type: 'cancel-commit-details', requestId: previous.requestId },
      ],
    }
  }
  return result
}

type DetailsEvent = Extract<PanelEvent, { type: `commit-details/${string}` }>

/**
 * Apply one commit-details event.
 */
export function transitionDetails(state: PanelState, event: DetailsEvent): TransitionResult {
  switch (event.type) {
    case 'commit-details/loaded': {
      if (!matchesDetailsResult(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          details: {
            ...state.details,
            details: {
              commit: event.commit ?? null,
              files: Array.isArray(event.files) ? event.files : [],
              truncated: event.truncated === true,
            },
            loading: false,
            failure: null,
          },
        },
        effects: [],
      }
    }
    case 'commit-details/failed': {
      if (!matchesDetailsResult(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          details: { ...state.details, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'commit-details/retry-requested': {
      if (state.surfaces.card?.kind !== 'details') return { state, effects: [] }
      if (state.details.selectionId === 0 || state.details.selectionId !== event.selectionId) {
        return { state, effects: [] }
      }
      const requestId = state.details.requestId + 1
      return {
        state: {
          ...state,
          details: {
            ...state.details,
            requestId,
            details: null,
            loading: true,
            failure: null,
          },
        },
        effects: [
          {
            type: 'read-commit-details',
            scope: repositoryEffectScope(state.repository),
            oid: state.surfaces.card.commit.oid,
            selectionId: state.details.selectionId,
            requestId,
          },
        ],
      }
    }
    case 'commit-details/folder-toggled': {
      if (state.surfaces.card?.kind !== 'details') return { state, effects: [] }
      if (state.details.selectionId === 0 || state.details.selectionId !== event.selectionId) {
        return { state, effects: [] }
      }
      const collapsedFolders = new Set(state.details.collapsedFolders)
      if (collapsedFolders.has(event.path)) collapsedFolders.delete(event.path)
      else collapsedFolders.add(event.path)
      return {
        state: { ...state, details: { ...state.details, collapsedFolders } },
        effects: [],
      }
    }
  }
}
