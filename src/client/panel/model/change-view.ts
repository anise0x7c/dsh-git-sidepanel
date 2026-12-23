/**
 * Change-group folder collapse transitions.
 */

import { NO_COLLAPSED_FOLDERS, toggleCollapsedFolder } from '../change-view.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import type { PanelState } from './state.ts'

type ChangeViewEvent = Extract<PanelEvent, { type: `changeView/${string}` }>

/**
 * Apply one change-view folder event.
 */
export function transitionChangeView(state: PanelState, event: ChangeViewEvent): TransitionResult {
  switch (event.type) {
    case 'changeView/folder-toggled': {
      const collapsedFolders = toggleCollapsedFolder(
        state.changeView.collapsedFolders,
        event.mode,
        event.path,
      )
      return {
        state: { ...state, changeView: { collapsedFolders } },
        effects: [],
      }
    }
    case 'changeView/folders-reset': {
      if (state.changeView.collapsedFolders === NO_COLLAPSED_FOLDERS) {
        return { state, effects: [] }
      }
      return {
        state: { ...state, changeView: { collapsedFolders: NO_COLLAPSED_FOLDERS } },
        effects: [],
      }
    }
  }
}
