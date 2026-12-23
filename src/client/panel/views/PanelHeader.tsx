/**
 * The panel toolbar bound to its feature bindings: repository and branch
 * picker trigger, refresh, progress, toolbar menu and view toggles.
 */

import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import { useBranchLabel } from '../hooks/useBranchLabel.ts'
import {
  usePanelChangeActionsBinding,
  usePanelLayoutBinding,
  usePanelPickerBinding,
  usePanelRefreshCommand,
  usePanelSurfaceBinding,
} from '../panel-feature-context.tsx'
import { selectCurrentRepo, selectDiscovery, selectRepoId, selectSurfaces } from '../panel-model.ts'
import { usePanelDispatch, usePanelSelector } from '../panel-store-context.tsx'
import { RepoHeader } from './RepoHeader.tsx'

/** Props of the panel header wrapper. */
export interface PanelHeaderProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the progress indicator should be visible. */
  readonly progress: boolean
}

/**
 * Render the panel toolbar wired to its feature bindings.
 * @param props - locale and progress visibility.
 * @returns the toolbar element.
 */
export function PanelHeader(props: PanelHeaderProps): React.ReactElement {
  const { t, progress } = props
  const surfaces = usePanelSelector(selectSurfaces)
  const { menu, prompt } = surfaces
  const { dispatch } = usePanelSurfaceBinding()
  const layout = usePanelLayoutBinding()
  const actions = usePanelChangeActionsBinding()
  const discovery = usePanelSelector(selectDiscovery)
  const repo = usePanelSelector(selectCurrentRepo)
  const selectedRepoId = usePanelSelector(selectRepoId)
  const pickerOpen = prompt?.kind === 'picker'
  const { triggerRef, closePicker } = usePanelPickerBinding()
  const refreshAll = usePanelRefreshCommand()
  const panelDispatch = usePanelDispatch()
  const branchLabel = useBranchLabel(t)
  return (
    <RepoHeader
      t={t}
      triggerRef={triggerRef}
      repo={repo}
      repositories={discovery.repositories}
      selectedRepoId={selectedRepoId}
      repoFailure={discovery.failure}
      pickerOpen={pickerOpen}
      onTogglePicker={() => {
        if (pickerOpen) closePicker()
        else dispatch({ type: 'open-prompt', prompt: { kind: 'picker' } })
      }}
      branchLabel={branchLabel}
      ahead={repo?.ahead ?? 0}
      behind={repo?.behind ?? 0}
      busy={actions.busy}
      progress={progress}
      onRefresh={refreshAll}
      toolbarMenu={menu === 'toolbar'}
      onToggleToolbarMenu={() => dispatch({ type: 'toggle-menu', menu: 'toolbar' })}
      onCloseToolbarMenu={() => dispatch({ type: 'close-menu', menu: 'toolbar' })}
      onShowOutput={() => {
        panelDispatch({ type: 'changes/show-output-requested' })
      }}
      views={layout.views}
      onToggleView={layout.toggleView}
    />
  )
}
