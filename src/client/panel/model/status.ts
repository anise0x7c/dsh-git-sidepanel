/**
 * Repository status read transitions.
 */

import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { matchesScope } from './helpers.ts'
import type { PanelState } from './state.ts'

type StatusEvent = Extract<PanelEvent, { type: `status/${string}` }>

/**
 * Apply one status read event.
 */
export function transitionStatus(state: PanelState, event: StatusEvent): TransitionResult {
  switch (event.type) {
    case 'status/load-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            requestId: state.status.requestId + 1,
            loading: event.silent ? state.status.loading : true,
            inFlight: true,
            queued: false,
          },
        },
        effects: [],
      }
    }
    case 'status/queued': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (state.status.queued) return { state, effects: [] }
      return {
        state: { ...state, status: { ...state.status, queued: true } },
        effects: [],
      }
    }
    case 'status/loaded': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            status: event.status,
            failure: null,
            queued: false,
            loading: event.done ? false : state.status.loading,
            inFlight: !event.done,
          },
        },
        effects: [],
      }
    }
    case 'status/load-failed': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: {
            ...state.status,
            failure: event.failure,
            queued: false,
            loading: event.done ? false : state.status.loading,
            inFlight: !event.done,
          },
        },
        effects: [],
      }
    }
    case 'status/finished': {
      if (!matchesScope(state, event) || state.status.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      if (!state.status.inFlight && !state.status.loading && !state.status.queued) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          status: { ...state.status, loading: false, inFlight: false, queued: false },
        },
        effects: [],
      }
    }
    case 'status/failure-set': {
      if (state.status.failure === event.failure) return { state, effects: [] }
      return {
        state: { ...state, status: { ...state.status, failure: event.failure } },
        effects: [],
      }
    }
  }
}
