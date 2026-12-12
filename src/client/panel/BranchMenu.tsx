/**
 * Branch picker dropdown rendered under the toolbar chip: local branches first,
 * then remote-tracking branches under their own heading.
 */

import * as React from 'react'
import { errorText } from '../git/format.ts'
import { CloudIcon } from '../icons.tsx'
import controls from '../styles/controls.module.css'
import type { BranchInfo, Failure, RemoteBranchInfo } from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import { MenuItem, MenuNote, MenuSurface } from './menu-popover.tsx'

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
    content = <MenuNote>{t('branch.loading')}</MenuNote>
  } else if (props.failure !== null) {
    content = (
      <MenuNote>
        {errorText(t, props.failure)}{' '}
        <button type='button' className={controls.linkBtn} onClick={props.onRetry}>
          {t('retry')}
        </button>
      </MenuNote>
    )
  } else if (local.length === 0 && remote.length === 0) {
    content = <MenuNote>{t('branch.empty')}</MenuNote>
  } else {
    const items: React.ReactNode[] = local.map((branch) => (
      <MenuItem
        key={branch.name}
        label={branch.name}
        checked={branch.current === true}
        disabled={branch.current === true}
        onSelect={() => props.onPick(branch.name)}
      />
    ))
    if (local.length === 0) {
      items.push(<MenuNote key='local-empty'>{t('branch.empty')}</MenuNote>)
    }
    if (remote.length > 0) {
      items.push(<MenuNote key='remote-heading'>{t('branch.remoteHeading')}</MenuNote>)
      for (const branch of remote) {
        items.push(
          <MenuItem
            key={`remote:${branch.name}`}
            label={branch.name}
            check={<CloudIcon size={12} />}
            title={branch.name}
            onSelect={() => props.onPickRemote(branch.remote, branch.branch)}
          />,
        )
      }
    }
    content = items
  }
  return <MenuSurface label={t('branch.menu')}>{content}</MenuSurface>
}
