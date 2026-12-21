/**
 * Real DOM environment for the rendered-UI and loader tests.
 *
 * Each environment is one jsdom window with its document, constructors and
 * browser globals installed on `globalThis` for the lifetime of one harness.
 * Installing an environment records the previous descriptors, so restoring it
 * puts back the enclosing environment (or Node's own globals) exactly.
 */
import { JSDOM } from 'jsdom'

/** One installed browser environment and the disposer that restores globals. */
export interface BrowserEnvironment {
  readonly window: Window & typeof globalThis
  readonly document: Document
  /** Restore every global this environment installed. Idempotent. */
  restore(): void
}

/**
 * Give jsdom pointer capture the browser's per-element semantics.
 *
 * jsdom rejects `setPointerCapture` unless it has a native active pointer,
 * while the panel drives a drag through the pointer events a test dispatches.
 * @param window - jsdom window whose elements receive the calls.
 */
function installPointerCapture(window: Window & typeof globalThis): void {
  const captured = new WeakMap<Element, Set<number>>()
  const setFor = (element: Element): Set<number> => {
    let set = captured.get(element)
    if (set === undefined) {
      set = new Set<number>()
      captured.set(element, set)
    }
    return set
  }
  window.Element.prototype.setPointerCapture = function setPointerCapture(
    this: Element,
    pointerId: number,
  ): void {
    setFor(this).add(pointerId)
  }
  window.Element.prototype.releasePointerCapture = function releasePointerCapture(
    this: Element,
    pointerId: number,
  ): void {
    setFor(this).delete(pointerId)
  }
  window.Element.prototype.hasPointerCapture = function hasPointerCapture(
    this: Element,
    pointerId: number,
  ): boolean {
    return setFor(this).has(pointerId)
  }
}

/** Create and install one fresh jsdom document as the browser globals. */
export function createBrowserEnvironment(): BrowserEnvironment {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'http://localhost/',
    pretendToBeVisual: true,
  })
  const window = dom.window as unknown as Window & typeof globalThis
  installPointerCapture(window)

  const previous = new Map<string, PropertyDescriptor | undefined>()
  const globals = globalThis as unknown as Record<string, unknown>
  const install = (name: string, value: unknown): void => {
    if (!previous.has(name)) previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
      enumerable: true,
    })
  }

  // Install every DOM constructor and event class from the same window so
  // `instanceof` checks in ReactDOM and the plugin agree on one realm.
  for (const name of Object.getOwnPropertyNames(window)) {
    if (!/^[A-Z]/.test(name)) continue
    const value = (window as unknown as Record<string, unknown>)[name]
    if (typeof value === 'function') install(name, value)
  }
  install('window', window)
  install('document', window.document)
  install('navigator', window.navigator)
  install('localStorage', window.localStorage)
  install('getComputedStyle', (element: Element, pseudo?: string | null) =>
    window.getComputedStyle(element, pseudo),
  )
  install('requestAnimationFrame', (callback: FrameRequestCallback) =>
    window.requestAnimationFrame(callback),
  )
  install('cancelAnimationFrame', (handle: number) => window.cancelAnimationFrame(handle))
  // Some environments (and Node) define a few DOM names on the prototype;
  // the loop above already covered own names, and these two are commonly
  // checked by feature detection in the bundle.
  if (globals.DOMException === undefined) install('DOMException', window.DOMException)

  let restored = false
  return {
    window,
    document: window.document,
    restore(): void {
      if (restored) return
      restored = true
      for (const [name, descriptor] of [...previous].reverse()) {
        if (descriptor === undefined) {
          delete globals[name]
        } else {
          Object.defineProperty(globalThis, name, descriptor)
        }
      }
      previous.clear()
      // Close the window after globals are restored so timers/rAF it owns
      // do not keep the test process alive.
      window.close()
    },
  }
}
