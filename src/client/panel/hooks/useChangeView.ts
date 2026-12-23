/**
 * Change-group view state: the file view and display order the Workspace menu
 * selects, plus the folders each group's tree hides. The view and the order come
 * from the plugin's profile record and are written back whenever the user
 * switches, so a refresh, a collapsed section, the details card, closing the tab
 * and a page reload all keep them; a profile that cannot take a write keeps the
 * choice for the mounted panel only. The folder expansion state lives with the
 * mounted panel.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeSort, ChangeView } from '../../types/domain.ts'
import type { ChangeGroupMode } from '../change-groups.ts'
import type { ChangePreference, ChangePreferenceSource } from '../change-preference.ts'
import type { CollapsedFolders } from '../change-view.ts'
import { selectCollapsedFolders } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Fields one choice can carry. */
const FIELDS = ['view', 'sort'] as const

/** Change-group view state and its handlers. */
export interface ChangeViewState {
  /** File view every group renders. */
  readonly view: ChangeView
  /** Display order every group renders. */
  readonly sort: ChangeSort
  /** Folders each group's tree hides. */
  readonly collapsedFolders: CollapsedFolders
  /** Switch every group to one file view. */
  readonly setView: (view: ChangeView) => void
  /** Switch every group to one display order. */
  readonly setSort: (sort: ChangeSort) => void
  /** Collapse or expand one folder of one group. */
  readonly toggleFolder: (mode: ChangeGroupMode, path: string) => void
  /** Expand every folder again, as a repository switch starts a new list. */
  readonly resetFolders: () => void
}

/**
 * Own the change groups' file view, display order and their folder expansion
 * state.
 * @param preference - profile record the plugin's panels share.
 * @param store - panel store holding the collapsed folders.
 * @returns the view and order in effect, the per-group collapsed folders and
 * their setters.
 */
export function useChangeView(
  preference: ChangePreferenceSource,
  store: PanelStore,
): ChangeViewState {
  const [choice, setChoice] = useState<ChangePreference>(() => preference.getSnapshot().preference)
  const collapsedFolders = usePanelSelector(store, selectCollapsedFolders)
  // A choice the profile has not taken yet stays with the mounted panel, so a
  // refused write is not undone by the record the panel keeps reading.
  const unsaved = useRef<Partial<ChangePreference>>({})

  useEffect(() => {
    const adopt = (): void => {
      const saved = preference.getSnapshot().preference
      setChoice({
        view: unsaved.current.view ?? saved.view,
        sort: unsaved.current.sort ?? saved.sort,
      })
    }
    // The record may have changed between the first render and this effect.
    adopt()
    return preference.subscribe(adopt)
  }, [preference])

  const remember = useCallback(
    (change: Partial<ChangePreference>): void => {
      unsaved.current = { ...unsaved.current, ...change }
      setChoice((current) => ({ ...current, ...change }))
      void preference.write(change).then(
        (accepted) => {
          const settled = { ...unsaved.current }
          for (const field of FIELDS) {
            if (change[field] !== undefined && settled[field] === change[field])
              delete settled[field]
          }
          unsaved.current = settled
          if (!accepted)
            console.warn('[git-sidepanel] the profile refused the chosen change view or order')
        },
        (error) => {
          console.warn(
            '[git-sidepanel] the chosen change view or order could not be remembered',
            error,
          )
        },
      )
    },
    [preference],
  )

  const setView = useCallback(
    (next: ChangeView): void => {
      remember({ view: next })
    },
    [remember],
  )
  const setSort = useCallback(
    (next: ChangeSort): void => {
      remember({ sort: next })
    },
    [remember],
  )
  const toggleFolder = useCallback(
    (mode: ChangeGroupMode, path: string): void => {
      store.dispatch({ type: 'changeView/folder-toggled', mode, path })
    },
    [store],
  )
  const resetFolders = useCallback((): void => {
    store.dispatch({ type: 'changeView/folders-reset' })
  }, [store])
  return {
    view: choice.view,
    sort: choice.sort,
    collapsedFolders,
    setView,
    setSort,
    toggleFolder,
    resetFolders,
  }
}
