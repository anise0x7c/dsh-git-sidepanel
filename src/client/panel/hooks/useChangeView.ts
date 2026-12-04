/**
 * Change-group view state: the file view the Workspace menu selects and the
 * folders each group's tree hides. The view is read from the remembered choice
 * when the panel mounts and written back whenever the user switches, so a
 * refresh, a collapsed section, the details card, closing the tab and a page
 * reload all keep it; the folder expansion state lives with the mounted panel.
 */

import { useCallback, useState } from 'react'
import type { ChangeView } from '../../types/domain.ts'
import type { ChangeGroupMode } from '../change-groups.ts'
import type { CollapsedFolders } from '../change-view.ts'
import { NO_COLLAPSED_FOLDERS, toggleCollapsedFolder } from '../change-view.ts'
import { readChangeView, writeChangeView } from '../view-preference.ts'

/** Change-group view state and its handlers. */
export interface ChangeViewState {
  /** File view every group renders. */
  readonly view: ChangeView
  /** Folders each group's tree hides. */
  readonly collapsedFolders: CollapsedFolders
  /** Switch every group to one file view. */
  readonly setView: (view: ChangeView) => void
  /** Collapse or expand one folder of one group. */
  readonly toggleFolder: (mode: ChangeGroupMode, path: string) => void
}

/**
 * Own the change groups' file view and their folder expansion state.
 * @returns the view in effect, the per-group collapsed folders and their setters.
 */
export function useChangeView(): ChangeViewState {
  const [view, setViewState] = useState<ChangeView>(readChangeView)
  const [collapsedFolders, setCollapsedFolders] = useState<CollapsedFolders>(NO_COLLAPSED_FOLDERS)
  // Choosing a view remembers it before rendering, so a panel closed right after
  // the click reopens with the same choice.
  const setView = useCallback((next: ChangeView): void => {
    writeChangeView(next)
    setViewState(next)
  }, [])
  const toggleFolder = useCallback((mode: ChangeGroupMode, path: string): void => {
    setCollapsedFolders((current) => toggleCollapsedFolder(current, mode, path))
  }, [])
  return { view, collapsedFolders, setView, toggleFolder }
}
