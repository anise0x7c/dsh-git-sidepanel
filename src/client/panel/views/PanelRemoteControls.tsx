import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import { GraphRemoteActions } from './GraphRemoteActions.ts'
import { RemoteMenu } from './RemoteMenu.ts'

type RemoteMenuModel = Omit<
  RemoteActionsState,
  'dialog' | 'setName' | 'setUrl' | 'submitDialog' | 'closeDialog'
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
            remotes={remote.remotes}
            loading={remote.remotesLoading}
            failure={remote.remotesFailure}
            busy={busy}
            usable={remote.canUseBranch}
            hasUpstream={remote.hasUpstream}
            onPullRebase={remote.pullRebase}
            onPublish={remote.publish}
            onSync={remote.sync}
            onAddRemote={remote.openAddRemote}
            onRemoveRemote={remote.openRemoveRemote}
            onRefreshHistory={() => {
              onClose()
              onRefreshHistory()
            }}
            onRetry={() => {
              void remote.loadRemotes()
            }}
          />
        ) : null
      }
    />
  )
}
