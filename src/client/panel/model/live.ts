/**
 * Live watch subscription and poll transitions.
 */

import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { matchesScope } from './helpers.ts'
import type { PanelState, SignalBaseline } from './state.ts'

type LiveEvent = Extract<PanelEvent, { type: `live/${string}` }>

/**
 * Apply one live watch event.
 */
export function transitionLive(state: PanelState, event: LiveEvent): TransitionResult {
  switch (event.type) {
    case 'live/subscribe-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          live: { ...state.live, subscribeRequestId: state.live.subscribeRequestId + 1 },
        },
        effects: [],
      }
    }
    case 'live/subscribe-succeeded': {
      if (!matchesScope(state, event) || state.live.subscribeRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const watching = event.result.watching === true
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching,
            baseline: { worktree: event.result.worktree, references: event.result.references },
            fallbackWarned: watching ? false : state.live.fallbackWarned,
          },
        },
        effects: [],
      }
    }
    case 'live/subscribe-failed': {
      if (!matchesScope(state, event) || state.live.subscribeRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const warned = !state.live.fallbackWarned
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            fallbackWarned: true,
          },
        },
        effects: warned ? [{ type: 'warn-watch-fallback', cause: event.cause }] : [],
      }
    }
    case 'live/poll-started': {
      if (!matchesScope(state, event) || state.live.pollInFlight) return { state, effects: [] }
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            pollRequestId: state.live.pollRequestId + 1,
            pollInFlight: true,
          },
        },
        effects: [],
      }
    }
    case 'live/poll-succeeded': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const live = state.live
      if (event.result.watching !== true) {
        if (!live.watching && live.baseline === null) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, watching: false, baseline: null } },
          effects: [],
        }
      }
      const counters: SignalBaseline = {
        worktree: event.result.worktree,
        references: event.result.references,
      }
      if (!live.watching) {
        return {
          state: {
            ...state,
            live: { ...live, watching: true, baseline: counters, fallbackWarned: false },
          },
          effects: [{ type: 'refresh-references' }],
        }
      }
      const previous = live.baseline
      if (previous === null) {
        return {
          state: {
            ...state,
            live: { ...live, baseline: counters, fallbackWarned: false },
          },
          effects: [],
        }
      }
      const worktreeMoved = event.result.worktree !== previous.worktree
      const referencesMoved = event.result.references !== previous.references
      if (!worktreeMoved && !referencesMoved) {
        if (!live.fallbackWarned) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, fallbackWarned: false } },
          effects: [],
        }
      }
      if (
        state.status.inFlight ||
        state.changes.busy !== null ||
        state.surfaces.prompt?.kind === 'confirm'
      ) {
        if (!live.fallbackWarned) return { state, effects: [] }
        return {
          state: { ...state, live: { ...live, fallbackWarned: false } },
          effects: [],
        }
      }
      return {
        state: {
          ...state,
          live: { ...live, baseline: counters, fallbackWarned: false },
        },
        effects: [referencesMoved ? { type: 'refresh-references' } : { type: 'refresh-worktree' }],
      }
    }
    case 'live/poll-failed': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      const warned = !state.live.fallbackWarned
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            fallbackWarned: true,
          },
        },
        effects: warned ? [{ type: 'warn-watch-fallback', cause: event.cause }] : [],
      }
    }
    case 'live/poll-finished': {
      if (!matchesScope(state, event) || state.live.pollRequestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (!state.live.pollInFlight) return { state, effects: [] }
      return {
        state: { ...state, live: { ...state.live, pollInFlight: false } },
        effects: [],
      }
    }
    case 'live/suspended': {
      return {
        state: {
          ...state,
          live: {
            ...state.live,
            watching: false,
            baseline: null,
            subscribeRequestId: state.live.subscribeRequestId + 1,
          },
        },
        effects: [],
      }
    }
  }
}
