/**
 * Commit action menu rendered under the split button's chevron: a plain commit,
 * an amend, and the combined commit-then-push/sync variants.
 */

import * as React from 'react'
import { cx } from '../../styles/cx.ts'
import menus from '../../styles/menus.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import { MenuItem, MenuSeparator, MenuSurface } from '../menu-popover.tsx'

/** Props of the commit action menu. */
export interface CommitMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether a commit cannot run right now. */
  readonly blocked: boolean
  /** Whether the current branch tracks an upstream. */
  readonly canPush: boolean
  /** Run the chosen commit variant. */
  readonly onChoose: (mode: CommitMode) => void
  /** Chevron trigger that owns the menu, used as the prompt's focus origin. */
  readonly returnFocusRef?: React.RefObject<HTMLButtonElement | null>
}

/**
 * Render the commit action menu.
 * @param props - commit-menu props.
 * @returns the menu element.
 */
export function CommitMenu(props: CommitMenuProps): React.ReactElement {
  const t = props.t
  const item = (
    action: CommitMode,
    label: string,
    disabled: boolean,
    title?: string,
  ): React.ReactElement => (
    <MenuItem
      key={action}
      label={label}
      dataAction={action}
      disabled={disabled}
      {...(title === undefined ? {} : { title })}
      onSelect={() => props.onChoose(action)}
    />
  )
  return (
    <MenuSurface
      label={t('commit.menu')}
      alignEnd
      className={cx(menus.commitMenu)}
      {...(props.returnFocusRef === undefined ? {} : { returnFocusRef: props.returnFocusRef })}
    >
      {item('commit', t('commit.action'), props.blocked)}
      {item('amend', t('commit.amend'), props.blocked)}
      <MenuSeparator key='separator' />
      {item(
        'commit-push',
        t('commit.push'),
        props.blocked || !props.canPush,
        props.canPush ? t('commit.push') : t('remote.noUpstream'),
      )}
      {item(
        'commit-sync',
        t('commit.sync'),
        props.blocked || !props.canPush,
        props.canPush ? t('commit.sync') : t('remote.noUpstream'),
      )}
    </MenuSurface>
  )
}
