/**
 * The Workspace section header and its body of selected repository blocks.
 * The header owns the Source Control menu; each repository block keeps its own
 * commit box, change groups, actions and menus.
 */

import * as React from 'react'
import chrome from '../../styles/chrome.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IndentGuidesGroupProvider } from '../IndentGuides.tsx'
import { Section } from '../Section.tsx'

/** Props of the Workspace section. */
export interface WorkspaceSectionProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the section body is expanded. */
  readonly open: boolean
  /** Keep the body mounted while the pane folds away. */
  readonly retainBody: boolean
  /** Source Control menu, rendered in the header's action area. */
  readonly scmMenu?: React.ReactNode
  /** Toggle the section. */
  readonly onToggle: () => void
  /** Selected repository blocks inside the Workspace. */
  readonly children?: React.ReactNode
}

/**
 * Render the Workspace section wrapper around its repository blocks.
 * @param props - workspace props.
 * @returns the Workspace section element.
 */
export function WorkspaceSection(props: WorkspaceSectionProps): React.ReactElement {
  const t = props.t
  const sectionRef = React.useRef<HTMLElement | null>(null)
  return (
    <IndentGuidesGroupProvider containerRef={sectionRef}>
      <Section
        id='workspace'
        title={t('sections.workspace')}
        containerRef={sectionRef}
        open={props.open}
        retainBody={props.retainBody}
        onToggle={props.onToggle}
        actions={props.scmMenu}
      >
        <div className={chrome.workspaceGroups}>{props.children}</div>
      </Section>
    </IndentGuidesGroupProvider>
  )
}
