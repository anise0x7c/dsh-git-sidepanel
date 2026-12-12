/**
 * Escape dismissal for the panel's overlay card. The panel owns the close
 * intent; this hook only owns the document key listener, its focus and
 * obstruction guards, and the key's consumption while a card owns it.
 */

import type React from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { isMenuEscape } from '../menu-popover.tsx'

/** Inputs of {@link useCardEscape}. */
export interface UseCardEscapeOptions {
  /** Whether the panel's tab is visible; a hidden tab must not react to keys. */
  readonly visible: boolean
  /** Whether a card is logically open, not merely mounted for its exit motion. */
  readonly cardOpen: boolean
  /**
   * Whether a menu or prompt currently owns Escape. Passing it from committed
   * state keeps a menu's capture-phase close from also closing the card in the
   * same key press.
   */
  readonly obstructed: boolean
  /** Panel root; focus elsewhere (except the document body) leaves the card alone. */
  readonly root: React.RefObject<HTMLDivElement | null>
  /** Close the open card, like its back control. */
  readonly close: () => void
}

/**
 * Close the open card when Escape is pressed inside the visible panel.
 *
 * A handled key (`defaultPrevented`), a key a panel menu already used in its
 * capture phase, a prompt or menu that owns Escape, and a panel that is merely
 * visible or not focused are all left alone. The card only consumes the key
 * after every guard passes, and the listener is removed as soon as no card is
 * open.
 * @param options - hook inputs.
 */
export function useCardEscape(options: UseCardEscapeOptions): void {
  const { visible, cardOpen, obstructed, root, close } = options
  // The close callback may be recreated every render; the listener reads the
  // committed one instead of resubscribing for every new function identity.
  const closeRef = useRef(close)
  useLayoutEffect(() => {
    closeRef.current = close
  }, [close])

  useEffect(() => {
    if (!visible || !cardOpen) return undefined
    const closeOnEscape = (event: KeyboardEvent): void => {
      // A menu that closed during this key's capture phase already used it, and
      // a handled key belongs to whatever handled it; neither reaches the card.
      if (event.key !== 'Escape' || event.defaultPrevented || isMenuEscape(event)) return
      // The obstruction belongs to the listener's committed render. Reading it
      // from the closure (not a mutable ref) keeps a menu closed during this
      // key's capture phase from making the same key reach the card below.
      if (obstructed) return
      // A panel that is merely visible must not react to Escape pressed in
      // another pane. The focused body counts as in-panel because inerting the
      // underlay can move focus there.
      const focus = document.activeElement ?? event.target
      const rootElement = root.current
      const focusIsInside =
        focus === document.body ||
        (rootElement !== null && focus instanceof Element && rootElement.contains(focus))
      if (!focusIsInside && rootElement !== null) return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [visible, cardOpen, obstructed, root])
}
