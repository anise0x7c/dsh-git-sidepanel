/**
 * Remote overflow menu rendered in the commit graph section header.
 *
 * Fetch, Pull and Push live in the header itself. The menu keeps Sync, Publish
 * Branch while the branch has no upstream, and Refresh history; Pull (Rebase)
 * and the remotes live in the Source Control menu instead. The actions that need
 * an upstream stay disabled until the branch tracks a remote. Refresh history
 * closes the same menu, keeping the graph section's only refresh command
 * reachable. The rows go to `MoreActionsMenu`, which owns the popup surface, so
 * this view must not draw a second one.
 */

import type React from 'react'
import { createElement, Fragment } from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import { MenuItem, MenuSeparator } from '../menu-popover.ts'

const h = createElement

/** Props of the remote overflow menu. */
export interface RemoteMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether another Git operation currently owns the panel. */
  readonly busy: boolean
  /** Whether the current branch can start a remote operation. */
  readonly usable: boolean
  /** Whether the current branch tracks an upstream. */
  readonly hasUpstream: boolean
  /** Start the publish flow. */
  readonly onPublish: () => void
  /** Pull by merging and then push. */
  readonly onSync: () => void
  /** Refresh the repository summary and the commit history. */
  readonly onRefreshHistory: () => void
}

/**
 * Render the remote overflow menu's rows.
 * @param props - remote-menu props.
 * @returns the rows, without the popup that holds them.
 */
export function RemoteMenu(props: RemoteMenuProps): React.ReactElement {
  const t = props.t
  const branchBlocked = props.busy || !props.usable
  const item = (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ): React.ReactElement => h(MenuItem, { key, label, disabled, onSelect })
  const items: React.ReactNode[] = []
  if (!props.hasUpstream) {
    items.push(item('publish', t('remote.publishBranch'), props.onPublish, branchBlocked))
  }
  items.push(item('sync', t('remote.sync'), props.onSync, branchBlocked || !props.hasUpstream))
  items.push(
    h(MenuSeparator, { key: 'section-separator' }),
    item('refresh-history', t('menu.refreshHistory'), props.onRefreshHistory, props.busy),
  )
  return h(Fragment, null, items)
}
