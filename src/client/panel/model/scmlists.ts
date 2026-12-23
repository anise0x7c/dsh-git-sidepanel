/**
 * Source Control menu lazy-list transitions.
 */

import type { ScmMenuData } from '../scm-lists.ts'
import { cancelScmListsLoading, scmListsReducer } from '../scm-lists.ts'
import type { CancelScmListsEffect, ReadScmListsEffect, TransitionResult } from './effects.ts'
import type { PanelEvent, ScmListsRoundScope } from './events.ts'
import { selectCurrentRepo } from './selectors.ts'
import type { PanelState, PanelSurfaceState } from './state.ts'

/**
 * Whether one menu kind shows the Source Control lazy lists.
 * @param menu - current menu kind.
 * @returns true for the Workspace and repository menus.
 */
export function isScmMenuOpen(menu: PanelSurfaceState['menu']): boolean {
  return menu === 'workspace' || menu === 'repository'
}

/**
 * Whether any Source Control menu list still has a read in flight.
 * @param lists - current menu lists.
 * @returns true while at least one list is loading.
 */
export function scmListsLoading(lists: ScmMenuData): boolean {
  return (
    lists.branches.loading ||
    lists.remoteBranches.loading ||
    lists.tags.loading ||
    lists.stashes.loading ||
    lists.remotes.loading
  )
}

/**
 * Whether the repository identity the lazy lists belong to changed.
 * @param previous - state before the transition.
 * @param next - state after it.
 * @returns true when the root, identity, epoch or first summary root changed.
 */
export function scmListsIdentityChanged(previous: PanelState, next: PanelState): boolean {
  return (
    previous.repository.key !== next.repository.key ||
    previous.repository.repoId !== next.repository.repoId ||
    previous.repository.epoch !== next.repository.epoch ||
    (selectCurrentRepo(previous)?.root ?? null) !== (selectCurrentRepo(next)?.root ?? null)
  )
}

/**
 * Build the effect that reads every Source Control menu list.
 * @param state - state whose repository identity the read belongs to.
 * @param mode - whether the read may join an active round or must replace it.
 * @returns the read effect.
 */
export function readScmListsEffect(
  state: PanelState,
  mode: ReadScmListsEffect['mode'],
): ReadScmListsEffect {
  return {
    type: 'read-scm-lists',
    scope: {
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
      epoch: state.repository.epoch,
      operationId: null,
    },
    mode,
  }
}

/**
 * Whether a list answer belongs to the current repository round.
 * @param state - current panel state.
 * @param round - scope and request id the answer carries.
 * @returns true while that round is still the newest.
 */
export function matchesScmListsRound(state: PanelState, round: ScmListsRoundScope): boolean {
  return (
    round.requestId > 0 &&
    state.scmLists.requestId === round.requestId &&
    state.repository.key === round.repoKey &&
    state.repository.repoId === round.repoId &&
    state.repository.epoch === round.epoch
  )
}

/**
 * Cancel one in-flight Source Control menu round while keeping its cached rows.
 * @param state - state after the menu closed or the repository switched.
 * @returns the cancelled state and abort effect, or null when no list loads.
 */
export function cancelScmListsRound(
  state: PanelState,
): { readonly state: PanelState; readonly effect: CancelScmListsEffect } | null {
  if (!scmListsLoading(state.scmLists.lists)) return null
  const requestId = state.scmLists.requestId
  return {
    state: {
      ...state,
      scmLists: {
        lists: cancelScmListsLoading(state.scmLists.lists),
        requestId: requestId + 1,
      },
    },
    effect: { type: 'cancel-scm-lists', requestId },
  }
}

type ScmListsEvent = Extract<PanelEvent, { type: `scmLists/${string}` }>

/**
 * Apply one Source Control menu lazy-list event.
 */
export function transitionScmLists(state: PanelState, event: ScmListsEvent): TransitionResult {
  switch (event.type) {
    case 'scmLists/load-started': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.repoId !== event.repoId ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          scmLists: {
            lists: scmListsReducer(state.scmLists.lists, { type: 'start' }),
            requestId: state.scmLists.requestId + 1,
          },
        },
        effects: [],
      }
    }
    case 'scmLists/reload-requested': {
      return { state, effects: [readScmListsEffect(state, 'reload')] }
    }
    case 'scmLists/branches-loaded': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'loaded',
        key: 'branches',
        items: event.branches,
      })
      lists = scmListsReducer(lists, {
        type: 'loaded',
        key: 'remoteBranches',
        items: event.remoteBranches,
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/branches-failed': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'failed',
        key: 'branches',
        failure: event.failure,
      })
      lists = scmListsReducer(lists, {
        type: 'failed',
        key: 'remoteBranches',
        failure: event.failure,
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/branches-finished': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = scmListsReducer(state.scmLists.lists, {
        type: 'cancelled',
        key: 'branches',
      })
      lists = scmListsReducer(lists, {
        type: 'cancelled',
        key: 'remoteBranches',
      })
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/loaded': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'tags', items: event.items })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'stashes', items: event.items })
      } else {
        lists = scmListsReducer(lists, { type: 'loaded', key: 'remotes', items: event.items })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/failed': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'tags',
          failure: event.failure,
        })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'stashes',
          failure: event.failure,
        })
      } else {
        lists = scmListsReducer(lists, {
          type: 'failed',
          key: 'remotes',
          failure: event.failure,
        })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
    case 'scmLists/finished': {
      if (!matchesScmListsRound(state, event)) return { state, effects: [] }
      let lists = state.scmLists.lists
      if (event.key === 'tags') {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'tags' })
      } else if (event.key === 'stashes') {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'stashes' })
      } else {
        lists = scmListsReducer(lists, { type: 'cancelled', key: 'remotes' })
      }
      return {
        state: { ...state, scmLists: { ...state.scmLists, lists } },
        effects: [],
      }
    }
  }
}
