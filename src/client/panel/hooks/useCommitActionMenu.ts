/**
 * Commit action menu: the split commit button's dismissal (outside pointerdown,
 * Escape) for as long as the panel shows the dropdown open. The panel owns the
 * open state; this hook owns only the popup's wrapper ref. It owns no Git call.
 */

import type { MutableRefObject } from 'react'
import { useEffect, useRef } from 'react'
import { useMenuDismiss } from '../menu-popover.tsx'

/** Inputs of {@link useCommitActionMenu}. */
export interface UseCommitActionMenuOptions {
  /** Whether the commit action is available, so the menu may open. */
  readonly enabled: boolean
  /** Whether the panel shows the dropdown open. */
  readonly open: boolean
  /** Ask the panel to close the dropdown. */
  readonly closeMenu: () => void
}

/** State and handlers of the commit action menu. */
export interface CommitActionMenuState {
  /** Element the dropdown renders inside; a pointerdown outside it closes. */
  readonly wrap: MutableRefObject<HTMLDivElement | null>
  /** Element that receives focus again when Escape closes the menu. */
  readonly trigger: MutableRefObject<HTMLButtonElement | null>
}

/**
 * Manage the commit action menu's dismissal.
 * @param options - availability and the panel-owned open state.
 * @returns the popup wrapper ref.
 */
export function useCommitActionMenu(options: UseCommitActionMenuOptions): CommitActionMenuState {
  const { enabled, open, closeMenu } = options
  const wrap = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  useMenuDismiss({ open, wrapRef: wrap, onClose: closeMenu, focusRef: trigger })

  // An unavailable commit action owns the panel, so the menu does not stay open
  // over a running operation or an emptied message.
  useEffect(() => {
    if (!enabled) closeMenu()
  }, [enabled, closeMenu])

  return { wrap, trigger }
}
