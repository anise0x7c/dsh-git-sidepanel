/**
 * Real ReactDOM harness for the rendered-UI tests.
 *
 * Each harness owns one jsdom document, one ReactDOM root mounted into it,
 * deterministic timer and fetch globals, and a mutation observer that lets
 * `flush` wait for render/effect work. Components run on real React 19 hooks,
 * effects, context, event delegation and DOM focus; the harness only creates
 * browser events and reads the resulting DOM through `TestElement` wrappers.
 */
import * as React from 'react'
import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { type BrowserEnvironment, createBrowserEnvironment } from './browser-dom.ts'
import { focusedDomElement, markHarnessRoot, unwrapElement, wrapElement } from './dom-element.ts'
import type {
  FetchResponseLike,
  HarnessOptions,
  TestComponent,
  TestElement,
  TestEvent,
  TestEventHandler,
  TestHarness,
  TestNode,
  TestPointerPhase,
  TestProps,
  TestScrollMetrics,
} from './types.ts'

// ReactDOM decides at module evaluation whether it runs in a browser and
// whether native `input` events are supported. Load it against a real jsdom
// document once, then restore the enclosing globals so every harness can own
// its own fresh document.
const reactDomBootstrap =
  typeof window === 'undefined' || typeof document === 'undefined'
    ? createBrowserEnvironment()
    : null
let createRootModule: typeof import('react-dom/client')
try {
  createRootModule = await import('react-dom/client')
} finally {
  reactDomBootstrap?.restore()
}
const createRoot = createRootModule.createRoot

/** Captured before any harness replaces the timer globals. */
const realSetTimeout = globalThis.setTimeout.bind(globalThis)

/** One timer registry the harness drives deterministically. */
interface TimerBook {
  readonly intervals: Map<number, () => void>
  readonly timeouts: Map<number, () => void>
}

/** One event the harness dispatches into the real DOM. */
interface EventHooks {
  readonly preventDefault?: TestEventHandler | undefined
  readonly stopPropagation?: TestEventHandler | undefined
  readonly defaultPrevented?: boolean | undefined
}

/** Read a saved global descriptor pair for exact restoration. */
interface SavedGlobals {
  readonly timeout: PropertyDescriptor | undefined
  readonly clearTimeout: PropertyDescriptor | undefined
  readonly interval: PropertyDescriptor | undefined
  readonly clearInterval: PropertyDescriptor | undefined
  readonly fetch: PropertyDescriptor | undefined
  readonly actEnvironment: PropertyDescriptor | undefined
}

/** Restore one global own-property descriptor exactly. */
function restoreDescriptor(name: string, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor === undefined) {
    delete (globalThis as unknown as Record<string, unknown>)[name]
  } else {
    Object.defineProperty(globalThis, name, descriptor)
  }
}

/** Install one value as a writable configurable global. */
function defineGlobal(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  })
}

/** Override an event's stop/prevent methods so tests can observe them too. */
function hookEvent<Event extends globalThis.Event>(event: Event, hooks: EventHooks): Event {
  if (hooks.defaultPrevented === true) {
    const prevent = event.preventDefault
    prevent.call(event)
  }
  if (typeof hooks.preventDefault === 'function') {
    const nativePrevent = event.preventDefault
    const callback = hooks.preventDefault
    event.preventDefault = function preventDefault(this: Event): void {
      nativePrevent.call(this)
      callback(event as unknown as TestEvent)
    }
  }
  if (typeof hooks.stopPropagation === 'function') {
    const nativeStop = event.stopPropagation
    const callback = hooks.stopPropagation
    event.stopPropagation = function stopPropagation(this: Event): void {
      nativeStop.call(this)
      callback(event as unknown as TestEvent)
    }
  }
  return event
}

/** Dispatch one real DOM event inside an act scope. */
function dispatch<Event extends globalThis.Event>(
  dom: Element,
  event: Event,
  hooks: EventHooks = {},
): Event {
  const prepared = hookEvent(event, hooks)
  act(() => {
    dom.dispatchEvent(prepared)
  })
  return prepared
}

