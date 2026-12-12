/**
 * One commit row of the history section: the node cell, the subject with its
 * dimmed author, and the reference badges, with the row's menu target and hover
 * wiring. Presentational only; the layout comes from the pure `git/graph.ts`.
 */

import * as React from 'react'
import { formatAgo } from '../../../git/format.ts'
import type {
  BadgeIcon,
  GraphRowGeometry,
  GraphRow as GraphRowLayout,
  RefBadge,
} from '../../../git/graph.ts'
import { refBadges } from '../../../git/graph.ts'
import { CloudIcon, GitBranchIcon, TagIcon, TargetIcon } from '../../../icons.tsx'
import type { MenuTarget, MenuTriggerFactory } from '../../../menu/trigger.ts'
import controls from '../../../styles/controls.module.css'
import { cx } from '../../../styles/cx.ts'
import type { CommitSummary } from '../../../types/domain.ts'
import type { LocaleBinder } from '../../../types/dsh.ts'
import { GraphCell, graphColorValue } from './GraphArtwork.tsx'
import graph from './graph.module.css'

/** Props of one commit row. */
export interface GraphRowProps {
  /** Commit record. */
  readonly commit: CommitSummary
  /** Position of the row from the top of the graph. */
  readonly index: number
  /** Laid-out graph row for this commit. */
  readonly row: GraphRowLayout
  /** SVG geometry for the row. */
  readonly geometry: GraphRowGeometry
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Toggle this commit's inline file list. */
  readonly onActivate?: (commit: CommitSummary) => void
  /** Whether the commit's file list is expanded below the row. */
  readonly expanded?: boolean
  /** Host trigger binding. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Captured target for this row. */
  readonly menuTarget?: MenuTarget
  /** Capture the DOM row before the shared native menu takes focus. */
  readonly onInvoke?: (element: HTMLElement) => void
  /** Report the row under the pointer, or null when it leaves the rows. */
  readonly onHover: (row: number | null) => void
}

/**
 * Icon of one badge.
 * @param icon - badge icon.
 * @returns icon element.
 */
function badgeIconElement(icon: BadgeIcon): React.ReactElement {
  if (icon === 'target') return <TargetIcon size={16} />
  if (icon === 'cloud') return <CloudIcon size={16} />
  if (icon === 'tag') return <TagIcon size={16} />
  return <GitBranchIcon size={12} />
}

/**
 * One reference badge (Code OSS `div.label`): optional count, icon, optional
 * name, on the reference's color.
 * @param props - badge.
 * @returns badge element.
 */
function Badge(props: { badge: RefBadge }): React.ReactElement {
  const badge = props.badge
  return (
    <span
      className={graph.graphBadge}
      data-icon={badge.icon}
      data-color={badge.color}
      style={{ backgroundColor: graphColorValue(badge.color) }}
      title={badge.refs.map((ref) => ref.name).join(', ')}
    >
      {badge.count > 1 ? (
        <span className={graph.graphBadgeCount}>{String(badge.count)}</span>
      ) : null}
      <span className={graph.graphBadgeIcon}>{badgeIconElement(badge.icon)}</span>
      {badge.name === null ? null : <span className={graph.graphBadgeName}>{badge.name}</span>}
    </span>
  )
}

/**
 * One commit row: the node cell, then the subject and dimmed author on one
 * ellipsized line, then the reference badges. Activating the row toggles the
 * commit's inline file list; the row stays a focus stop and keeps its context-menu
 * gesture. The short identifier and relative time live in the tooltip, as in
 * Code OSS's hover. Hovering the row closes its node's gap in the line layer.
 * @param props - row props.
 * @returns commit row element.
 */
export function GraphRow(props: GraphRowProps): React.ReactElement {
  const commit = props.commit
  const row = props.row
  const t = props.t
  const badges = refBadges(row.refs)
  const menuTrigger = typeof props.menuTrigger === 'function' ? props.menuTrigger : null
  const open = (): void => {
    if (typeof props.onActivate === 'function') props.onActivate(commit)
  }
  const interactive = {
    role: 'button',
    tabIndex: 0,
    'aria-expanded': props.expanded === true,
    onClick: open,
    onMouseEnter: () => props.onHover(props.index),
    onMouseLeave: () => props.onHover(null),
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
      props.onInvoke?.(event.currentTarget)
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      props.onInvoke?.(event.currentTarget)
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        open()
      }
    },
  }
  const rowProps: Record<string, unknown> =
    menuTrigger === null || props.menuTarget === undefined
      ? interactive
      : menuTrigger(props.menuTarget, { ...interactive, 'aria-haspopup': 'menu' })
  const subject = commit.subject === '' ? t('graph.noSubject') : commit.subject
  const ago = formatAgo(t, commit.authoredAt)
  const titlePrefix =
    row.refs.length === 0 ? '' : `${row.refs.map((ref) => ref.name).join(', ')} · `
  return (
    <div
      className={cx(controls.row, graph.graphRow)}
      data-current={row.kind === 'HEAD' ? 'true' : undefined}
      data-expanded={props.expanded === true ? 'true' : undefined}
      title={`${titlePrefix}${commit.shortOid} ${subject} · ${commit.author} · ${ago} · ${t('menu.hint')}`}
      {...rowProps}
    >
      <GraphCell geometry={props.geometry} />
      <span className={graph.graphLabel}>
        <span className={graph.graphSubject}>{subject}</span>
        {commit.author === '' ? null : <span className={graph.graphAuthor}>{commit.author}</span>}
      </span>
      {badges.length === 0 ? null : (
        <span className={graph.graphBadges}>
          {badges.map((badge, index) => (
            <Badge
              // biome-ignore lint/suspicious/noArrayIndexKey: the badge order is part of the key's identity.
              key={`${badge.color}:${badge.icon}:${index}`}
              badge={badge}
            />
          ))}
        </span>
      )}
    </div>
  )
}
