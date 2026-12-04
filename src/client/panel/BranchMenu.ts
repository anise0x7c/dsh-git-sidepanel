/**
 * Branch picker dropdown rendered under the toolbar chip: local branches first,
 * then remote-tracking branches under their own heading.
 */

import type React from 'react'
import { createElement } from 'react'
import { errorText } from '../git/format.ts'
import { CloudIcon } from '../icons.ts'
import type { BranchInfo, Failure, RemoteBranchInfo } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import { MenuItem, MenuNote, MenuSurface } from './menu-popover.ts'

const h = createElement

/** Props of the branch picker dropdown. */
export interface BranchMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Local branch list, or null before it has loaded. */
  readonly branches: readonly BranchInfo[] | null
  /** Remote-tracking branch list, or null before it has loaded. */
  readonly remoteBranches: readonly RemoteBranchInfo[] | null
  /** Whether the list is loading. */
  readonly loading: boolean
  /** Failed branch-list read. */
  readonly failure: Failure | null
  /** Check out one local branch. */
  readonly onPick: (name: string) => void
  /** Check out a local branch tracking one remote branch. */
  readonly onPickRemote: (remote: string, branch: string) => void
  /** Retry the branch-list read. */
  readonly onRetry: () => void
}

/**
 * Render the branch picker dropdown.
 * @param props - branch-menu props.
 * @returns the menu element.
 */
export function BranchMenu(props: BranchMenuProps): React.ReactElement {
  const t = props.t
  const local = props.branches ?? []
  const remote = props.remoteBranches ?? []
  let content: React.ReactNode
  if (props.loading === true && props.branches === null && props.remoteBranches === null) {
    content = h(MenuNote, null, t('branch.loading'))
  } else if (props.failure !== null) {
    content = h(
      MenuNote,
      null,
      errorText(t, props.failure),
      ' ',
      h(
        'button',
        { type: 'button', className: 'dshgg-linkBtn', onClick: props.onRetry },
        t('retry'),
      ),
    )
  } else if (local.length === 0 && remote.length === 0) {
    content = h(MenuNote, null, t('branch.empty'))
  } else {
    const items: React.ReactNode[] = local.map((branch) =>
      h(MenuItem, {
        key: branch.name,
        label: branch.name,
        checked: branch.current === true,
        disabled: branch.current === true,
        onSelect: () => props.onPick(branch.name),
      }),
    )
    if (local.length === 0) {
      items.push(h(MenuNote, { key: 'local-empty' }, t('branch.empty')))
    }
    if (remote.length > 0) {
      items.push(h(MenuNote, { key: 'remote-heading' }, t('branch.remoteHeading')))
      for (const branch of remote) {
        items.push(
          h(MenuItem, {
            key: `remote:${branch.name}`,
            label: branch.name,
            check: h(CloudIcon, { size: 12 }),
            title: branch.name,
            onSelect: () => props.onPickRemote(branch.remote, branch.branch),
          }),
        )
      }
    }
    content = items
  }
  return h(MenuSurface, { label: t('branch.menu') }, content)
}
