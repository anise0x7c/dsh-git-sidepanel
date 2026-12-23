/**
 * Shared pure helpers used by more than one slice transition module.
 */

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

/** Set the selected repository's draft text. */
export function setDraftText(state: PanelState, text: string): PanelState {
  const key = state.repository.key
  if (key === null) return state
  if ((state.changes.drafts[key] ?? '') === text) return state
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
