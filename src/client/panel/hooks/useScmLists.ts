/**
 * The Source Control menu's five lazy lists.
 *
 * The lists live in the panel store's `scmLists` slice and the model starts and
 * cancels read rounds from the menu open edge and repository identity; this
 * hook only binds the slice and sends the reload intent into the same loop.
 */

import { useCallback } from 'react'
import { selectScmLists } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import type { ScmMenuData } from '../scm-lists.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Inputs of {@link useScmLists}. */
export interface UseScmListsOptions {
  /** Panel store holding the lazy lists. */
  readonly store: PanelStore
}

/** The menu's lists and the read round behind them. */
export interface ScmListsState {
  /** Lazy lists, loading flags and failures per submenu. */
  readonly lists: ScmMenuData
  /** Re-read every list; failed submenus offer this through their note. */
  readonly reload: () => void
}

/**
 * Bind the Source Control menu's lazy lists.
 * @param options - hook inputs.
 * @returns the lists and their re-read.
 */
export function useScmLists(options: UseScmListsOptions): ScmListsState {
  const { store } = options
  const lists = usePanelSelector(store, selectScmLists).lists
  const reload = useCallback((): void => {
    store.dispatch({ type: 'scmLists/reload-requested' })
  }, [store])
  return { lists, reload }
}
