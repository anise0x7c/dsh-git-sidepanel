/**
 * The Workspace header's view menu: the ellipsis button that drops the change
 * groups' file views and display order, drawn like the commit graph header's
 * remote overflow menu.
 *
 * The two views and the three orders sit in one Change view submenu, so the More
 * actions menu keeps one row per concern as it gains commands. The submenu
 * starts collapsed each time the menu opens. The trigger and its dropdown come
 * from the shared menu primitives, so the section header only has to place it
 * among its actions. The checked view and order are the ones the change groups
 * render now; choosing the active one again is a no-op that closes the menu.
 *
 * The order rows appear only once the panel wires `onSort`, so the menu keeps
 * working with the view-only props a caller may still pass.
 */

import type React from 'react'
import { createElement, useRef, useState } from 'react'
import type { ChangeSort, ChangeView } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { MenuDisclosure, MenuGroup, MenuItem, MoreActionsMenu } from '../menu-popover.ts'

const h = createElement

/** Display orders the submenu offers, in menu order. */
const SORT_ROWS: readonly { readonly sort: ChangeSort; readonly key: string }[] = [
  { sort: 'name', key: 'scm.sortName' },
  { sort: 'path', key: 'scm.sortPath' },
  { sort: 'status', key: 'scm.sortStatus' },
]

/** Props of the Workspace header's view menu. */
export interface ChangeViewMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** File view the change groups render. */
  readonly view: ChangeView
  /** Switch every change group to one file view. */
  readonly onChange: (view: ChangeView) => void
  /** Display order the change groups render; defaults to the path order. */
  readonly sort?: ChangeSort
  /** Switch every change group to one display order; the order rows stay hidden without it. */
  readonly onSort?: (sort: ChangeSort) => void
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
  /**
   * Switch the display order and close the menu.
   * @param sort - order to select.
   */
  const chooseSort = (sort: ChangeSort): void => {
    setMenuOpen(false)
    trigger.current?.focus()
    props.onSort?.(sort)
  }
  const sortRows =
    props.onSort === undefined
      ? []
      : SORT_ROWS.map((row) =>
          h(MenuItem, {
            key: row.sort,
            label: t(row.key),
            checked: (props.sort ?? 'path') === row.sort,
            onSelect: () => chooseSort(row.sort),
          }),
        )
  return h(
    MoreActionsMenu,
    {
      t,
      open,
      onOpenChange: setMenuOpen,
      wrapClassName: 'dshgg-viewWrap',
      menuClassName: 'dshgg-panelMenu',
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
            key: 'list',
            label: t('menu.viewList'),
            checked: props.view === 'list',
            onSelect: () => choose('list'),
          }),
          h(MenuItem, {
            key: 'tree',
            label: t('menu.viewTree'),
            checked: props.view === 'tree',
            onSelect: () => choose('tree'),
          }),
          ...sortRows,
        )
      : null,
  )
}
