/**
 * Change-group view state: the file view and display order the Workspace menu
 * selects, plus the folders each group's tree hides. The view and the order are
 * read from the remembered choices when the panel mounts and written back
 * whenever the user switches, so a refresh, a collapsed section, the details
 * card, closing the tab and a page reload all keep them; the folder expansion
 * state lives with the mounted panel.
 */

import { useCallback, useState } from 'react'
import type { ChangeSort, ChangeView } from '../../types/domain.ts'
import type { ChangeGroupMode } from '../change-groups.ts'
import type { CollapsedFolders } from '../change-view.ts'
import { NO_COLLAPSED_FOLDERS, toggleCollapsedFolder } from '../change-view.ts'
import {
  readChangeSort,
  readChangeView,
  writeChangeSort,
  writeChangeView,
} from '../view-preference.ts'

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
}

/**
 * Own the change groups' file view, display order and their folder expansion
 * state.
 * @returns the view and order in effect, the per-group collapsed folders and
 * their setters.
 */
export function useChangeView(): ChangeViewState {
  const [view, setViewState] = useState<ChangeView>(readChangeView)
  const [sort, setSortState] = useState<ChangeSort>(readChangeSort)
  const [collapsedFolders, setCollapsedFolders] = useState<CollapsedFolders>(NO_COLLAPSED_FOLDERS)
  // Choosing a view or an order remembers it before rendering, so a panel closed
  // right after the click reopens with the same choice.
  const setView = useCallback((next: ChangeView): void => {
    writeChangeView(next)
    setViewState(next)
  }, [])
  const setSort = useCallback((next: ChangeSort): void => {
    writeChangeSort(next)
    setSortState(next)
  }, [])
  const toggleFolder = useCallback((mode: ChangeGroupMode, path: string): void => {
    setCollapsedFolders((current) => toggleCollapsedFolder(current, mode, path))
  }, [])
  return { view, sort, collapsedFolders, setView, setSort, toggleFolder }
}
