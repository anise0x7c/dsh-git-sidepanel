/**
 * The panel's external store: one state tree, listeners and synchronous
 * dispatch. The public surface is only getState, subscribe and dispatch.
 */

import type { PanelEffect, PanelEvent, PanelState, TransitionResult } from './panel-model.ts'
import { INITIAL_PANEL_STATE, transitionPanel } from './panel-model.ts'

/** Store the panel hooks and React binding read from. */
export interface PanelStore {
  /** Current immutable state. */
  getState(): PanelState
  /**
   * Subscribe to state changes.
   * @param listener - called after every committed transition.
   * @returns unsubscribe.
   */
  subscribe(listener: () => void): () => void
  /**
   * Apply one event synchronously.
   * @param event - event to transition on.
   * @returns the transition result, including any effects it asked for.
   */
  dispatch(event: PanelEvent): TransitionResult
}

/** Options of {@link createPanelStore}. */
export interface CreatePanelStoreOptions {
  /** Initial state; defaults to the empty panel. */
  readonly initialState?: PanelState
  /** Called synchronously with the state after a committed transition. */
  readonly onState?: (state: PanelState) => void
  /** Called synchronously after a committed transition with its effects. */
  readonly onEffects?: (effects: readonly PanelEffect[]) => void
}

/**
 * Create one panel store.
 * @param options - initial state and transition observers.
 * @returns the store.
 */
export function createPanelStore(options: CreatePanelStoreOptions = {}): PanelStore {
  let state = options.initialState ?? INITIAL_PANEL_STATE
  const listeners = new Set<() => void>()
  const onState = options.onState
  const onEffects = options.onEffects
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispatch(event) {
      const result = transitionPanel(state, event)
      if (result.state !== state) {
        state = result.state
        onState?.(state)
        for (const listener of [...listeners]) listener()
      }
      if (result.effects.length > 0) onEffects?.(result.effects)
      return result
    },
  }
}
