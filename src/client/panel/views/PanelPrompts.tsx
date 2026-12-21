/**
 * The panel's operation prompt layer: the one confirm, reference, Source
 * Control, picker or remote prompt the surface transition currently selects.
 */

import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRuntimeState } from '../hooks/usePanelRuntime.ts'
import type { PanelScmState } from '../hooks/usePanelScm.ts'
import type { PanelPresentation } from '../panel-presentation.ts'
import type { PanelRequests } from '../panel-requests.ts'
import { PromptLayer } from './PanelLayers.tsx'
import { PanelPrompt } from './PanelPrompt.tsx'

/** Props of the operation prompt layer. */
export interface PanelPromptsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Runtime controllers. */
  readonly runtime: PanelRuntimeState
  /** Source Control menu and form wiring. */
  readonly scm: PanelScmState
  /** Derived presentation values. */
  readonly presentation: PanelPresentation
  /** Guarded request callbacks. */
  readonly requests: PanelRequests
}

/**
 * Render the selected operation prompt inside the shared prompt layer.
 * @param props - locale, runtime, scm, presentation and requests.
 * @returns the PromptLayer element, with or without a prompt.
 */
export function PanelPrompts(props: PanelPromptsProps): React.ReactElement {
  const { t, runtime, scm, presentation, requests } = props
  const { surfaces, operations, repository } = runtime
  const { actions, branch, reference, remote } = operations
  const prompt = surfaces.state.prompt
  const busy = actions.busy
  let content: React.ReactElement | null = null
  if (prompt !== null) {
    if (prompt.kind === 'confirm') {
      content = (
        <PanelPrompt
          t={t}
          busy={busy}
          kind='confirm'
          value={prompt.value}
          cancel={() => requests.requestConfirmation(null)}
          submit={() => {
            actions.confirmAction()
            // A confirmed write may delete a remote branch or undo a
            // commit, so the toolbar picker's lazy branch cache is stale now.
            branch.resetBranches()
          }}
        />
      )
    } else if (prompt.kind === 'reference') {
      content = <PanelPrompt t={t} busy={busy} kind='reference' model={reference} />
    } else if (prompt.kind === 'scm') {
      content = <PanelPrompt t={t} busy={busy} kind='scm' model={scm.rows.scm.form} />
    } else if (prompt.kind === 'picker') {
      content = <PanelPrompt t={t} busy={busy} kind='picker' model={presentation.pickerModel} />
    } else {
      content = (
        <PanelPrompt
          t={t}
          busy={busy}
          kind='remote'
          model={remote}
          branch={presentation.branchLabel ?? repository.repo?.branch ?? ''}
        />
      )
    }
  }
  return <PromptLayer prompt={content} />
}
