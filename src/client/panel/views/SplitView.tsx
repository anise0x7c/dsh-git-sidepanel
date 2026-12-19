/**
 * Two vertically stacked, independently scrolling panes with a draggable
 * divider. The surrounding panel owns the ratio, so opening commit details and
 * returning keeps the user's chosen split. A workspace pane whose section is
 * collapsed, or whose nested groups are all collapsed, keeps only its headers
 * instead of a share of the split; the graph pane folds the same way. The other
 * pane takes the rest and the divider stays visible but inert because there is
 * no split left to move.
 */

import * as React from 'react'
import { useRef, useState } from 'react'
import chrome from '../../styles/chrome.module.css'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import {
  adjustSplitRatio,
  clampSplitRatio,
  dragSplitRatio,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  splitSizing,
} from '../split.ts'

/** Props of the resizable two-pane view. */
export interface SplitViewProps {
  /** Share of the split height given to the workspace pane. */
  readonly ratio: number
  /** Receives a clamped ratio while dragging or using the keyboard. */
  readonly onRatioChange: (ratio: number) => void
  /** Accessible name of the divider. */
  readonly label: string
  /** Divider tooltip. */
  readonly hint: string
  /** Number of nested group headers the workspace pane renders. */
  readonly groupSections: number
  /** Whether every nested change group is collapsed, so the workspace keeps its headers. */
  readonly groupsCollapsed: boolean
  /** Whether the Workspace section itself is collapsed, so its pane keeps only its header. */
  readonly workspaceCollapsed: boolean
  /** Whether the commit graph section is collapsed, so its pane keeps its header. */
  readonly graphCollapsed: boolean
  /** Whether the Workspace partition is shown. */
  readonly workspaceVisible?: boolean
  /** Whether the Commit graph partition is shown. */
  readonly graphVisible?: boolean
  /** Upper pane: the Workspace section. */
  readonly workspace: React.ReactNode
  /** Lower pane: the commit graph. */
  readonly graph: React.ReactNode
  /** Scroll handler of the graph pane; the panel pages history from it. */
  readonly onGraphScroll?: (event: React.UIEvent<HTMLDivElement>) => void
  /** Ref of the graph pane, used to return it to the newest commits. */
  readonly graphRef?: React.RefObject<HTMLDivElement | null>
}

/** Pointer position and ratio captured when a drag begins. */
interface DragStart {
  /** Client Y where the drag began. */
  readonly y: number
  /** Ratio that was in effect when the drag began. */
  readonly ratio: number
}

/**
 * Render the two scroll panes and their resize divider.
 * @param props - pane content, ratio and divider copy.
 * @returns the split container.
 */
export function SplitView(props: SplitViewProps): React.ReactElement {
  const [dragging, setDragging] = useState(false)
  const dragStart = useRef<DragStart | null>(null)
  const ratio = clampSplitRatio(props.ratio)
  const showWorkspace = props.workspaceVisible !== false
  const showGraph = props.graphVisible !== false
  const bothVisible = showWorkspace && showGraph
  // A folded pane keeps only its headers, so the other pane takes the room and
  // there is no split left to drag. The divider still renders so the panes keep
  // their frame.
  const sizing = splitSizing({
    ratio,
    workspaceCollapsed: props.workspaceCollapsed === true,
    groupsCollapsed: props.groupsCollapsed === true,
    groupSections: props.groupSections,
    graphCollapsed: props.graphCollapsed === true,
  })
  const dividerEnabled = sizing.dividerEnabled

  const beginDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dividerEnabled) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = { y: event.clientY, ratio }
    setDragging(true)
  }

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const start = dragStart.current
    const container = event.currentTarget.parentElement
    if (start === null || container === null) return
    const { height } = container.getBoundingClientRect()
    props.onRatioChange(dragSplitRatio(start.ratio, start.y, event.clientY, height))
  }

  const endDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (dragStart.current === null) return
    dragStart.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDragging(false)
  }

  const handleKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!dividerEnabled) return
    const next = adjustSplitRatio(ratio, event.key)
    if (next === null) return
    event.preventDefault()
    props.onRatioChange(next)
  }

  return (
    <div className={chrome.split} data-resizing={dragging === true ? 'true' : undefined}>
      <div
        className={cx(
          foundation.scroll,
          chrome.pane,
          chrome.paneTop,
          showWorkspace ? undefined : chrome.viewHidden,
        )}
        data-collapsed={sizing.workspaceFolded ? 'true' : undefined}
        style={bothVisible ? sizing.workspace : showWorkspace ? { flex: '1 1 0px' } : undefined}
        {...(showWorkspace ? {} : { 'aria-hidden': 'true' })}
        {...(showWorkspace ? {} : { 'data-view-hidden': 'true' })}
      >
        {props.workspace}
      </div>
      {bothVisible ? (
        // biome-ignore lint/a11y/useSemanticElements: retain the existing focusable divider and its ARIA values.
        <div
          className={chrome.splitter}
          role='separator'
          aria-orientation='horizontal'
          aria-label={props.label}
          aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
          aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
          aria-valuenow={Math.round(ratio * 100)}
          {...(dividerEnabled
            ? {
                'data-dragging': dragging === true ? 'true' : undefined,
                tabIndex: 0,
                title: props.hint,
                onPointerDown: beginDrag,
                onPointerMove: moveDrag,
                onPointerUp: endDrag,
                onPointerCancel: endDrag,
                onKeyDown: handleKey,
              }
            : {
                'aria-disabled': 'true',
                'data-disabled': 'true',
                tabIndex: -1,
              })}
        >
          <span className={chrome.splitterLine} />
        </div>
      ) : null}
      <div
        className={cx(
          foundation.scroll,
          chrome.pane,
          chrome.paneBottom,
          showGraph ? undefined : chrome.viewHidden,
        )}
        data-collapsed={props.graphCollapsed === true ? 'true' : undefined}
        style={bothVisible ? sizing.graph : showGraph ? { flex: '1 1 0px' } : undefined}
        ref={props.graphRef}
        onScroll={props.onGraphScroll}
        {...(showGraph ? {} : { 'aria-hidden': 'true' })}
        {...(showGraph ? {} : { 'data-view-hidden': 'true' })}
      >
        {props.graph}
      </div>
    </div>
  )
}
