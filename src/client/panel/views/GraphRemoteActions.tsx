/**
 * Commit graph section header remote controls: Fetch, Pull and Push as icon
 * buttons, after Code OSS's Source Control Graph, plus the overflow menu that
 * keeps Pull (Rebase), Sync, Publish Branch and the remote configuration.
 */

import * as React from 'react'
import { RepoFetchIcon, RepoPullIcon, RepoPushIcon } from '../../icons.tsx'
import { cx } from '../../styles/cx.ts'
import menus from '../../styles/menus.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import { MoreActionsMenu } from '../menu-popover.tsx'

/** Props of the commit graph header's remote controls. */
export interface GraphRemoteActionsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the panel has a repository. */
  readonly hasRepo: boolean
  /** Whether another Git operation currently owns the panel. */
  readonly busy: boolean
  /** Whether the current branch can start a remote operation. */
  readonly canUseBranch: boolean
  /** Whether the current branch tracks an upstream. */
  readonly hasUpstream: boolean
  /** Fetch from every configured remote. */
  readonly onFetch: () => void
  /** Merge the upstream into the current branch. */
  readonly onPull: () => void
  /** Push the current branch to its upstream. */
  readonly onPush: () => void
  /** Whether the overflow menu is open. */
  readonly menuOpen: boolean
  /** Overflow menu node, rendered under the ellipsis; null when closed. */
  readonly menuNode: React.ReactNode
  /** Open or close the overflow menu. */
  readonly onToggleMenu: () => void
  /** Dismiss this menu without toggling any other menu. */
  readonly onCloseMenu: () => void
}

/**
 * Render the commit graph header's remote controls.
 * @param props - remote action props.
 * @returns the header actions element.
 */
export function GraphRemoteActions(props: GraphRemoteActionsProps): React.ReactElement {
  const t = props.t
  return (
    <>
      <IconButton
        label={t('remote.fetch')}
        disabled={!props.hasRepo || props.busy}
        onClick={props.onFetch}
      >
        <RepoFetchIcon size={14} />
      </IconButton>
      <IconButton
        label={t('remote.pull')}
        disabled={props.busy || !props.canUseBranch || !props.hasUpstream}
        onClick={props.onPull}
      >
        <RepoPullIcon size={14} />
      </IconButton>
      <IconButton
        label={t('remote.push')}
        disabled={props.busy || !props.canUseBranch || !props.hasUpstream}
        onClick={props.onPush}
      >
        <RepoPushIcon size={14} />
      </IconButton>
      <MoreActionsMenu
        t={t}
        open={props.menuOpen}
        onOpenChange={(next: boolean) => {
          if (!next) props.onCloseMenu()
          else if (!props.menuOpen) props.onToggleMenu()
        }}
        wrapClassName={cx(menus.remoteWrap)}
        menuClassName={cx(menus.panelMenu)}
        disabled={!props.hasRepo}
      >
        {props.menuNode}
      </MoreActionsMenu>
    </>
  )
}
