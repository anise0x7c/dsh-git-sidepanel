import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ConfirmState } from '../confirm.ts'
import { confirmActionLabel, confirmDescription, confirmTitle } from '../confirm.ts'
import { FloatingPanel } from '../FloatingPanel.ts'
import type { CommitMenuActionsState } from '../hooks/useCommitMenuActions.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import { CommitMenuDialog } from './CommitMenuDialog.ts'
import { RemoteDialog } from './RemoteDialog.ts'

type RemotePromptProps = Pick<
  RemoteActionsState,
  'dialog' | 'remotes' | 'setName' | 'setUrl' | 'closeDialog' | 'submitDialog'
>
type ReferencePromptProps = Pick<
  CommitMenuActionsState,
  'dialog' | 'setName' | 'setMessage' | 'closeDialog' | 'submitDialog'
>

interface SharedProps {
  readonly t: LocaleBinder
  readonly busy: string | null
}

type PanelPromptProps = SharedProps &
  (
    | {
        readonly kind: 'confirm'
        readonly value: ConfirmState
        readonly cancel: () => void
        readonly submit: () => void
      }
    | { readonly kind: 'reference'; readonly model: ReferencePromptProps }
    | { readonly kind: 'remote'; readonly model: RemotePromptProps; readonly branch: string }
  )

/** Render the one prompt selected by the panel's transition rules. */
export function PanelPrompt(props: PanelPromptProps): React.ReactElement | null {
  const { t, busy } = props
  switch (props.kind) {
    case 'remote': {
      const { dialog, remotes, setName, setUrl, closeDialog, submitDialog } = props.model
      if (dialog === null) return null
      return (
        <RemoteDialog
          key={`remote:${dialog.kind}`}
          t={t}
          branch={props.branch}
          remotes={remotes ?? []}
          dialog={dialog}
          busyName={busy}
          onSelect={setName}
          onNameChange={setName}
          onUrlChange={setUrl}
          onCancel={closeDialog}
          onSubmit={submitDialog}
        />
      )
    }
    case 'reference': {
      const { dialog, setName, setMessage, closeDialog, submitDialog } = props.model
      if (dialog === null) return null
      return (
        <CommitMenuDialog
          key={
            dialog.kind === 'deleteBranch'
              ? `delete:${dialog.branch}`
              : `${dialog.kind}:${dialog.oid}`
          }
          dialog={dialog}
          t={t}
          busy={busy !== null}
          onNameChange={setName}
          onMessageChange={setMessage}
          onCancel={closeDialog}
          onSubmit={submitDialog}
        />
      )
    }
    case 'confirm': {
      const confirm = props.value
      return (
        <FloatingPanel
          key={confirm.kind === 'discard' ? `discard:${confirm.entry.path}` : confirm.kind}
          title={confirmTitle(t, confirm)}
          description={confirmDescription(t, confirm)}
          cancelLabel={t('action.cancel')}
          submitLabel={confirmActionLabel(t, confirm)}
          busy={busy !== null}
          onCancel={props.cancel}
          onSubmit={props.submit}
        />
      )
    }
  }
}
