/**
 * Pure rules for the resizable workspace/history split: the allowed ratio
 * range, pointer-to-ratio mapping, keyboard steps, folded-pane geometry and
 * which panels fold. No React and no DOM.
 */

/** Default share of the split height given to the workspace pane. */
export const DEFAULT_SPLIT_RATIO = 0.5

/** Smallest share either pane may take, so both stay usable. */
export const MIN_SPLIT_RATIO = 0.2

/** Largest share the workspace pane may take. */
export const MAX_SPLIT_RATIO = 0.8

/** Ratio change for one arrow-key press. */
export const SPLIT_STEP = 0.05

/** Height of one section header; must match the section stylesheet. */
export const SECTION_HEADER_HEIGHT = 22

/** Vertical padding of one pane-level section; nested sections add none.
 * Must match the section stylesheet. */
export const SECTION_PADDING = 6

/** Height of one collapsed pane-level section, including its vertical padding. */
export const COLLAPSED_SECTION_HEIGHT = SECTION_HEADER_HEIGHT + 2 * SECTION_PADDING

/**
 * Clamp one ratio to the usable range.
 * @param ratio - requested share of the workspace pane.
 * @returns a finite ratio between the minimum and the maximum.
 */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio))
}

/**
 * Translate a pointer drag into a clamped split ratio.
 * @param startRatio - ratio held when the drag began.
 * @param startY - client Y where the drag began.
 * @param clientY - current client Y.
 * @param height - split container height.
 * @returns the requested ratio, or the starting ratio when the container has no height.
 */
export function dragSplitRatio(
  startRatio: number,
  startY: number,
  clientY: number,
  height: number,
): number {
  if (
    !Number.isFinite(startY) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    return clampSplitRatio(startRatio)
  }
  return clampSplitRatio(startRatio + (clientY - startY) / height)
}

/** Inline flex sizing of one split pane. */
export interface PaneSizing {
  /** `flex` shorthand that sizes the pane in the split. */
  readonly flex: string
}

/** How the two panes are sized and whether the divider can move the split. */
export interface SplitSizing {
  /** Inline style of the workspace pane. */
  readonly workspace: PaneSizing
  /** Inline style of the graph pane. */
  readonly graph: PaneSizing
  /** Whether the divider is operable; it is always rendered. */
  readonly dividerEnabled: boolean
  /** Whether the workspace pane keeps only headers instead of its share. */
  readonly workspaceFolded: boolean
}

/** Inputs of the split geometry. */
export interface SplitSizingOptions {
  /** Requested share of the workspace pane. */
  readonly ratio: number
  /** Whether the Workspace section itself is collapsed. */
  readonly workspaceCollapsed: boolean
  /** Whether the commit graph section is collapsed. */
  readonly graphCollapsed: boolean
}

/** Folded state of the split panes for one set of open sections. */
export interface PanelFoldState {
  /** Whether the Workspace section itself is collapsed. */
  readonly workspaceCollapsed: boolean
  /** Whether the commit graph section is collapsed. */
  readonly graphCollapsed: boolean
  /** Whether the workspace body folds to its remaining headers. */
  readonly workspaceRetainBody: boolean
}

/**
 * Whether each pane folds. Only the Workspace section and the commit graph
 * section fold their own pane; collapsing nested change groups leaves the
 * split, the commit boxes and the repository blocks in place.
 * @param openSections - open state per section id.
 * @returns folded and body-retaining state of both panes.
 */
export function panelFoldState(openSections: Readonly<Record<string, boolean>>): PanelFoldState {
  const workspaceCollapsed = openSections.workspace !== true
  const graphCollapsed = openSections.graph !== true
  return {
    workspaceCollapsed,
    graphCollapsed,
    workspaceRetainBody: workspaceCollapsed && !graphCollapsed,
  }
}

/**
 * Size the two panes. A pane whose own section is collapsed keeps only its
 * header; the other pane takes the room and the divider is inert. Collapsing
 * nested change groups never resizes the split. Both sizes stay expressible as
 * animatable flex longhands: an expanding pane keeps the ratio as its basis and
 * gives up its grow factor, so the stylesheet can transition the fold instead
 * of jumping.
 * @param options - split ratio and which panes are collapsed.
 * @returns inline sizing of both panes and whether the divider is operable.
 */
export function splitSizing(options: SplitSizingOptions): SplitSizing {
  const ratio = clampSplitRatio(options.ratio)
  const percent = `${Math.round(ratio * 1000) / 10}%`
  if (options.graphCollapsed) {
    // The graph rests last in the split, so when it keeps only its header the
    // workspace pane takes every remaining pixel whether or not it is folded
    // itself; that keeps the graph header at the panel's bottom edge either
    // way. The basis stays the ratio so expanding animates from the same split.
    return {
      workspace: { flex: `1 1 ${percent}` },
      graph: { flex: `0 0 ${COLLAPSED_SECTION_HEIGHT}px` },
      dividerEnabled: false,
      workspaceFolded: options.workspaceCollapsed,
    }
  }
  if (options.workspaceCollapsed) {
    return {
      workspace: { flex: `0 0 ${COLLAPSED_SECTION_HEIGHT}px` },
      graph: { flex: '1 1 0px' },
      dividerEnabled: false,
      workspaceFolded: true,
    }
  }
  return {
    workspace: { flex: `0 0 ${percent}` },
    graph: { flex: '1 1 0px' },
    dividerEnabled: true,
    workspaceFolded: false,
  }
}

/**
 * Apply a keyboard gesture to the split ratio.
 * @param ratio - current share of the workspace pane.
 * @param key - `KeyboardEvent.key`.
 * @returns the next ratio, or null when the key is not a resize gesture.
 */
export function adjustSplitRatio(ratio: number, key: string): number | null {
  if (key === 'ArrowUp') return clampSplitRatio(ratio - SPLIT_STEP)
  if (key === 'ArrowDown') return clampSplitRatio(ratio + SPLIT_STEP)
  if (key === 'PageUp') return clampSplitRatio(ratio - SPLIT_STEP * 2)
  if (key === 'PageDown') return clampSplitRatio(ratio + SPLIT_STEP * 2)
  if (key === 'Home') return MIN_SPLIT_RATIO
  if (key === 'End') return MAX_SPLIT_RATIO
  return null
}
