/**
 * Remote overflow menu rendered in the commit graph section header.
 *
 * Fetch, Pull and Push live in the header itself. The menu keeps Pull (Rebase),
 * Sync, Publish Branch while the branch has no upstream, and the remote
 * configuration: the actions that need an upstream stay disabled until the
 * branch tracks a remote. Remote configuration lives behind a disclosure below
 * the separator so the menu keeps its compact size. Refresh history closes the
 * same menu, keeping the graph section's only refresh command reachable. The
 * rows go to `MoreActionsMenu`, which owns the popup surface, so this view must
 * not draw a second one.
 */

import type React from 'react'
import { createElement, Fragment, useState } from 'react'
import { errorText } from '../../git/format.ts'
import type { Failure, RemoteInfo } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { MenuDisclosure, MenuGroup, MenuItem, MenuNote, MenuSeparator } from '../menu-popover.ts'

const h = createElement

/** Props of the remote overflow menu. */
export interface RemoteMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Configured remotes, or null before the first successful read. */
  readonly remotes: readonly RemoteInfo[] | null
  /** Whether the remote list is loading. */
  readonly loading: boolean
  /** Failed remote-list read. */
  readonly failure: Failure | null
  /** Whether another Git operation currently owns the panel. */
  readonly busy: boolean
  /** Whether the current branch can start a remote operation. */
  readonly usable: boolean
  /** Whether the current branch tracks an upstream. */
  readonly hasUpstream: boolean
  /** Rebase the current branch onto its upstream. */
  readonly onPullRebase: () => void
  /** Start the publish flow. */
  readonly onPublish: () => void
  /** Pull by merging and then push. */
  readonly onSync: () => void
  /** Open the Add Remote form. */
  readonly onAddRemote: () => void
  /** Read the remotes and open the Remove Remote form. */
  readonly onRemoveRemote: () => void
  /** Refresh the repository summary and the commit history. */
  readonly onRefreshHistory: () => void
  /** Retry the remote-list read. */
  readonly onRetry: () => void
}

/**
 * Render the remote overflow menu's rows.
 * @param props - remote-menu props.
 * @returns the rows, without the popup that holds them.
 */
export function RemoteMenu(props: RemoteMenuProps): React.ReactElement {
  const t = props.t
  const [configOpen, setConfigOpen] = useState(false)
  const branchBlocked = props.busy || !props.usable
  const canRemove = props.failure === null && props.remotes !== null && props.remotes.length > 0
  const notes: React.ReactNode[] = []
  if (props.loading && props.remotes === null) {
    notes.push(h(MenuNote, { key: 'loading' }, t('remote.loading')))
  }
  if (props.failure !== null) {
    notes.push(
      h(
        MenuNote,
        { key: 'failure' },
        errorText(t, props.failure),
        ' ',
        h(
          'button',
          { type: 'button', className: 'dshgg-linkBtn', onClick: props.onRetry },
          t('retry'),
        ),
      ),
    )
  }
  const item = (
    key: string,
    label: string,
    onSelect: () => void,
    disabled: boolean,
  ): React.ReactElement => h(MenuItem, { key, label, disabled, onSelect })
  const items: React.ReactNode[] = [
    item(
      'pull-rebase',
      t('remote.pullRebase'),
      props.onPullRebase,
      branchBlocked || !props.hasUpstream,
    ),
  ]
  if (!props.hasUpstream) {
    items.push(item('publish', t('remote.publishBranch'), props.onPublish, branchBlocked))
  }
  items.push(item('sync', t('remote.sync'), props.onSync, branchBlocked || !props.hasUpstream))
  items.push(
    h(MenuSeparator, { key: 'separator' }),
    h(MenuDisclosure, {
      key: 'remote-group',
      label: t('remote.group'),
      expanded: configOpen,
      onToggle: () => setConfigOpen((open) => !open),
    }),
  )
  if (configOpen) {
    items.push(
      h(
        MenuGroup,
        { key: 'remote-group-items', label: t('remote.group') },
        item('add', t('remote.add'), props.onAddRemote, props.busy),
        item('remove', t('remote.remove'), props.onRemoveRemote, props.busy || !canRemove),
      ),
    )
  }
  items.push(
    h(MenuSeparator, { key: 'section-separator' }),
    item('refresh-history', t('menu.refreshHistory'), props.onRefreshHistory, props.busy),
  )
  return h(Fragment, null, notes, items)
}
