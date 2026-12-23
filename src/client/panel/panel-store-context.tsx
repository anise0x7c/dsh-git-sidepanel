/**
 * React binding for the panel store: one stable Provider carrying only the
 * store, plus narrow selector and dispatch hooks for the mounted views.
 */

import * as React from 'react'
import { createContext, useCallback, useContext } from 'react'
import { usePanelSelector as useStoreSelector } from './hooks/usePanelStore.ts'
import type { PanelEvent, PanelState, TransitionResult } from './panel-model.ts'
import type { PanelStore } from './panel-store.ts'

const PanelStoreContext = createContext<PanelStore | null>(null)

/** Props of the panel store provider. */
export interface PanelStoreProviderProps {
  /** Stable panel store shared by the panel's views. */
  readonly store: PanelStore
  readonly children: React.ReactNode
}

/**
 * Provide the panel store to the views below one panel root.
 * @param props - store and view subtree.
 * @returns the provider element.
 */
export function PanelStoreProvider({
  store,
  children,
}: PanelStoreProviderProps): React.ReactElement {
  return <PanelStoreContext.Provider value={store}>{children}</PanelStoreContext.Provider>
}

/**
 * Read the store of the enclosing panel.
 * @returns the provided panel store.
 */
export function usePanelStoreContext(): PanelStore {
  const store = useContext(PanelStoreContext)
  if (store === null) throw new Error('panel views must render inside PanelStoreProvider')
  return store
}

/**
 * Subscribe one view to a slice or primitive of the panel state.
 * @param selector - stable selector returning an existing slice or primitive.
 * @returns the selected value.
 */
export function usePanelSelector<Slice>(selector: (state: PanelState) => Slice): Slice {
  return useStoreSelector(usePanelStoreContext(), selector)
}

/**
 * Return the enclosing panel's event dispatcher.
 * @returns stable dispatcher for panel model events.
 */
export function usePanelDispatch(): (event: PanelEvent) => TransitionResult {
  const store = usePanelStoreContext()
  return useCallback((event: PanelEvent) => store.dispatch(event), [store])
}
