/**
 * The Workspace pane of the panel split: the collapsible Workspace section,
 * one block per selected repository (its commit box and change groups), and
 * the Source Control menu in the section header.
 */

import type { RefObject } from 'react'
import * as React from 'react'
import type { MenuTriggerFactory } from '../../menu/trigger.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ChangeViewState } from '../hooks/useChangeView.ts'
import type { PanelFoldState } from '../hooks/usePanelLayout.ts'
import type { WorkspaceRepositoryView } from '../hooks/useRepositoryView.ts'
import type { MenuTargetFactories } from '../menu.ts'
import type { PanelMenuKind } from '../surfaces.ts'
import { ScmToolbar } from './ScmToolbar.tsx'
import type { ScmMenuRowsProps } from './scm-menu-types.ts'
import { WorkspaceRepository, type WorkspaceRepositoryActions } from './WorkspaceRepository.tsx'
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
  /** Selected repositories in display order. */
  readonly repositories: readonly WorkspaceRepositoryView[]
  /** File view, sort and collapsed folder state. */
  readonly changeView: ChangeViewState
  /** Scoped repository actions for every block. */
  readonly actions: WorkspaceRepositoryActions
  /** The panel's currently open menu, if any. */
  readonly menu: PanelMenuKind | null
  /** Repository whose commit action menu is open, or null for the active one. */
  readonly commitMenuKey: string | null
  /** Shared commit action menu wrapper ref. */
  readonly commitMenuWrapRef: RefObject<HTMLDivElement | null>
  /** Shared commit action menu trigger ref. */
  readonly commitMenuTriggerRef: RefObject<HTMLButtonElement | null>
  /** Clean-workspace sync action of the active repository. */
  readonly activeSync: {
    readonly syncCount: number
    readonly onSync: () => void
    readonly canPush: boolean
  }
  /** Source Control menu row data owned by the panel. */
  readonly scmMenu: ScmMenuRowsProps
  /** Whether the Workspace Source Control menu is open. */
  readonly scmOpen: boolean
  /** Open or close the Workspace Source Control menu. */
  readonly onScmOpenChange: (open: boolean) => void
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Panel menu target factories. */
  readonly targets: MenuTargetFactories
}

/**
 * Render the Workspace pane with one block per selected repository.
 * @param props - repository views, actions, menu state and callbacks.
 * @returns the Workspace pane section.
 */
export function PanelWorkspace(props: PanelWorkspaceProps): React.ReactElement {
  const { t, fold, changeView } = props
  const activeKey = props.repositories.find((view) => view.isActive)?.key ?? null
  const menuOwner = props.commitMenuKey ?? activeKey
  const suggestionOwner = props.repositories.find((view) => view.suggesting)?.key ?? null
  return (
    <WorkspaceSection
      t={t}
      open={!fold.workspaceCollapsed}
      retainBody={fold.workspaceRetainBody}
      onToggle={props.onToggle}
      scmMenu={
        <ScmToolbar {...props.scmMenu} open={props.scmOpen} onOpenChange={props.onScmOpenChange} />
      }
    >
      {props.repositories.map((view) => (
        <WorkspaceRepository
          key={view.key}
          t={t}
          view={view}
          showHeader={props.repositories.length > 1}
          openSections={props.openSections}
          onToggleSection={props.onToggleSection}
          foldBodies={fold.groupRetainBody}
          changeView={changeView}
          actions={props.actions}
          commitMenuOpen={props.menu === 'commit' && menuOwner === view.key}
          commitMenuWrapRef={props.commitMenuWrapRef}
          commitMenuTriggerRef={props.commitMenuTriggerRef}
          activeSync={props.activeSync}
          canSuggest={
            view.files.length > 0 && (suggestionOwner === null || suggestionOwner === view.key)
          }
          menuTrigger={props.menuTrigger}
          sectionTarget={(section) => props.targets.sectionTarget(section, view.key)}
          rowTarget={(kind, detail) =>
            props.targets.rowTarget(kind, { ...detail, repoKey: view.key })
          }
        />
      ))}
    </WorkspaceSection>
  )
}
