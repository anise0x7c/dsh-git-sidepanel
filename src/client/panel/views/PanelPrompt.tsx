import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ConfirmState } from '../confirm.ts'
import { confirmActionLabel, confirmDescription, confirmTitle } from '../confirm.ts'
import { FloatingPanel } from '../FloatingPanel.tsx'
import type { CommitMenuActionsState } from '../hooks/useCommitMenuActions.ts'
import type { RemoteActionsState } from '../hooks/useRemoteActions.ts'
import type { ScmPromptModel } from '../hooks/useScmActions.ts'
import { CommitMenuDialog } from './CommitMenuDialog.tsx'
import { PickerPanel, type PickerPanelModel } from './PickerPanel.tsx'
import { RemoteDialog } from './RemoteDialog.tsx'
import { ScmDialog } from './ScmDialog.tsx'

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
    | { readonly kind: 'scm'; readonly model: ScmPromptModel }
    | { readonly kind: 'picker'; readonly model: PickerPanelModel }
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
    case 'scm': {
      const model = props.model
      const dialog = model.dialog
      if (dialog === null) return null
      return (
        <ScmDialog
          key={
            dialog.kind === 'createBranchFrom'
              ? `scm:${dialog.kind}:${dialog.source}`
              : `scm:${dialog.kind}`
          }
          t={t}
          dialog={dialog}
          busyName={busy}
          onUrlChange={model.setCloneUrl}
          onPathChange={model.setClonePath}
          onInitChange={model.setInit}
          onNameChange={model.setName}
          onTagChange={model.setTag}
          onRefChange={model.setRef}
          onCancel={model.closeDialog}
          onSubmit={model.submitDialog}
        />
      )
    }
    case 'picker':
      return <PickerPanel t={t} busy={busy !== null} model={props.model} />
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
