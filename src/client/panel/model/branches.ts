/**
 * Branch cache, picker and checkout transitions.
 */

import { checkoutChoice } from '../picker-branches.ts'
import type { PanelEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { closePickerAndMenu, matchesScope } from './helpers.ts'
import { canStartWrite, selectCurrentRepo } from './selectors.ts'
import type { PanelState } from './state.ts'
import { beginWrite } from './write.ts'

/**
 * Read the selected repository's branch list when the open picker has no
 * cached answer, failure or in-flight read.
 * @param state - panel state after the transition.
 * @returns one lazy read effect, or an empty list.
 */
export function lazyBranchRead(state: PanelState): PanelEffect[] {
  if (state.surfaces.prompt?.kind !== 'picker') return []
  if (
    state.branches.branches !== null ||
    state.branches.failure !== null ||
    state.branches.loading
  ) {
    return []
  }
  const key = state.repository.key
  const repoId = state.repository.repoId
  if (key === null) return []
  return [
    {
      type: 'read-branches',
      scope: { repoKey: key, repoId, epoch: state.repository.epoch, operationId: null },
    },
  ]
}

type BranchesEvent = Extract<
  PanelEvent,
  {
    type:
      | 'branches/load-started'
      | 'branches/loaded'
      | 'branches/load-failed'
      | 'branches/load-finished'
      | 'branches/reset'
      | 'branches/checkout-requested'
      | 'branches/picker-checkout-requested'
  }
>

/**
 * Apply one branch-cache or branch-checkout event.
 */
export function transitionBranches(state: PanelState, event: BranchesEvent): TransitionResult {
  switch (event.type) {
    case 'branches/load-started': {
      if (!matchesScope(state, event)) return { state, effects: [] }
      const requestId = state.branches.requestId + 1
      return {
        state: {
          ...state,
          branches: { ...state.branches, loading: true, requestId },
        },
        effects: [],
      }
    }
    case 'branches/loaded': {
      if (!matchesScope(state, event) || state.branches.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          branches: {
            ...state.branches,
            branches: event.branches,
            remoteBranches: event.remoteBranches,
            loading: false,
            failure: null,
          },
        },
        effects: [],
      }
    }
    case 'branches/load-failed': {
      if (!matchesScope(state, event) || state.branches.requestId !== event.requestId) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          branches: { ...state.branches, loading: false, failure: event.failure },
        },
        effects: [],
      }
    }
    case 'branches/load-finished': {
      if (
        !matchesScope(state, event) ||
        state.branches.requestId !== event.requestId ||
        !state.branches.loading
      ) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, branches: { ...state.branches, loading: false } },
        effects: [],
      }
    }
    case 'branches/reset': {
      const next: PanelState = {
        ...state,
        branches: {
          branches: null,
          remoteBranches: null,
          loading: false,
          failure: null,
          requestId: state.branches.requestId + 1,
        },
      }
      return {
        state: next,
        effects: lazyBranchRead(next),
      }
    }
    case 'branches/checkout-requested': {
      if (!canStartWrite(state) || selectCurrentRepo(state) === null) {
        return { state, effects: [] }
      }
      if (event.branch === '') return { state, effects: [] }
      let nextState = state
      const surfaces = closePickerAndMenu(state.surfaces)
      if (surfaces !== state.surfaces) nextState = { ...state, surfaces }
      return beginWrite(
        nextState,
        'checkout',
        { kind: 'checkout', branch: event.branch },
        { graph: true, branchRefresh: 'reset' },
      )
    }
    case 'branches/picker-checkout-requested': {
      if (!canStartWrite(state) || selectCurrentRepo(state) === null) {
        return { state, effects: [] }
      }
      const choice = checkoutChoice(event.choice, state.branches.branches)
      if (choice === null) return { state, effects: [] }
      if (choice.kind === 'local') {
        if (choice.name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'checkout',
          { kind: 'checkout', branch: choice.name },
          { graph: true, branchRefresh: 'reload' },
        )
      }
      if (choice.remote === '' || choice.branch === '') return { state, effects: [] }
      return beginWrite(
        state,
        'checkout-remote',
        { kind: 'checkout-remote', remote: choice.remote, branch: choice.branch },
        {
          notice: {
            key: 'branch.checkedOutRemote',
            params: { name: `${choice.remote}/${choice.branch}` },
          },
          graph: true,
          branchRefresh: 'reload',
        },
      )
    }
  }
}
