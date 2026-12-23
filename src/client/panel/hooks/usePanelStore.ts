/**
 * React binding for the panel store: one selector subscription through
 * useSyncExternalStore. Selectors must return an existing slice or a primitive.
 */

import { useSyncExternalStore } from 'react'
import type { PanelState } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'

/**
 * Subscribe one component to a slice of the panel state.
 * @param store - panel store.
 * @param selector - stable selector returning an existing slice or primitive.
 * @returns the selected value.
 */
export function usePanelSelector<Slice>(
  store: PanelStore,
  selector: (state: PanelState) => Slice,
): Slice {
  const getSnapshot = (): Slice => selector(store.getState())
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot)
}
