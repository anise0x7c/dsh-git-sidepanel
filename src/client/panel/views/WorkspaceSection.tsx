/**
 * The Workspace section: the top-level working-tree section whose body holds the
 * nested change groups and, when the repository is clean, the clean-workspace
 * text. It owns the section header, including the Source Control menu; the
 * groups keep their own headers, counts, actions and menus.
 */

import * as React from 'react'
import chrome from '../../styles/chrome.module.css'
import states from '../../styles/states.module.css'
import { Section } from '../Section.tsx'
import type { ChangeGroupsProps } from './ChangeGroups.tsx'
import { ChangeGroups } from './ChangeGroups.tsx'

/** Props of the Workspace section. */
export interface WorkspaceSectionProps extends ChangeGroupsProps {
  /** Whether the section body is expanded. */
  readonly open: boolean
  /** Keep the body mounted while the pane folds away. */
  readonly retainBody: boolean
  /** Repository exists and has no changes. */
  readonly clean: boolean
  /** Untracked rows are a collapsed folder view because the list was too large. */
  readonly untrackedCollapsed?: boolean
  /** Source Control menu, rendered in the header's action area. */
  readonly scmMenu?: React.ReactNode
  /** Toggle the section. */
  readonly onToggle: () => void
}

/**
 * Render the Workspace section with its nested change groups.
 * @param props - workspace props.
 * @returns the Workspace section element.
 */
export function WorkspaceSection(props: WorkspaceSectionProps): React.ReactElement {
  const t = props.t
  const clean = props.clean ? (
    <div className={states.clean}>
      <span className={states.cleanTitle}>{t('clean.title')}</span>
      <span className={states.cleanDesc}>{t('clean.desc')}</span>
    </div>
  ) : null
  return (
    <Section
      id='workspace'
      title={t('sections.workspace')}
      open={props.open}
      retainBody={props.retainBody}
      onToggle={props.onToggle}
      // The Source Control menu sits among the header's actions, like the
      // commit graph header's remote controls.
      actions={props.scmMenu}
    >
      <div className={chrome.workspaceGroups}>
        {props.untrackedCollapsed === true ? (
          <div className={states.note}>{t('workspace.untrackedCollapsed')}</div>
        ) : null}
        <ChangeGroups {...props} />
        {clean}
      </div>
    </Section>
  )
}
