/**
 * The Workspace pane of the panel split: the collapsible Workspace section,
 * its nested change groups and the Source Control menu in its header.
 */

import * as React from 'react'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { ChangeEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ChangeGroups } from '../change-groups.ts'
import type { ChangeActionsState } from '../hooks/useChangeActions.ts'
import type { ChangeViewState } from '../hooks/useChangeView.ts'
import type { PanelFoldState } from '../hooks/usePanelLayout.ts'
import type { MenuTargetFactories } from '../menu.ts'
import { ScmToolbar } from './ScmToolbar.tsx'
import type { ScmMenuRowsProps } from './scm-menu-types.ts'
import { WorkspaceSection } from './WorkspaceSection.tsx'

/** Props of the Workspace pane component. */
export interface PanelWorkspaceProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Folded state of both split panes. */
  readonly fold: PanelFoldState
  /** Open state per section id. */
  readonly openSections: Readonly<Record<string, boolean>>
  /** Toggle one section by id. */
  readonly onToggleSection: (id: string) => void
  /** Toggle the Workspace section. */
  readonly onToggle: () => void
  /** Repository exists and has no changes. */
  readonly clean: boolean
  /** Untracked rows were collapsed by the Host's output limit. */
  readonly untrackedCollapsed: boolean
  /** The three sorted change groups. */
  readonly groups: ChangeGroups
  /** File view, sort and collapsed folder state. */
  readonly changeView: ChangeViewState
  /** Source Control menu row data owned by the panel. */
  readonly scmMenu: ScmMenuRowsProps
  /** Whether the Workspace Source Control menu is open. */
  readonly scmOpen: boolean
  /** Open or close the Workspace Source Control menu. */
  readonly onScmOpenChange: (open: boolean) => void
  /** A write is running. */
  readonly busy: boolean
  /** The repository exists and no write is running. */
  readonly canAct: boolean
  /** Stage file entries. */
  readonly onStage: ChangeActionsState['stage']
  /** Unstage file entries. */
  readonly onUnstage: ChangeActionsState['unstage']
  /** Open one file's diff. */
  readonly onOpenDiff: (entry: ChangeEntry, mode: 'staged' | 'changes') => void
  /** Ask to discard one entry. */
  readonly onDiscard: (entry: ChangeEntry) => void
  /** Ask to discard every changed entry. */
  readonly onDiscardAll: () => void
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Panel menu target factories. */
  readonly targets: MenuTargetFactories
}

/**
 * Render the Workspace pane with its Source Control menu.
 * @param props - change groups, view state, menu state and callbacks.
 * @returns the Workspace pane section.
 */
export function PanelWorkspace(props: PanelWorkspaceProps): React.ReactElement {
  const { t, groups, changeView, fold } = props
  return (
    <WorkspaceSection
      t={t}
      open={!fold.workspaceCollapsed}
      retainBody={fold.workspaceRetainBody}
      onToggle={props.onToggle}
      clean={props.clean}
      untrackedCollapsed={props.untrackedCollapsed}
      mergeRows={groups.mergeRows}
      stagedRows={groups.stagedRows}
      changedRows={groups.changedRows}
      view={changeView.view}
      sort={changeView.sort}
      collapsedFolders={changeView.collapsedFolders}
      onToggleFolder={changeView.toggleFolder}
      scmMenu={
        <ScmToolbar {...props.scmMenu} open={props.scmOpen} onOpenChange={props.onScmOpenChange} />
      }
      openSections={props.openSections}
      foldBodies={fold.groupRetainBody}
      busy={props.busy}
      canAct={props.canAct}
      onToggleSection={props.onToggleSection}
      onStage={props.onStage}
      onUnstage={props.onUnstage}
      onOpenDiff={props.onOpenDiff}
      onDiscard={props.onDiscard}
      onDiscardAll={props.onDiscardAll}
      menuTrigger={props.menuTrigger}
      sectionTarget={props.targets.sectionTarget}
      rowTarget={props.targets.rowTarget}
    />
  )
}
