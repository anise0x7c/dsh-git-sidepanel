/**
 * The Workspace header's Source Control menu: the shared More actions trigger
 * plus every row of the SCM menu.
 *
 * The toolbar is presentational. GitPanel owns one `useScmActions` and passes
 * its state here, so the menu rows and the prompt that a row opens share one
 * vocabulary. Every submenu expands in place (`MenuDisclosure`/`MenuGroup`),
 * remote and ref pickers add a second level inside their group, and a list that
 * is loading or failed shows a note instead of blocking the rest of the menu.
 */

import * as React from 'react'
import { cx } from '../../styles/cx.ts'
import menus from '../../styles/menus.module.css'
import { MoreActionsMenu } from '../menu-popover.tsx'
import { ScmMenuRows } from './ScmMenuRows.tsx'
import type { ScmMenuRowsProps } from './scm-menu-types.ts'

export type { ScmMenuRowsProps } from './scm-menu-types.ts'
export { ScmMenuRows }

/** Props of the Source Control toolbar menu. */
export interface ScmToolbarProps extends ScmMenuRowsProps {
  /** Whether the toolbar menu is open; the panel owns the surface. */
  readonly open: boolean
  /** Open or close the toolbar menu. */
  readonly onOpenChange: (open: boolean) => void
}

/**
 * Render the Source Control toolbar menu.
 * @param props - panel props and the action state GitPanel owns.
 * @returns the More actions trigger and, while open, the menu rows.
 */
export function ScmToolbar(props: ScmToolbarProps): React.ReactElement {
  const { open, onOpenChange, ...rows } = props
  return (
    <MoreActionsMenu
      t={props.t}
      open={open}
      onOpenChange={onOpenChange}
      wrapClassName={cx(menus.viewWrap)}
      menuClassName={cx(menus.panelMenu, menus.scmMenu)}
      floating
    >
      <ScmMenuRows {...rows} />
    </MoreActionsMenu>
  )
}
