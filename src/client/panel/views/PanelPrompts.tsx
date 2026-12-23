/**
 * The panel's operation prompt layer: the one confirm, reference, Source
 * Control, picker or remote prompt the surface transition currently selects.
 */

import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import { useBranchLabel } from '../hooks/useBranchLabel.ts'
import { usePickerModel } from '../hooks/usePickerModel.ts'
import {
  usePanelBranchesBinding,
  usePanelChangeActionsBinding,
  usePanelPickerBinding,
  usePanelReferencesBinding,
  usePanelRemoteBinding,
  usePanelScmBinding,
  usePanelSurfaceBinding,
  useRepositoryReadsBinding,
} from '../panel-feature-context.tsx'
import { selectCurrentRepo, selectSurfaces } from '../panel-model.ts'
import { usePanelSelector } from '../panel-store-context.tsx'
import { PromptLayer } from './PanelLayers.tsx'
import { PanelPrompt } from './PanelPrompt.tsx'

/** Props of the operation prompt layer. */
export interface PanelPromptsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
}

/**
 * Render the selected operation prompt inside the shared prompt layer.
 * @param props - locale binder.
 * @returns the PromptLayer element, with or without a prompt.
 */
export function PanelPrompts(props: PanelPromptsProps): React.ReactElement {
  const { t } = props
  const surfaces = usePanelSelector(selectSurfaces)
  const repo = usePanelSelector(selectCurrentRepo)
  const { openConfirm } = usePanelSurfaceBinding()
  const actions = usePanelChangeActionsBinding()
  const branches = usePanelBranchesBinding()
  const references = usePanelReferencesBinding()
  const remote = usePanelRemoteBinding()
  const scm = usePanelScmBinding()
  const reads = useRepositoryReadsBinding()
  const { closePicker } = usePanelPickerBinding()
  const prompt = surfaces.prompt
  const busy = actions.busy
  const branchLabel = useBranchLabel(t)
  const pickerModel = usePickerModel({
    reloadRepositories: reads.reloadRepositories,
    branch: branches,
    closePicker,
  })
  let content: React.ReactElement | null = null
  if (prompt !== null) {
    if (prompt.kind === 'confirm') {
      content = (
        <PanelPrompt
          t={t}
          busy={busy}
          kind='confirm'
          value={prompt.value}
          cancel={() => openConfirm(null)}
          submit={() => {
            actions.confirmAction()
            // A confirmed write may delete a remote branch or undo a
            // commit, so the toolbar picker's lazy branch cache is stale now.
            branches.resetBranches()
          }}
        />
      )
    } else if (prompt.kind === 'reference') {
      content = <PanelPrompt t={t} busy={busy} kind='reference' model={references} />
    } else if (prompt.kind === 'scm') {
      content = <PanelPrompt t={t} busy={busy} kind='scm' model={scm.form} />
    } else if (prompt.kind === 'picker') {
      content = <PanelPrompt t={t} busy={busy} kind='picker' model={pickerModel} />
    } else {
      content = (
        <PanelPrompt
          t={t}
          busy={busy}
          kind='remote'
          model={remote}
          branch={branchLabel ?? repo?.branch ?? ''}
        />
      )
    }
  }
  return <PromptLayer prompt={content} />
}