/** Whether a control is natively disabled for pointer/keyboard activation. */
function isDisabledControl(dom: Element): boolean {
  const tag = dom.tagName.toLowerCase()
  if (!['button', 'fieldset', 'input', 'optgroup', 'option', 'select', 'textarea'].includes(tag)) {
    return false
  }
  return (dom as HTMLButtonElement).disabled === true
}

/** Whether a value is a non-empty string. */
function isString(value: unknown): value is string {
  return typeof value === 'string'
}

/** Apply a value through the native prototype setter React tracks. */
function setNativeValue(element: Element, value: string): void {
  let prototype: object | null = Object.getPrototypeOf(element)
  while (prototype !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
    if (descriptor?.set !== undefined) {
      descriptor.set.call(element, value)
      return
    }
    prototype = Object.getPrototypeOf(prototype)
  }
  ;(element as HTMLInputElement).value = value
}

/**
 * Create one ReactDOM-backed test harness.
 * @param options - initial component, props and fetch double.
 * @returns the harness API.
 */
export function createHarness(options: HarnessOptions): TestHarness {
  let component: TestComponent | null = options.component
  let props: TestProps = options.props
  let disposed = false

  const environment: BrowserEnvironment = createBrowserEnvironment()
  const document = environment.document
  const window = environment.window
  const saved: SavedGlobals = {
    timeout: Object.getOwnPropertyDescriptor(globalThis, 'setTimeout'),
    clearTimeout: Object.getOwnPropertyDescriptor(globalThis, 'clearTimeout'),
    interval: Object.getOwnPropertyDescriptor(globalThis, 'setInterval'),
    clearInterval: Object.getOwnPropertyDescriptor(globalThis, 'clearInterval'),
    fetch: Object.getOwnPropertyDescriptor(globalThis, 'fetch'),
    actEnvironment: Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'),
  }

  const timers: TimerBook = { intervals: new Map(), timeouts: new Map() }
  let timerId = 0
  defineGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  defineGlobal('setInterval', (callback: () => void): number => {
    const id = ++timerId
    timers.intervals.set(id, callback)
    return id
  })
  defineGlobal('clearInterval', (id: unknown): void => {
    timers.intervals.delete(id as number)
  })
  defineGlobal('setTimeout', (callback: () => void): number => {
    const id = ++timerId
    timers.timeouts.set(id, callback)
    return id
  })
  defineGlobal('clearTimeout', (id: unknown): void => {
    timers.timeouts.delete(id as number)
  })
  defineGlobal('fetch', options.fetch)

  const container = document.createElement('div')
  container.setAttribute('data-test-harness', '')
  markHarnessRoot(container)
  document.body.appendChild(container)
  let root: Root | null = createRoot(container)

  let mutations = 0
  const observer = new window.MutationObserver((records) => {
    mutations += records.length
  })
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  })

  function takeMutations(): number {
    mutations += observer.takeRecords().length
    const count = mutations
    mutations = 0
    return count
  }

  /** Let real microtasks, fetch continuations and React work run a few turns. */
  async function settle(): Promise<void> {
    for (let turn = 0; turn < 4; turn += 1) {
      await new Promise<void>((resolve) => {
        realSetTimeout(resolve, 0)
      })
    }
  }

  async function render(): Promise<TestNode> {
    if (disposed || component === null || root === null) return null
    const mountedComponent = component
    const mountedProps = props
    takeMutations()
    await act(async () => {
      root?.render(createElement(mountedComponent, mountedProps))
      await settle()
    })
    for (let round = 0; round < 10 && takeMutations() > 0; round += 1) {
      await act(async () => {
        await settle()
      })
    }
    return null
  }

  async function flush(): Promise<TestNode> {
    if (disposed) {
      await settle()
      return null
    }
    takeMutations()
    for (let round = 0; round < 12; round += 1) {
      await act(async () => {
        await settle()
      })
      if (takeMutations() === 0) break
    }
    return null
  }

  function findAll(predicate: (element: TestElement) => boolean): TestElement[] {
    const found: TestElement[] = []
    const visit = (node: Node): void => {
      if (node.nodeType !== 1) return
      const element = wrapElement(node as Element)
      if (predicate(element)) found.push(element)
      for (const child of Array.from(node.childNodes)) visit(child)
    }
    for (const child of Array.from(container.childNodes)) visit(child)
    return found
  }

  function text(): string {
    const parts: string[] = []
    const walk = (node: Node): void => {
      if (node.nodeType === 3) {
        const value = (node as Text).data
        if (value !== '') parts.push(value)
        return
      }
      if (node.nodeType !== 1) return
      for (const child of Array.from(node.childNodes)) walk(child)
    }
    for (const child of Array.from(container.childNodes)) walk(child)
    return parts.join(' ')
  }

  function click(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no onClick handler')
    if (isDisabledControl(dom)) return undefined
    return dispatch(
      dom,
      new window.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: typeof event.button === 'number' ? event.button : 0,
        buttons: typeof event.buttons === 'number' ? event.buttons : 1,
        clientX: event.clientX ?? 0,
        clientY: event.clientY ?? 0,
        ctrlKey: event.ctrlKey === true,
        altKey: event.altKey === true,
        metaKey: event.metaKey === true,
        shiftKey: event.shiftKey === true,
        detail: 1,
      }),
      event,
    )
  }

  function contextmenu(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no onContextMenu handler')
    if (isDisabledControl(dom)) return undefined
    return dispatch(
      dom,
      new window.MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        buttons: 2,
        clientX: event.clientX ?? 0,
        clientY: event.clientY ?? 0,
        ctrlKey: event.ctrlKey === true,
        altKey: event.altKey === true,
        metaKey: event.metaKey === true,
        shiftKey: event.shiftKey === true,
      }),
      event,
    )
  }

  function keydown(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no onKeyDown handler')
    if (isDisabledControl(dom)) return undefined
    const init: KeyboardEventInit = {
      key: isString(event.key) ? event.key : '',
      bubbles: true,
      cancelable: true,
      repeat: event.repeat === true,
      ctrlKey: event.ctrlKey === true,
      altKey: event.altKey === true,
      metaKey: event.metaKey === true,
      shiftKey: event.shiftKey === true,
      isComposing: event.nativeEvent?.isComposing === true,
    }
    return dispatch(dom, new window.KeyboardEvent('keydown', init), event)
  }

  function change(element: TestElement | undefined, value: string | boolean): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no onChange handler')
    const tag = dom.tagName.toLowerCase()
    let result: unknown
    act(() => {
      if (tag === 'input') {
        const input = dom as HTMLInputElement
        if (input.type === 'radio') {
          if (!input.checked) input.click()
          result = undefined
          return
        }
        if (input.type === 'checkbox') {
          const want = value === true || value === 'true'
          if (input.checked !== want) input.click()
          result = undefined
          return
        }
        setNativeValue(input, String(value))
        result = input.dispatchEvent(
          new window.InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertText',
            data: String(value),
          }),
        )
        return
      }
      if (tag === 'textarea') {
        const textarea = dom as HTMLTextAreaElement
        setNativeValue(textarea, String(value))
        result = textarea.dispatchEvent(
          new window.InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertText',
            data: String(value),
          }),
        )
        return
      }
      if (tag === 'select') {
        const select = dom as HTMLSelectElement
        setNativeValue(select, String(value))
        result = select.dispatchEvent(new window.Event('change', { bubbles: true }))
        return
      }
      throw new Error('element has no onChange handler')
    })
    return result
  }

  function pointer(
    element: TestElement | undefined,
    phase: TestPointerPhase,
    event: Partial<TestEvent> = {},
  ): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no pointer handler')
    const type = {
      down: 'pointerdown',
      move: 'pointermove',
      up: 'pointerup',
      cancel: 'pointercancel',
    }[phase]
    const init: PointerEventInit = {
      bubbles: true,
      cancelable: true,
      pointerId: typeof event.pointerId === 'number' ? event.pointerId : 1,
      clientX: event.clientX ?? 0,
      clientY: event.clientY ?? 0,
      button: phase === 'move' ? -1 : 0,
      buttons: phase === 'up' || phase === 'cancel' ? 0 : 1,
      ctrlKey: event.ctrlKey === true,
      altKey: event.altKey === true,
      metaKey: event.metaKey === true,
      shiftKey: event.shiftKey === true,
    }
    return dispatch(dom, new window.PointerEvent(type, init), event)
  }

  function scroll(element: TestElement | undefined, metrics: TestScrollMetrics): unknown {
    const dom = unwrapElement(element)
    if (dom === null) throw new Error('element has no onScroll handler')
    Object.defineProperties(dom, {
      scrollTop: { value: metrics.scrollTop, writable: true, configurable: true },
      clientHeight: { value: metrics.clientHeight, writable: true, configurable: true },
      scrollHeight: { value: metrics.scrollHeight, writable: true, configurable: true },
    })
    return dispatch(dom, new window.Event('scroll', { bubbles: true, cancelable: false }))
  }

  function mouseEnter(element: TestElement | undefined): void {
    const dom = unwrapElement(element)
    if (dom === null) return
    dispatch(
      dom,
      new window.MouseEvent('mouseover', {
        bubbles: true,
        cancelable: true,
        relatedTarget: null,
      }),
    )
  }

  function mouseLeave(element: TestElement | undefined): void {
    const dom = unwrapElement(element)
    if (dom === null) return
    dispatch(
      dom,
      new window.MouseEvent('mouseout', {
        bubbles: true,
        cancelable: true,
        relatedTarget: null,
      }),
    )
  }

  function focus(element: TestElement | undefined): void {
    const dom = unwrapElement(element)
    if (dom === null) return
    act(() => {
      ;(dom as HTMLElement).focus()
    })
  }

  function blur(element: TestElement | undefined): void {
    const dom = unwrapElement(element)
    if (dom === null) return
    act(() => {
      ;(dom as HTMLElement).blur()
    })
  }

  function activeElement(): TestElement | null {
    return focusedDomElement(document)
  }

  /**
   * Run every pending interval callback once inside an act scope, as one
   * elapsed polling period would.
   */
  function runIntervals(): void {
    if (disposed) return
    const callbacks = [...timers.intervals.values()]
    act(() => {
      for (const callback of callbacks) callback()
    })
  }

  /**
   * Run every pending one-shot timeout once inside an act scope, as one
   * elapsed exit animation would.
   */
  function runTimeouts(): void {
    if (disposed) return
    const entries = [...timers.timeouts]
    act(() => {
      for (const [id, callback] of entries) {
        timers.timeouts.delete(id)
        callback()
      }
    })
  }

  async function dispose(): Promise<void> {
    if (disposed) return
    disposed = true
    observer.disconnect()
    const errors: unknown[] = []
    try {
      await act(async () => {
        root?.unmount()
      })
    } catch (error) {
      errors.push(error)
    } finally {
      root = null
      component = null
      timers.intervals.clear()
      timers.timeouts.clear()
      if (container.isConnected) container.remove()
      restoreDescriptor('setTimeout', saved.timeout)
      restoreDescriptor('clearTimeout', saved.clearTimeout)
      restoreDescriptor('setInterval', saved.interval)
      restoreDescriptor('clearInterval', saved.clearInterval)
      restoreDescriptor('fetch', saved.fetch)
      restoreDescriptor('IS_REACT_ACT_ENVIRONMENT', saved.actEnvironment)
      environment.restore()
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'harness unmount cleanup failed')
    }
  }

  const harness: TestHarness = {
    React,
    render,
    flush,
    findAll,
    text,
    click,
    contextmenu,
    keydown,
    change,
    pointer,
    scroll,
    mouseEnter,
    mouseLeave,
    focus,
    blur,
    activeElement,
    dispose,
    runIntervals,
    runTimeouts,
    setComponent(nextComponent: TestComponent, nextProps: TestProps): void {
      component = nextComponent
      props = nextProps
    },
    act<T>(callback: () => T): T {
      let result: T | undefined
      act(() => {
        result = callback()
      })
      return result as T
    },
  }
  return harness
}

/** Type guard for a fetch double response, kept beside the harness types. */
export type HarnessFetch = (url: string, init: { body: string }) => Promise<FetchResponseLike>
