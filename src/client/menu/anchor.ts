/**
 * Pure viewport placement for a popup that must escape a scrolling pane.
 *
 * Kept outside the menu component so the geometry can be tested without a DOM
 * or a stylesheet import.
 */

/** Rect a popup anchors below. */
export interface MenuAnchorRect {
  /** Bottom edge in viewport coordinates. */
  readonly bottom: number
  /** Right edge in viewport coordinates. */
  readonly right: number
  /** Trigger width. */
  readonly width: number
  /** Trigger height. */
  readonly height: number
}

/** Viewport a popup must fit inside. */
export interface MenuAnchorViewport {
  /** Viewport width. */
  readonly width: number
  /** Viewport height. */
  readonly height: number
}

/** Viewport position and height cap of one anchored popup. */
export interface MenuAnchor {
  /** Top edge. */
  readonly top: number
  /** Distance from the viewport's right edge. */
  readonly right: number
  /** Height cap, so the popup scrolls instead of crossing the viewport bottom. */
  readonly maxHeight: number
}

/**
 * Place a popup below its trigger and keep it inside the viewport.
 * @param rect - trigger rect in viewport coordinates.
 * @param viewport - viewport size.
 * @returns the anchor geometry, or undefined for a zero-size trigger.
 */
export function menuAnchor(
  rect: MenuAnchorRect,
  viewport: MenuAnchorViewport,
): MenuAnchor | undefined {
  if (rect.width === 0 && rect.height === 0) return undefined
  const top = rect.bottom + 6
  return {
    top,
    right: Math.max(8, viewport.width - rect.right),
    maxHeight: Math.max(160, viewport.height - top - 8),
  }
}
