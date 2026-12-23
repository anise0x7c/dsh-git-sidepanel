/** Compose the source-control tab for one Session. */
import * as React from 'react'
import type { CommandBus } from '../menu/bus.ts'
import type { Notify } from '../toast/notify.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../types/dsh.ts'
import type { ChangePreferenceSource } from './change-preference.ts'
import { usePanelRuntime } from './hooks/usePanelRuntime.ts'
import {
  PanelBranchesProvider,
  PanelChangeActionsProvider,
  PanelChangeViewProvider,
  PanelCommitMenuProvider,
  PanelDetailsProvider,
  PanelDiffProvider,
  PanelExpansionProvider,
  PanelLayoutProvider,
  PanelMenuProvider,
  PanelOutputProvider,
  PanelPickerProvider,
  PanelReferencesProvider,
  PanelRefreshProvider,
  PanelRemoteProvider,
  PanelRepositoryReadsProvider,
  PanelRepositoryRowsProvider,
  PanelScmProvider,
  PanelSurfaceBindingProvider,
} from './panel-feature-context.tsx'
import { PanelStoreProvider } from './panel-store-context.tsx'
import type { ViewPreferenceSource } from './view-preference.ts'
import { PanelHeader } from './views/PanelHeader.tsx'
import { PanelPrompts } from './views/PanelPrompts.tsx'
import { PanelStageContent } from './views/PanelStageContent.tsx'

/** Host-provided capabilities for one tab. */
export interface GitPanelProps {
  readonly sessionId: string
  readonly t: LocaleBinder
  readonly useTabInfo: TabInfoHook
  readonly useContextMenu?: UseContextMenu
  readonly notify: Notify
  /** Plugin-owned menu command bus the panel subscribes to. */
  readonly commands: CommandBus
  /** Profile record of the change groups' file view and display order. */
  readonly changePreference: ChangePreferenceSource
  /** Profile record of the three partition visibility flags. */
  readonly viewPreference: ViewPreferenceSource
}

/** Render and wire the Session's toolbar, split, and transient surfaces. */
export function GitPanel(props: GitPanelProps) {
  const { sessionId, t } = props
  const bindings = usePanelRuntime(props)
  const { store, root, progress } = bindings
  let panel = (
    <div className='dshgg-root' data-dsh-git-sidepanel='' ref={root}>
      <PanelHeader t={t} progress={progress} />
      <PanelStageContent t={t} sessionId={sessionId} />
      <PanelPrompts t={t} />
    </div>
  )
  panel = <PanelRepositoryRowsProvider value={bindings.rows}>{panel}</PanelRepositoryRowsProvider>
  panel = <PanelScmProvider value={bindings.scm}>{panel}</PanelScmProvider>
  panel = <PanelDiffProvider value={bindings.diff}>{panel}</PanelDiffProvider>
  panel = <PanelExpansionProvider value={bindings.expansion}>{panel}</PanelExpansionProvider>
  panel = <PanelDetailsProvider value={bindings.details}>{panel}</PanelDetailsProvider>
  panel = <PanelOutputProvider value={bindings.output}>{panel}</PanelOutputProvider>
  panel = <PanelRemoteProvider value={bindings.remote}>{panel}</PanelRemoteProvider>
  panel = <PanelReferencesProvider value={bindings.references}>{panel}</PanelReferencesProvider>
  panel = <PanelBranchesProvider value={bindings.branches}>{panel}</PanelBranchesProvider>
  panel = <PanelCommitMenuProvider value={bindings.commitMenu}>{panel}</PanelCommitMenuProvider>
  panel = <PanelChangeActionsProvider value={bindings.actions}>{panel}</PanelChangeActionsProvider>
  panel = <PanelMenuProvider value={bindings.menu}>{panel}</PanelMenuProvider>
  panel = (
    <PanelRepositoryReadsProvider value={bindings.repositoryReads}>
      {panel}
    </PanelRepositoryReadsProvider>
  )
  panel = <PanelPickerProvider value={bindings.picker}>{panel}</PanelPickerProvider>
  panel = <PanelRefreshProvider value={bindings.refresh}>{panel}</PanelRefreshProvider>
  panel = (
    <PanelSurfaceBindingProvider value={bindings.surface}>{panel}</PanelSurfaceBindingProvider>
  )
  panel = <PanelChangeViewProvider value={bindings.changeView}>{panel}</PanelChangeViewProvider>
  panel = <PanelLayoutProvider value={bindings.layout}>{panel}</PanelLayoutProvider>
  return <PanelStoreProvider store={store}>{panel}</PanelStoreProvider>
}
