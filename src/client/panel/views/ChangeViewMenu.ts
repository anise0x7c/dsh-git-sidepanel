/**
 * The Workspace header's view menu: the ellipsis button that drops the change
 * groups' file views, drawn like the commit graph header's remote overflow menu.
 *
 * The two views sit in a Change view submenu, so the More actions menu keeps one
 * row per concern as it gains commands. The submenu starts collapsed each time
 * the menu opens. The trigger and its dropdown come from the shared menu
 * primitives, so the section header only has to place it among its actions. The
 * checked view is the one the change groups render now; choosing it again is a
 * no-op that closes the menu.
 */

import type React from 'react'
import { createElement, useRef, useState } from 'react'
import type { ChangeView } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { MenuDisclosure, MenuGroup, MenuItem, MoreActionsMenu } from '../menu-popover.ts'

const h = createElement

/** Props of the Workspace header's view menu. */
export interface ChangeViewMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** File view the change groups render. */
  readonly view: ChangeView
  /** Switch every change group to one file view. */
  readonly onChange: (view: ChangeView) => void
}

/**
 * Render the Workspace header's view menu.
 * @param props - view-menu props.
 * @returns the trigger and, while it is open, its dropdown.
 */
export function ChangeViewMenu(props: ChangeViewMenuProps): React.ReactElement {
  const t = props.t
  const [open, setOpen] = useState(false)
  const [viewsOpen, setViewsOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement | null>(null)
  /**
   * Open or close the menu, collapsing the view submenu on the way out.
   * @param next - whether the menu should be open.
   */
  const setMenuOpen = (next: boolean): void => {
    setOpen(next)
    if (!next) setViewsOpen(false)
  }
  /**
   * Switch the file view and close the menu.
   * @param view - view to select.
   */
  const choose = (view: ChangeView): void => {
    setMenuOpen(false)
    trigger.current?.focus()
    props.onChange(view)
  }
  return h(
    MoreActionsMenu,
    {
      t,
      open,
      onOpenChange: setMenuOpen,
      wrapClassName: 'dshgg-viewWrap',
      triggerRef: trigger,
    },
    h(MenuDisclosure, {
      label: t('menu.view'),
      expanded: viewsOpen,
      onToggle: () => setViewsOpen((value) => !value),
    }),
    viewsOpen
      ? h(
          MenuGroup,
          { label: t('menu.view') },
          h(MenuItem, {
            label: t('menu.viewList'),
            checked: props.view === 'list',
            onSelect: () => choose('list'),
          }),
          h(MenuItem, {
            label: t('menu.viewTree'),
            checked: props.view === 'tree',
            onSelect: () => choose('tree'),
          }),
        )
      : null,
  )
}
