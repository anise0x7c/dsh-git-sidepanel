/**
 * Panel layout state: which sections are open, the split ratio and the graph
 * pane ref, plus the pure fold rule the split reads and the pure scroll-to-page
 * rule the root binds to the graph pane. No requests happen here.
 */

import type { Dispatch, RefObject, SetStateAction, UIEvent } from 'react'
import { useCallback, useRef, useState } from 'react'
import type { ChangeGroupMode } from '../change-groups.ts'
import { isNearEnd } from '../scroll.ts'
import { allSectionsCollapsed, DEFAULT_SPLIT_RATIO } from '../split.ts'
import type { PanelViewsState, UsePanelViewsOptions } from './usePanelViews.ts'
import { usePanelViews } from './usePanelViews.ts'

/** Sections open when the panel mounts; every change group and the graph start open. */
const INITIAL_OPEN_SECTIONS: Readonly<Record<string, boolean>> = {
  repositories: true,
  workspace: true,
  merge: true,
  staged: true,
  changes: true,
  graph: true,
}

/** Folded state of the split panes for one set of open sections. */
export interface PanelFoldState {
  /** Whether the Workspace section itself is collapsed. */
  readonly workspaceCollapsed: boolean
  /** Whether every nested change group the workspace renders is collapsed. */
  readonly groupsCollapsed: boolean
  /** Whether the commit graph section is collapsed. */
  readonly graphCollapsed: boolean
  /** Whether the workspace body folds to its remaining headers. */
  readonly workspaceRetainBody: boolean
  /** Whether a group body folds to its remaining headers. */
  readonly groupRetainBody: boolean
}

/** Section visibility and split state owned by one panel. */
export interface PanelLayoutState {
  /** Open state per section id; a missing id counts as closed. */
  readonly openSections: Record<string, boolean>
  /** Share of the split height given to the workspace pane. */
  readonly splitRatio: number
  /** Replace or update the split ratio; the split view clamps it. */
  readonly setSplitRatio: Dispatch<SetStateAction<number>>
  /** Lower pane the history reads into, used to reset its scroll position. */
  readonly graphPane: RefObject<HTMLDivElement | null>
  /** Collapse or expand one section by id. */
  readonly toggleSection: (id: string) => void
  /** Visibility of the three fixed-order partitions. */
  readonly views: PanelViewsState['views']
  /** Switch one partition's visibility and remember the choice. */
  readonly toggleView: PanelViewsState['toggleView']
}

/**
 * Whether each pane folds to its headers and whether its closing rows outlive
 * its bodies while the exit animation runs. A pane folds away only when the
 * other pane is not already holding the split.
 * @param openSections - open state per section id.
 * @param changeGroups - ids of the change groups the workspace renders, in
 *   display order, as {@link visibleChangeGroups} returns them.
 * @returns folded and body-retaining state of both panes.
 */
export function panelFoldState(
  openSections: Readonly<Record<string, boolean>>,
  changeGroups: readonly ChangeGroupMode[],
): PanelFoldState {
  const workspaceCollapsed = openSections.workspace !== true
  const groupsCollapsed = allSectionsCollapsed(changeGroups, openSections)
  const graphCollapsed = openSections.graph !== true
  // The workspace body folds to the Workspace header alone when that section
  // closes, and to the Workspace plus group headers when every group closes.
  return {
    workspaceCollapsed,
    groupsCollapsed,
    graphCollapsed,
    workspaceRetainBody: workspaceCollapsed && !graphCollapsed,
    groupRetainBody: groupsCollapsed && !graphCollapsed && !workspaceCollapsed,
  }
}

/**
 * Append the next page of earlier commits when the graph pane reaches its end.
 * The loader ignores a request while a page is already on its way.
 * @param event - scroll event of the graph pane.
 * @param loadMore - append the next page of earlier commits.
 */
export function pageGraphOnScroll(
  event: UIEvent<HTMLDivElement>,
  loadMore: () => Promise<void>,
): void {
  if (!isNearEnd(event.currentTarget)) return
  void loadMore()
}

/**
 * Own the panel's section visibility, split ratio and graph pane ref.
 * @param options - profile view preference source, toast delivery and locale.
 * @returns layout state and its handlers.
 */
export function usePanelLayout(options: UsePanelViewsOptions): PanelLayoutState {
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => ({
    ...INITIAL_OPEN_SECTIONS,
  }))
  const { views, toggleView } = usePanelViews(options)
  // The split outlives the commit-details view so returning restores the ratio.
  const [splitRatio, setSplitRatio] = useState(DEFAULT_SPLIT_RATIO)
  const graphPane = useRef<HTMLDivElement | null>(null)
  const toggleSection = useCallback((id: string): void => {
    setOpenSections((current) => ({ ...current, [id]: current[id] !== true }))
  }, [])
  return { openSections, splitRatio, setSplitRatio, graphPane, toggleSection, views, toggleView }
}
