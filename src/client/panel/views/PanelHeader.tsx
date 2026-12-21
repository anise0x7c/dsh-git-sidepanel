/**
 * The panel toolbar bound to the runtime controllers: repository and branch
 * picker trigger, refresh, progress, toolbar menu and view toggles.
 */

import * as React from 'react'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRuntimeState } from '../hooks/usePanelRuntime.ts'
import type { PanelPresentation } from '../panel-presentation.ts'
import type { PanelRequests } from '../panel-requests.ts'
import { RepoHeader } from './RepoHeader.tsx'

/** Props of the panel header wrapper. */
export interface PanelHeaderProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Runtime controllers. */
  readonly runtime: PanelRuntimeState
  /** Derived presentation values. */
  readonly presentation: PanelPresentation
  /** Guarded request callbacks. */
  readonly requests: PanelRequests
}

/**
 * Render the panel toolbar wired to the runtime controllers.
 * @param props - locale, runtime, presentation and requests.
 * @returns the toolbar element.
 */
export function PanelHeader(props: PanelHeaderProps): React.ReactElement {
  const { t, runtime, presentation, requests } = props
  const { refs, layout, surfaces, operations, repository, closePicker, progress } = runtime
  const { actions } = operations
  const { state, dispatch } = surfaces
  const { menu, prompt } = state
  const { repo, repositories } = repository
  const pickerOpen = prompt?.kind === 'picker'
  return (
    <RepoHeader
      t={t}
      triggerRef={refs.pickerTrigger}
      repo={repo}
      repositories={repositories.repositories}
      selectedRepoId={repositories.selectedRepoId}
      repoFailure={repositories.failure}
      pickerOpen={pickerOpen}
      onTogglePicker={() => {
        if (pickerOpen) closePicker()
        else dispatch({ type: 'open-prompt', prompt: { kind: 'picker' } })
      }}
      branchLabel={presentation.branchLabel}
      ahead={repo?.ahead ?? 0}
      behind={repo?.behind ?? 0}
      busy={actions.busy}
      progress={progress}
      onRefresh={requests.refreshAll}
      toolbarMenu={menu === 'toolbar'}
      onToggleToolbarMenu={() => dispatch({ type: 'toggle-menu', menu: 'toolbar' })}
      onCloseToolbarMenu={() => dispatch({ type: 'close-menu', menu: 'toolbar' })}
      onShowOutput={() => {
        actions.setActionFailure(null)
        dispatch({ type: 'show-output' })
      }}
      views={layout.views}
      onToggleView={layout.toggleView}
    />
  )
}
