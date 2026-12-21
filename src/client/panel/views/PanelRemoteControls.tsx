import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import { GraphRemoteActions } from './GraphRemoteActions.tsx'
import { RemoteMenu } from './RemoteMenu.tsx'

interface PanelRemoteControlsProps {
  readonly t: LocaleBinder
  readonly hasRepo: boolean
  readonly busy: boolean
  readonly remote: RemoteActionsState
  readonly onRefreshHistory: () => void
  readonly onToggle: () => void
  readonly onClose: () => void
}

/** Compose graph-header commands and the overflow menu without owning its open state. */
export function PanelRemoteControls(props: PanelRemoteControlsProps): React.ReactElement {
  const { t, remote, hasRepo, busy, onClose, onToggle, onRefreshHistory } = props
  const { menu, branch } = remote
  return (
    <GraphRemoteActions
      t={t}
      hasRepo={hasRepo}
      busy={busy}
      canUseBranch={branch.canUseBranch}
      hasUpstream={branch.hasUpstream}
      onFetch={branch.fetch}
      onPull={branch.pull}
      onPush={branch.push}
      menuOpen={menu.menuOpen}
      onToggleMenu={onToggle}
      onCloseMenu={onClose}
      menuNode={
        menu.menuOpen ? (
          <RemoteMenu
            t={t}
            busy={busy}
            usable={branch.canUseBranch}
            hasUpstream={branch.hasUpstream}
            onPublish={branch.publish}
            onSync={branch.sync}
            onRefreshHistory={() => {
              onClose()
              onRefreshHistory()
            }}
          />
        ) : null
      }
    />
  )
}
