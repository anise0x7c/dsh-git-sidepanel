import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import { GraphRemoteActions } from './GraphRemoteActions.tsx'
import { RemoteMenu } from './RemoteMenu.tsx'

type RemoteMenuModel = Pick<
  RemoteActionsState,
  'canUseBranch' | 'hasUpstream' | 'fetch' | 'pull' | 'push' | 'menuOpen' | 'sync' | 'publish'
>

interface PanelRemoteControlsProps {
  readonly t: LocaleBinder
  readonly hasRepo: boolean
  readonly busy: boolean
  readonly remote: RemoteMenuModel
  readonly onRefreshHistory: () => void
  readonly onToggle: () => void
  readonly onClose: () => void
}

/** Compose graph-header commands and the overflow menu without owning its open state. */
export function PanelRemoteControls(props: PanelRemoteControlsProps): React.ReactElement {
  const { t, remote, hasRepo, busy, onClose, onToggle, onRefreshHistory } = props
  return (
    <GraphRemoteActions
      t={t}
      hasRepo={hasRepo}
      busy={busy}
      canUseBranch={remote.canUseBranch}
      hasUpstream={remote.hasUpstream}
      onFetch={remote.fetch}
      onPull={remote.pull}
      onPush={remote.push}
      menuOpen={remote.menuOpen}
      onToggleMenu={onToggle}
      onCloseMenu={onClose}
      menuNode={
        remote.menuOpen ? (
          <RemoteMenu
            t={t}
            busy={busy}
            usable={remote.canUseBranch}
            hasUpstream={remote.hasUpstream}
            onPublish={remote.publish}
            onSync={remote.sync}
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
