/**
 * Commit-message suggestion transitions.
 */

import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { setDraftText } from './helpers.ts'
import { canStartWrite, selectMessage } from './selectors.ts'
import type { PanelState, PendingSuggestion } from './state.ts'

type SuggestionEvent = Extract<
  PanelEvent,
  {
    type:
      | 'changes/suggestion-requested'
      | 'changes/suggestion-invalidated'
      | 'changes/suggestion-succeeded'
      | 'changes/suggestion-failed'
      | 'changes/message-undo-requested'
  }
>

/**
 * Apply one commit-message suggestion event.
 */
export function transitionSuggestion(state: PanelState, event: SuggestionEvent): TransitionResult {
  switch (event.type) {
    case 'changes/suggestion-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const key = state.repository.key
      if (key === null || state.suggestion.active !== null) return { state, effects: [] }
      const files = state.status.status?.files ?? []
      if (files.length === 0) return { state, effects: [] }
      const requestId = state.suggestion.lastRequestId + 1
      const active: PendingSuggestion = {
        requestId,
        repoKey: key,
        epoch: state.repository.epoch,
        originDraft: selectMessage(state),
      }
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return {
        state: {
          ...state,
          changes,
          suggestion: { lastRequestId: requestId, active },
        },
        effects: [
          {
            type: 'request-commit-suggestion',
            scope: {
              repoKey: key,
              repoId: state.repository.repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            requestId,
          },
        ],
      }
    }
    case 'changes/suggestion-invalidated': {
      const active = state.suggestion.active
      if (active === null) return { state, effects: [] }
      return {
        state: { ...state, suggestion: { ...state.suggestion, active: null } },
        effects: [{ type: 'abort-suggestion', requestId: active.requestId }],
      }
    }
    case 'changes/suggestion-succeeded': {
      const active = state.suggestion.active
      if (
        active === null ||
        active.requestId !== event.requestId ||
        active.repoKey !== event.repoKey ||
        active.epoch !== event.epoch ||
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const cleared: PanelState = {
        ...state,
        suggestion: { ...state.suggestion, active: null },
      }
      if (event.message === '' || selectMessage(state) !== active.originDraft) {
        return { state: cleared, effects: [] }
      }
      const filled = setDraftText(cleared, event.message)
      return {
        state: filled,
        effects: [
          {
            type: 'notify',
            notice: 'commit.suggestDone',
            success: true,
            action: {
              labelKey: 'commit.suggestUndo',
              event: {
                type: 'changes/message-undo-requested',
                repoKey: event.repoKey,
                expectedMessage: event.message,
                restoreMessage: active.originDraft,
              },
            },
          },
        ],
      }
    }
    case 'changes/suggestion-failed': {
      const active = state.suggestion.active
      if (
        active === null ||
        active.requestId !== event.requestId ||
        active.repoKey !== event.repoKey ||
        active.epoch !== event.epoch ||
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const cleared: PanelState = {
        ...state,
        suggestion: { ...state.suggestion, active: null },
      }
      if (event.failure.code === 'cancelled') return { state: cleared, effects: [] }
      const failure =
        event.failure.code === 'timeout'
          ? { ...event.failure, code: 'model-timeout' }
          : event.failure
      return {
        state: {
          ...cleared,
          changes: { ...cleared.changes, actionFailure: failure },
        },
        effects: [],
      }
    }
    case 'changes/message-undo-requested': {
      if (
        state.repository.key !== event.repoKey ||
        selectMessage(state) !== event.expectedMessage
      ) {
        return { state, effects: [] }
      }
      const next = setDraftText(state, event.restoreMessage)
      return next === state ? { state, effects: [] } : { state: next, effects: [] }
    }
  }
}
