/**
 * One reference badge shared by the commit graph and the commit-details view.
 * Presentational only: the badge's color, icon, name and grouped references
 * come from the pure graph rules.
 */

import * as React from 'react'
import type { BadgeIcon, RefBadge } from '../../../git/graph.ts'
import { CloudIcon, GitBranchIcon, TagIcon, TargetIcon } from '../../../icons.tsx'
import { graphColorValue } from './GraphArtwork.tsx'
import graph from './graph.module.css'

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
export function ReferenceBadge(props: { badge: RefBadge }): React.ReactElement {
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
