/**
 * Vertical indentation guide lines for one indented section. While the mouse
 * is inside a reveal group, every row renders all of its ancestor columns,
 * forming continuous vertical lines; the deepest column of the row under the
 * pointer marks the current nesting level, and only that column's own scope
 * takes the stronger highlight.
 */

import * as React from 'react'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import { guideHighlight } from './indent.ts'

/** Hover state shared by every row of one indented section. */
interface IndentGuideState {
  /** Whether this section or its reveal group currently shows the guides. */
  readonly active: boolean
  /** Column of the row under the pointer's current nesting level, if it has a line. */
  readonly current: number | null
  /** Owner of the current column's guide line, if it has a line. */
  readonly currentScope: string | null
  /** Mark one row's current level while the pointer is over that row. */
  readonly enterRow: (current: number | null, scope: string | null) => void
  /** Clear the hovered row's current level. */
  readonly leaveRow: () => void
}

const IndentGuidesContext = React.createContext<IndentGuideState>({
  active: false,
  current: null,
  currentScope: null,
  enterRow: () => {},
  leaveRow: () => {},
})

/** Whether the pointer is inside an enclosing reveal group. */
const IndentGuideRevealContext = React.createContext(false)

/**
 * Track whether the mouse pointer is inside one container.
 * @param containerRef - container whose pointer hover is observed.
 * @param onLeave - called when the mouse pointer leaves the container.
 * @returns true while the mouse pointer is inside the container.
 */
function useMouseInside(
  containerRef: React.RefObject<HTMLElement | null>,
  onLeave?: () => void,
): boolean {
  const [inside, setInside] = React.useState(false)
  React.useEffect(() => {
    const container = containerRef.current
    if (container === null) return undefined
    const onPointerEnter = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse') setInside(true)
    }
    const onPointerLeave = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') return
      setInside(false)
      onLeave?.()
    }
    container.addEventListener('pointerenter', onPointerEnter)
    container.addEventListener('pointerleave', onPointerLeave)
    return () => {
      container.removeEventListener('pointerenter', onPointerEnter)
      container.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [containerRef, onLeave])
  return inside
}

/** Props of one guide reveal group shared by several sections. */
export interface IndentGuidesGroupProviderProps {
  /** Sections whose guides reveal together while the pointer is inside them. */
  readonly children?: React.ReactNode
  /** Group container whose pointer hover reveals every guide inside it. */
  readonly containerRef: React.RefObject<HTMLElement | null>
}

/**
 * Provide the group-wide reveal state shared by nested section providers.
 * @param props - group container and the sections that share its reveal.
 * @returns the group reveal provider element.
 */
export function IndentGuidesGroupProvider(
  props: IndentGuidesGroupProviderProps,
): React.ReactElement {
  const reveal = useMouseInside(props.containerRef)
  return (
    <IndentGuideRevealContext.Provider value={reveal}>
      {props.children}
    </IndentGuideRevealContext.Provider>
  )
}

/** Props of one indented section's guide state provider. */
export interface IndentGuidesProviderProps {
  /** Rows and headers that share one hovered section state. */
  readonly children?: React.ReactNode
  /** Section container whose pointer hover reveals every guide inside it. */
  readonly containerRef: React.RefObject<HTMLElement | null>
}

/**
 * Provide one hovered guide state to an indented section.
 * @param props - section container and the rows and headers that share the state.
 * @returns the context provider element.
 */
export function IndentGuidesProvider(props: IndentGuidesProviderProps): React.ReactElement {
  const reveal = React.useContext(IndentGuideRevealContext)
  const [current, setCurrent] = React.useState<number | null>(null)
  const [currentScope, setCurrentScope] = React.useState<string | null>(null)
  const enterRow = React.useCallback((column: number | null, scope: string | null) => {
    setCurrent(column)
    setCurrentScope(scope)
  }, [])
  const leaveRow = React.useCallback(() => {
    setCurrent(null)
    setCurrentScope(null)
  }, [])
  const localActive = useMouseInside(props.containerRef, leaveRow)
  const active = localActive || reveal
  const state = React.useMemo<IndentGuideState>(
    () => ({
      active,
      current,
      currentScope,
      enterRow,
      leaveRow,
    }),
    [active, current, currentScope, enterRow, leaveRow],
  )
  return <IndentGuidesContext.Provider value={state}>{props.children}</IndentGuidesContext.Provider>
}

/** Pointer handlers that publish one row's current level while hovered. */
export interface IndentGuideHoverHandlers {
  /** Mark this row's current level when the mouse enters. */
  readonly onPointerEnter: React.PointerEventHandler<HTMLElement>
  /** Clear the current level when the mouse leaves. */
  readonly onPointerLeave: React.PointerEventHandler<HTMLElement>
}

/**
 * Bind one row's current level to the section's hovered guide state.
 * @param columns - ancestor guide columns rendered for the row's current level.
 * @param scopes - owning scope key for each ancestor guide column.
 * @returns pointer handlers for the row's host element.
 */
export function useIndentGuideHover(
  columns: readonly number[],
  scopes: readonly string[],
): IndentGuideHoverHandlers {
  const { enterRow, leaveRow } = React.useContext(IndentGuidesContext)
  React.useEffect(() => () => leaveRow(), [leaveRow])
  const { current, scope } = guideHighlight(columns, scopes)
  return React.useMemo(
    () => ({
      onPointerEnter: (event) => {
        if (event.pointerType !== 'mouse') return
        enterRow(current, scope)
      },
      onPointerLeave: () => leaveRow(),
    }),
    [current, scope, enterRow, leaveRow],
  )
}

/** Props of the guide lines inside one row. */
export interface IndentGuidesProps {
  /** Left offsets in pixels, outermost first; the last is the current level. */
  readonly columns: readonly number[]
  /** Owning scope key for each column, parallel to the columns. */
  readonly scopes: readonly string[]
}

/**
 * Render one row's indentation guide lines.
 * @param props - guide line offsets relative to the row's left edge.
 * @returns the guide layer, or null when the row has no ancestor line.
 */
export function IndentGuides(props: IndentGuidesProps): React.ReactElement | null {
  const { active, current, currentScope } = React.useContext(IndentGuidesContext)
  if (!active || props.columns.length === 0) return null
  return (
    <span className={controls.indentGuides} aria-hidden='true'>
      {props.columns.map((left, index) => (
        <span
          key={left}
          className={cx(
            controls.indentGuide,
            current !== null &&
              left === current &&
              props.scopes[index] === currentScope &&
              controls.indentGuideCurrent,
          )}
          style={{ left: `${left}px` }}
        />
      ))}
    </span>
  )
}
