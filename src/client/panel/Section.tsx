/**
 * Collapsible section header shared by the Workspace section, its nested change
 * groups and the history graph.
 */

import * as React from 'react'
import { useEffect, useState } from 'react'
import { SPLIT_MOTION_MS } from '../constants.ts'
import { ChevronRightIcon } from '../icons.tsx'
import type { MenuTarget, MenuTriggerFactory } from '../menu/trigger.ts'
import chrome from '../styles/chrome.module.css'
import { cx } from '../styles/cx.ts'
import foundation from '../styles/foundation.module.css'
import { IndentGuides, useIndentGuideHover } from './IndentGuides.tsx'

const EMPTY_GUIDES: readonly number[] = []
const EMPTY_GUIDE_SCOPES: readonly string[] = []

/** Props of the collapsible section. */
export interface SectionProps {
  /** Section identity used as the data attribute. */
  readonly id: string
  /** Section title. */
  readonly title: string
  /**
   * Nesting depth. A nested header rests and pins below its parent header
   * instead of at the pane's top edge. Change groups are level one directly
   * below Workspace, or level two below a repository header when several
   * repositories share the Workspace.
   */
  readonly depth?: 0 | 1 | 2
  /** Extra left inset in pixels for a nested section header. */
  readonly indent?: number
  /** Indentation guide line offsets relative to the header's left edge. */
  readonly guides?: readonly number[]
  /** Owning scope key for each guide column, parallel to `guides`. */
  readonly guideScopes?: readonly string[]
  /**
   * Reach the last guided row, or a collapsed header, into the 2px gap before
   * the next section so their guide lines join seamlessly.
   */
  readonly guideBridge?: boolean
  /** Whether the body is expanded. */
  readonly open: boolean
  /**
   * Keep the body mounted for the pane's fold animation when the section
   * closes. A pane that folds away keeps its rows until the shrinking pane has
   * clipped them; a section closing inside a pane that keeps its height does
   * not need them.
   */
  readonly retainBody?: boolean
  /** Optional count chip. */
  readonly count?: number | null
  /** Optional non-interactive accessory shown directly after the title and count. */
  readonly titleAccessory?: React.ReactNode
  /** Optional header actions. */
  readonly actions?: React.ReactNode
  /** Host trigger binding; null or absent disables the header menu. */
  readonly menuTrigger?: MenuTriggerFactory | null
  /** Tooltip for the header menu. */
  readonly menuHint?: string
  /** Captured target for the header menu. */
  readonly menuTarget?: MenuTarget
  /** Optional ref attached to the section element for guide reveal groups. */
  readonly containerRef?: React.RefObject<HTMLElement | null>
  /** Toggle handler. */
  readonly onToggle: () => void
  /** Section body. */
  readonly children?: React.ReactNode
}

/**
 * Render one collapsible section.
 * @param props - section props.
 * @returns the section element.
 */
export function Section(props: SectionProps): React.ReactElement {
  const actions = props.actions === undefined || props.actions === null ? null : props.actions
  const menuTrigger = typeof props.menuTrigger === 'function' ? props.menuTrigger : null
  // A closing body outlives its section's open state only while its pane is
  // folding away; the stylesheet's pane transition has the same duration.
  const [bodyMounted, setBodyMounted] = useState(props.open === true)
  useEffect(() => {
    if (props.open === true) {
      if (!bodyMounted) setBodyMounted(true)
      return undefined
    }
    if (!bodyMounted) return undefined
    if (props.retainBody !== true) {
      setBodyMounted(false)
      return undefined
    }
    const timer = setTimeout(() => setBodyMounted(false), SPLIT_MOTION_MS)
    return () => clearTimeout(timer)
  }, [props.open, props.retainBody, bodyMounted])
  const bodyVisible = props.open === true || (bodyMounted && props.retainBody === true)
  const depth = props.depth ?? 0
  const toggleStyle =
    props.indent === undefined
      ? undefined
      : ({ '--dshgg-section-indent': `${props.indent}px` } as React.CSSProperties)
  const menuProps =
    menuTrigger === null || props.menuTarget === undefined
      ? null
      : menuTrigger(props.menuTarget, {
          tabIndex: -1,
          'aria-haspopup': 'menu',
          title: props.menuHint,
        })
  const guideScopes = props.guideScopes ?? EMPTY_GUIDE_SCOPES
  const guideHover = useIndentGuideHover(props.guides ?? EMPTY_GUIDES, guideScopes)
  return (
    <section
      ref={props.containerRef}
      className={chrome.section}
      data-section={props.id}
      data-depth={String(depth)}
      data-guide-bridge={props.guideBridge === true ? 'true' : undefined}
      aria-label={props.title}
    >
      <div
        className={chrome.sectionHeader}
        data-section-header=''
        {...(menuProps ?? {})}
        {...guideHover}
      >
        <IndentGuides columns={props.guides ?? []} scopes={guideScopes} />
        <button
          type='button'
          className={chrome.sectionToggle}
          style={toggleStyle}
          aria-expanded={props.open}
          onClick={props.onToggle}
        >
          <span className={foundation.chevron} data-open={props.open === true ? 'true' : 'false'}>
            <ChevronRightIcon size={12} />
          </span>
          <span className={chrome.sectionTitle}>{props.title}</span>
          {props.count === undefined || props.count === null ? null : (
            <span className={chrome.sectionCount}>{String(props.count)}</span>
          )}
          {props.titleAccessory === undefined || props.titleAccessory === null
            ? null
            : props.titleAccessory}
        </button>
        {actions === null ? null : (
          <div className={chrome.sectionActions} data-section-actions=''>
            {actions}
          </div>
        )}
      </div>
      {bodyVisible ? (
        <div
          className={cx(chrome.sectionBody)}
          // A folded body stays visible while the pane clips it, but its
          // rows must not take focus or be announced as available content.
          {...(props.open === true ? {} : { 'aria-hidden': 'true', inert: true })}
        >
          {props.children}
        </div>
      ) : null}
    </section>
  )
}
