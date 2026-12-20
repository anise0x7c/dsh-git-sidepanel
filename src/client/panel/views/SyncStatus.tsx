/**
 * Upstream divergence display shared by the toolbar picker's branch summary
 * and the repository rows: an up arrow with the ahead count and a down arrow
 * with the behind count.
 */

import * as React from 'react'
import { ArrowDownIcon, ArrowUpIcon } from '../../icons.tsx'
import { cx } from '../../styles/cx.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import classes from './SyncStatus.module.css'

/** Props of the shared sync-status display. */
export interface SyncStatusProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Commits ahead of the upstream. */
  readonly ahead: number
  /** Commits behind the upstream. */
  readonly behind: number
  /** Extra class name. */
  readonly className?: string
}

/**
 * Render the nonzero ahead and behind counts as arrow-and-number pairs.
 * @param props - locale binder and divergence counts.
 * @returns the status element, or null when the branch has no divergence.
 */
export function SyncStatus(props: SyncStatusProps): React.ReactElement | null {
  const { t, ahead, behind } = props
  if (ahead <= 0 && behind <= 0) return null
  return (
    <span className={cx(classes.syncStatus, props.className)}>
      {ahead > 0 ? (
        <span className={classes.syncItem} title={t('branch.ahead', { n: ahead })}>
          <ArrowUpIcon size={11} />
          <span>{ahead}</span>
        </span>
      ) : null}
      {behind > 0 ? (
        <span className={classes.syncItem} title={t('branch.behind', { n: behind })}>
          <ArrowDownIcon size={11} />
          <span>{behind}</span>
        </span>
      ) : null}
    </span>
  )
}
