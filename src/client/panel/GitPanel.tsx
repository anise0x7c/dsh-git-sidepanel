/** Compose the source-control tab for one Session. */
import * as React from 'react'
import type { CommandBus } from '../menu/bus.ts'
import type { Notify } from '../toast/notify.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../types/dsh.ts'
import type { ChangePreferenceSource } from './change-preference.ts'
import { usePanelCommands } from './hooks/usePanelCommands.ts'
import { usePanelRuntime } from './hooks/usePanelRuntime.ts'
import { usePanelScm } from './hooks/usePanelScm.ts'
import { createPanelPresentation } from './panel-presentation.ts'
import { createPanelRequests } from './panel-requests.ts'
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
  const { sessionId, t, notify, commands } = props
  const runtime = usePanelRuntime(props)
  const { refs, layout, surfaces, changeView, repository, operations, cards, closePicker } = runtime
  const requests = createPanelRequests({
    refs,
    surfaces,
    dispatch: surfaces.dispatch,
    actions: operations.actions,
    repositories: repository.repositories,
    loadStatus: repository.statusState.loadStatus,
    reloadHistory: repository.reloadHistory,
    card: surfaces.state.card,
    details: cards.details,
    output: cards.output,
  })
  usePanelCommands({
    sessionId,
    t,
    notify,
    commands,
    refs,
    repository,
    operations,
    cards,
    surfaces,
    requests,
  })
  const scm = usePanelScm({
    t,
    refs,
    repository,
    operations,
    changeView,
    views: layout.views,
    surfaces,
    requests,
  })
  const presentation = createPanelPresentation({
    sessionId,
    t,
    layout,
    repository,
    operations,
    closePicker,
  })
  return (
    <div className='dshgg-root' data-dsh-git-sidepanel='' ref={runtime.root}>
      <PanelHeader t={t} runtime={runtime} presentation={presentation} requests={requests} />
      <PanelStageContent
        t={t}
        runtime={runtime}
        scm={scm}
        presentation={presentation}
        requests={requests}
      />
      <PanelPrompts
        t={t}
        runtime={runtime}
        scm={scm}
        presentation={presentation}
        requests={requests}
      />
    </div>
  )
}
