/**
 * Panel layout state: which sections are open, the split ratio and the graph
 * pane ref, plus the pure fold rule the split reads and the pure scroll-to-page
 * rule the root binds to the graph pane. No requests happen here.
 */

import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useCallback, useRef, useState } from 'react'
import { DEFAULT_SPLIT_RATIO } from '../split.ts'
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
    setOpenSections((current) => ({
      ...current,
      [id]: current[id] === undefined ? false : current[id] !== true,
    }))
  }, [])
  return { openSections, splitRatio, setSplitRatio, graphPane, toggleSection, views, toggleView }
}
