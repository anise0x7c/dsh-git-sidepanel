/**
 * Focus origins for prompt focus restoration: the control or row that opened a
 * prompt, resolved through the panel menu that owns the focused menu item.
 */

/** Element that can take focus back after a prompt closes. */
export interface FocusTarget {
  /** Focus the target. */
  focus(): void
  /** Detached targets are skipped instead of stealing focus from nowhere. */
  readonly isConnected?: boolean
}

/** Return-focus getter of one open panel menu surface. */
const menuOrigins = new WeakMap<Element, () => HTMLElement | null>()

interface PendingRestore {
  readonly target: FocusTarget
  readonly canRestore: (() => boolean) | undefined
}

const pendingRestores: PendingRestore[] = []
let flushing = false

/**
 * Associate an open menu surface with the trigger that owns it, so an action
 * opened from a focused menu item returns to that trigger rather than to the
 * item that unmounts with the menu.
 * @param menu - the open `role="menu"` surface.
 * @param trigger - getter of the owning trigger element.
 * @returns cleanup that unregisters this association.
 */
export function registerMenuOrigin(menu: Element, trigger: () => HTMLElement | null): () => void {
  menuOrigins.set(menu, trigger)
  return () => {
    if (menuOrigins.get(menu) === trigger) menuOrigins.delete(menu)
  }
}

/**
 * Resolve the control that opened a prompt from the focused element.
 * @param active - focused element; defaults to the document's active element.
 * @returns the menu trigger or the focused element, or null for the body.
 */
export function resolveFocusOrigin(active?: Element | null): FocusTarget | null {
  if (typeof document === 'undefined') return null
  const current = active === undefined ? document.activeElement : active
  if (current === null || !(current instanceof Element)) return null
  let target: Element = current
  const menu = current.closest('[role="menu"]')
  if (menu !== null) {
    const lookup = menuOrigins.get(menu)
    if (lookup !== undefined) {
      const trigger = lookup()
      if (trigger !== null) target = trigger
    }
  }
  if (target === document.body || target === document.documentElement) return null
  const candidate = target as unknown as Partial<FocusTarget>
  if (typeof candidate.focus !== 'function') return null
  return candidate as FocusTarget
}

/** Whether focus currently rests inside an active (not leaving) prompt dialog. */
function isInsideLiveDialog(element: Element): boolean {
  const dialog = element.closest('[role="alertdialog"]')
  if (dialog === null) return false
  return dialog.closest('[inert], [aria-hidden="true"]') === null
}

/** Whether a target still sits in an inert or hidden background. */
function isInertTarget(target: FocusTarget): boolean {
  if (typeof document === 'undefined') return false
  return target instanceof Element && target.closest('[inert], [aria-hidden="true"]') !== null
}

/** Whether another live prompt currently owns the focused element. */
function ownsLiveDialogFocus(target: FocusTarget): boolean {
  if (typeof document === 'undefined') return false
  const active = document.activeElement
  if (!(active instanceof Element)) return false
  const targetElement = target instanceof Element ? target : null
  return active !== targetElement && isInsideLiveDialog(active)
}

/** Focus every pending target whose closing render has committed. */
function flushFocusRestores(): void {
  if (flushing) return
  flushing = true
  try {
    let index = 0
    while (index < pendingRestores.length) {
      const request = pendingRestores[index]
      if (request === undefined) break
      if (request.canRestore !== undefined && !request.canRestore()) {
        pendingRestores.splice(index, 1)
        continue
      }
      if (request.target.isConnected === false) {
        pendingRestores.splice(index, 1)
        continue
      }
      if (isInertTarget(request.target)) {
        // The closing render has not committed yet, or a newer prompt still
        // owns the inert background; wait for the prompt layer to flush.
        index += 1
        continue
      }
      if (ownsLiveDialogFocus(request.target)) {
        pendingRestores.splice(index, 1)
        continue
      }
      pendingRestores.splice(index, 1)
      request.target.focus()
    }
  } finally {
    flushing = false
  }
}

/**
 * Signal that the prompt layer's active state changed in a committed render.
 * Background attributes are already restored when this runs; pending focus
 * restorations that waited for the commit can now take their targets.
 */
export function promptActivityChanged(): void {
  flushFocusRestores()
}

/**
 * Restore focus after a prompt closes, once the closing render has committed.
 * A target that left the document, became inert, or would steal focus from a
 * newer live prompt is skipped.
 * @param target - origin captured when the prompt opened.
 * @param canRestore - optional mounted guard read when the microtask runs.
 */
export function restoreFocus(target: FocusTarget | null, canRestore?: () => boolean): void {
  if (target === null) return
  pendingRestores.push({ target, canRestore })
  queueMicrotask(() => {
    flushFocusRestores()
  })
}
