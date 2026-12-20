/**
 * A tiny React renderer for tests.
 *
 * It implements just the hooks the Git bundle uses, resolves function
 * components recursively, and records effects so tests can mount a component,
 * flush its data effects, inspect the resolved element tree, and click handlers
 * without a browser or a React installation.
 *
 * It also keeps a small virtual DOM around the resolved tree: elements reuse
 * stable objects across renders, parent links and refs are attached, focus
 * moves through `document.activeElement`, and keyboard, click, context-menu and
 * pointer events bubble through ancestors and document listeners. Layout,
 * computed styles and real browser default actions stay out of scope.
 */
import type {
  HarnessOptions,
  HarnessReact,
  TestComponent,
  TestElement,
  TestEvent,
  TestEventHandler,
  TestEventTarget,
  TestHarness,
  TestNode,
  TestPointerPhase,
  TestProps,
  TestRect,
  TestScrollMetrics,
} from './types.ts'

const FRAGMENT = Symbol('Fragment')

/** Timer globals the harness overrides for one mount. */
interface TimerGlobals {
  setInterval(callback: () => void, delay?: number): unknown
  clearInterval(id: unknown): void
  setTimeout(callback: () => void, delay?: number): unknown
  clearTimeout(id: unknown): void
  fetch: HarnessOptions['fetch']
}

// Captured before any harness replaces the timer globals, so awaiting a real
// tick always works even after a test failed to dispose its harness.
const realSetTimeout = globalThis.setTimeout as unknown as (
  callback: () => void,
  delay?: number,
) => unknown
const timerGlobals = globalThis as unknown as TimerGlobals
const originalGlobals: TimerGlobals = {
  setInterval: globalThis.setInterval as unknown as TimerGlobals['setInterval'],
  clearInterval: globalThis.clearInterval as unknown as TimerGlobals['clearInterval'],
  setTimeout: globalThis.setTimeout as unknown as TimerGlobals['setTimeout'],
  clearTimeout: globalThis.clearTimeout as unknown as TimerGlobals['clearTimeout'],
  fetch: globalThis.fetch as unknown as TimerGlobals['fetch'],
}

/** One component render's hook cursor. */
interface RenderCursor {
  hooks: unknown[]
  index: number
  path: string
}

/** Cell a `useMemo`/`useCallback` comparison uses. */
interface DependencyCell<T> {
  deps: readonly unknown[] | undefined
  value: T | undefined
}

/** One queued effect callback. */
interface PendingEffect {
  path: string
  index: number
  callback: () => (() => void) | undefined
}

/** An element as produced by a render pass, before it is committed to a node. */
interface RawElement {
  type: unknown
  props: TestProps
  children: TestNode[]
}

/** Render-pass paths, kept off the public element tree. */
const rawPaths = new WeakMap<object, string>()

/** The browser-side state behind one rendered element. */
interface ElementState {
  path: string
  parent: TestElement | null
  connected: boolean
  document: object | null
  pointers: Set<number>
}

const elementStates = new WeakMap<TestElement, ElementState>()

/** Minimal DOM constructors so source checks such as `instanceof Element` pass. */
class VirtualNode {}
class VirtualElementBase extends VirtualNode {}
class VirtualHTMLElement extends VirtualElementBase {}

/** A listener the page registered through `document.addEventListener`. */
type DocumentListener = (event: TestEvent) => unknown

/** Listener sets for one event type on the shared document stand-in. */
interface DocumentListenerSets {
  capture: Set<DocumentListener>
  bubble: Set<DocumentListener>
}

/** State of one virtual document shared by the harnesses in a test process. */
interface DocumentRuntime {
  doc: object
  listeners: Map<string, DocumentListenerSets>
  activeElement: unknown
  body: unknown
}

const documentRuntimes = new WeakMap<object, DocumentRuntime>()

/** Internal event state used by bubbling and stopping. */
interface EventInternals {
  prevented: boolean
  propagationStopped: boolean
  immediateStopped: boolean
}

/** One built event plus its mutable controls. */
interface BuiltEvent {
  event: TestEvent
  internals: EventInternals
  explicitCurrentTarget: TestEventTarget | undefined
}

/** Options for dispatching one element event. */
interface DispatchOptions {
  defaults?: Record<string, unknown>
  document?: boolean
  suppressDisabled?: boolean
}

/** Whether a value is a non-null object. */
function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

/** Whether a node is an element-like object with type, props and children. */
function isElementObject(node: unknown): node is RawElement {
  return (
    isObject(node) &&
    !Array.isArray(node) &&
    'type' in node &&
    'props' in node &&
    'children' in node
  )
}

/** Narrow a rendered node to a committed element object. */
function isTestElement(node: TestNode): node is TestElement {
  return isElementObject(node)
}

/** Read one element's state, if it is still a harness node. */
function stateOf(element: TestElement): ElementState | undefined {
  return elementStates.get(element)
}

/** The global document stand-in, when one has been installed. */
function currentDocumentObject(): object | null {
  const doc = (globalThis as unknown as { document?: unknown }).document
  return isObject(doc) ? doc : null
}

/** Read the capture flag from a DOM listener options argument. */
function captureFlag(options: unknown): boolean {
  if (typeof options === 'boolean') return options
  return (
    isObject(options) && 'capture' in options && (options as { capture?: unknown }).capture === true
  )
}

/** Install the minimal globals source code probes before touching the DOM. */
function installBrowserProbeGlobals(): void {
  const globals = globalThis as unknown as Record<string, unknown>
  if (globals.Node === undefined) globals.Node = VirtualNode
  if (globals.Element === undefined) globals.Element = VirtualElementBase
  if (globals.HTMLElement === undefined) globals.HTMLElement = VirtualHTMLElement
  if (typeof globals.getComputedStyle !== 'function') {
    globals.getComputedStyle = () => ({
      lineHeight: '20px',
      fontSize: '13px',
      paddingTop: '6px',
      paddingBottom: '6px',
      borderTopWidth: '0.5px',
      borderBottomWidth: '0.5px',
    })
  }
}

/**
 * Bind the shared document stand-in once: listeners become dispatchable,
 * `activeElement` and `body` exist, and the DOM constructors are installed.
 * @param doc - document object installed by the test harness.
 * @returns the document runtime.
 */
function ensureDocumentRuntime(doc: object): DocumentRuntime {
  const existing = documentRuntimes.get(doc)
  if (existing !== undefined) return existing
  installBrowserProbeGlobals()

  const bodyState: ElementState = {
    path: '#document-body',
    parent: null,
    connected: true,
    document: doc,
    pointers: new Set(),
  }
  const body = new VirtualElement('body', {}, [], bodyState)
  const runtime: DocumentRuntime = {
    doc,
    listeners: new Map(),
    activeElement: body,
    body,
  }
  documentRuntimes.set(doc, runtime)

  const record = doc as {
    body?: unknown
    activeElement?: unknown
    addEventListener?: (...args: unknown[]) => unknown
    removeEventListener?: (...args: unknown[]) => unknown
  }
  if (record.body !== undefined && record.body !== null) {
    runtime.body = record.body
    runtime.activeElement = record.body
  } else {
    record.body = body
  }
  const descriptor = Object.getOwnPropertyDescriptor(doc, 'activeElement')
  if (descriptor !== undefined && 'value' in descriptor && descriptor.value !== undefined) {
    runtime.activeElement = descriptor.value
  }
  Object.defineProperty(doc, 'activeElement', {
    configurable: true,
    enumerable: true,
    get: () => runtime.activeElement,
    set: (value: unknown) => {
      runtime.activeElement = value
    },
  })

  const previousAdd =
    typeof record.addEventListener === 'function'
      ? (record.addEventListener.bind(doc) as (...args: unknown[]) => unknown)
      : undefined
  const previousRemove =
    typeof record.removeEventListener === 'function'
      ? (record.removeEventListener.bind(doc) as (...args: unknown[]) => unknown)
      : undefined
  record.addEventListener = (type: unknown, listener: unknown, options?: unknown): void => {
    if (typeof type === 'string' && typeof listener === 'function') {
      let sets = runtime.listeners.get(type)
      if (sets === undefined) {
        sets = { capture: new Set(), bubble: new Set() }
        runtime.listeners.set(type, sets)
      }
      const set = captureFlag(options) ? sets.capture : sets.bubble
      set.add(listener as DocumentListener)
    }
    previousAdd?.(type, listener, options)
  }
  record.removeEventListener = (type: unknown, listener: unknown, options?: unknown): void => {
    if (typeof type === 'string' && typeof listener === 'function') {
      const sets = runtime.listeners.get(type)
      if (sets !== undefined) {
        const set = captureFlag(options) ? sets.capture : sets.bubble
        set.delete(listener as DocumentListener)
      }
    }
    previousRemove?.(type, listener, options)
  }
  return runtime
}

/** Forward every document listener for one phase. */
function runDocumentListeners(
  runtime: DocumentRuntime,
  type: string,
  phase: 'capture' | 'bubble',
  event: TestEvent,
  internals: EventInternals,
): void {
  const sets = runtime.listeners.get(type)
  if (sets === undefined) return
  const listeners = phase === 'capture' ? sets.capture : sets.bubble
  for (const listener of [...listeners]) {
    if (internals.immediateStopped) break
    listener(event)
  }
}

/** Build one event object with bubbling controls, honoring test overrides. */
function buildEvent(
  target: unknown,
  defaults: Record<string, unknown>,
  init: Partial<TestEvent>,
): BuiltEvent {
  const userPrevent = typeof init.preventDefault === 'function' ? init.preventDefault : undefined
  const userStop = typeof init.stopPropagation === 'function' ? init.stopPropagation : undefined
  const userStopImmediate =
    typeof init.stopImmediatePropagation === 'function' ? init.stopImmediatePropagation : undefined
  const hasExplicitTarget = Object.hasOwn(init, 'target')
  const explicitCurrentTarget =
    Object.hasOwn(init, 'currentTarget') && init.currentTarget !== undefined
      ? init.currentTarget
      : undefined
  const internals: EventInternals = {
    prevented: init.defaultPrevented === true,
    propagationStopped: false,
    immediateStopped: false,
  }
  const event = { ...defaults, ...init } as TestEvent & Record<string, unknown>
  event.target = hasExplicitTarget ? init.target : target
  if (explicitCurrentTarget !== undefined) event.currentTarget = explicitCurrentTarget
  else if (isObject(target)) event.currentTarget = target as unknown as TestEventTarget
  Object.defineProperty(event, 'defaultPrevented', {
    configurable: true,
    enumerable: true,
    get: () => internals.prevented,
  })
  event.preventDefault = () => {
    internals.prevented = true
    userPrevent?.()
  }
  event.stopPropagation = () => {
    internals.propagationStopped = true
    userStop?.()
  }
  event.stopImmediatePropagation = () => {
    internals.propagationStopped = true
    internals.immediateStopped = true
    userStopImmediate?.()
  }
  return { event, internals, explicitCurrentTarget }
}

/** Walk from one element through its rendered ancestors. */
function elementChain(element: TestElement): TestElement[] {
  const chain: TestElement[] = []
  const seen = new Set<unknown>()
  let current: unknown = element
  while (isObject(current) && !Array.isArray(current) && !seen.has(current)) {
    seen.add(current)
    const node = current as TestElement
    chain.push(node)
    const state = elementStates.get(node)
    if (state === undefined) break
    current = state.parent
  }
  return chain
}

/** Whether a target control is disabled for interaction. */
function isDisabledControl(element: TestElement): boolean {
  const tag = element.type
  const control =
    tag === 'button' ||
    tag === 'input' ||
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'option'
  return control && element.props.disabled === true
}

/** Whether an element can currently take focus. */
function isFocusable(element: TestElement): boolean {
  const state = elementStates.get(element)
  if (state === undefined || !state.connected) return false
  let current: TestElement | null = element
  while (current !== null) {
    if (isDisabledControl(current)) return false
    if (current.type === 'fieldset' && current.props.disabled === true) return false
    if (current.props.hidden === true) return false
    const inert = current.props.inert
    if (inert === true || inert === '' || inert === 'true') return false
    current = elementStates.get(current)?.parent ?? null
  }
  return true
}

/** The document runtime that owns an element's focus and events. */
function runtimeFor(element: TestElement): DocumentRuntime | null {
  const doc = stateOf(element)?.document ?? currentDocumentObject()
  return doc === null ? null : ensureDocumentRuntime(doc)
}

/** Dispatch a focus or blur event through the element chain only. */
function dispatchElementOnly(
  target: TestElement,
  propName: 'onFocus' | 'onBlur',
  init: Partial<TestEvent>,
): void {
  const { event, internals } = buildEvent(target, {}, init)
  for (const node of elementChain(target)) {
    const handler = node.props?.[propName]
    if (typeof handler !== 'function') continue
    event.currentTarget = node as unknown as TestEventTarget
    ;(handler as TestEventHandler)(event)
    if (internals.propagationStopped || internals.immediateStopped) break
  }
}

/** Move focus to one connected, enabled element. */
function focusElement(element: TestElement): void {
  const runtime = runtimeFor(element)
  if (runtime === null) return
  if (!isFocusable(element)) return
  if (runtime.activeElement === element) return
  const previous = runtime.activeElement
  const previousElement =
    isObject(previous) && elementStates.has(previous as TestElement)
      ? (previous as TestElement)
      : null
  if (previousElement !== null && previousElement !== element) {
    runtime.activeElement = runtime.body
    dispatchElementOnly(previousElement, 'onBlur', { relatedTarget: element })
  }
  runtime.activeElement = element
  dispatchElementOnly(element, 'onFocus', {
    relatedTarget: previousElement,
  })
}

/** Release focus from one element back to the document body. */
function blurElement(element: TestElement): void {
  const runtime = runtimeFor(element)
  if (runtime === null || runtime.activeElement !== element) return
  runtime.activeElement = runtime.body
  dispatchElementOnly(element, 'onBlur', { relatedTarget: null })
}

/** Resolve one simple selector into its tag, class and attribute parts. */
function parseSelector(selector: string): {
  tag: string | null
  classes: string[]
  attributes: Array<{ name: string; value: string | null }>
} | null {
  let rest = selector.trim()
  if (rest === '') return null
  let tag: string | null = null
  const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest)
  if (tagMatch !== null) {
    tag = tagMatch[0].toLowerCase()
    rest = rest.slice(tagMatch[0].length)
  }
  const classes: string[] = []
  const attributes: Array<{ name: string; value: string | null }> = []
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const match = /^\.([\w-]+)/.exec(rest)
      const name = match?.[1]
      if (match === null || name === undefined) return null
      classes.push(name)
      rest = rest.slice(match[0].length)
      continue
    }
    if (rest.startsWith('[')) {
      const match = /^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest)
      const name = match?.[1]
      if (match === null || name === undefined) return null
      const value = match[2] ?? match[3] ?? match[4] ?? null
      attributes.push({ name, value })
      rest = rest.slice(match[0].length)
      continue
    }
    return null
  }
  return { tag, classes, attributes }
}

/** Whether one element matches a parsed simple selector. */
function matchesSelector(element: TestElement, parsed: ReturnType<typeof parseSelector>): boolean {
  if (parsed === null) return false
  if (parsed.tag !== null) {
    if (typeof element.type !== 'string' || element.type.toLowerCase() !== parsed.tag) return false
  }
  const className = element.props.className
  const classes = typeof className === 'string' ? className.split(/\s+/) : []
  for (const name of parsed.classes) {
    if (!classes.includes(name)) return false
  }
  for (const attribute of parsed.attributes) {
    if (attribute.value === null) {
      if ((element.getAttribute?.(attribute.name) ?? null) === null) return false
    } else if ((element.getAttribute?.(attribute.name) ?? null) !== attribute.value) {
      return false
    }
  }
  return true
}

/** Whether a rendered node contains a target node, including nested arrays. */
function nodeContains(node: TestNode, target: unknown): boolean {
  if (node === target) return true
  if (Array.isArray(node)) return node.some((child) => nodeContains(child, target))
  if (!isTestElement(node)) return false
  for (const child of node.children) {
    if (nodeContains(child, target)) return true
  }
  return false
}

/** Find the first matching descendant below one node. */
function findSelector(
  node: TestNode,
  parsed: ReturnType<typeof parseSelector>,
): TestElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findSelector(child, parsed)
      if (found !== null) return found
    }
    return null
  }
  if (!isTestElement(node)) return null
  if (matchesSelector(node, parsed)) return node
  for (const child of node.children) {
    const found = findSelector(child, parsed)
    if (found !== null) return found
  }
  return null
}

/** A committed rendered element with the virtual DOM surface. */
class VirtualElement extends VirtualHTMLElement implements TestElement {
  type: unknown
  props: TestProps
  children: TestNode[]
  style: Record<string, unknown>
  scrollTop = 0
  scrollHeight = 0
  clientHeight = 0

  constructor(type: unknown, props: TestProps, children: TestNode[], state: ElementState) {
    super()
    this.type = type
    this.props = props
    this.children = children
    this.style = isObject(props.style) ? { ...props.style } : {}
    elementStates.set(this, state)
  }

  get tagName(): string {
    return typeof this.type === 'string' ? this.type.toUpperCase() : ''
  }

  get parentElement(): TestElement | null {
    return elementStates.get(this)?.parent ?? null
  }

  get isConnected(): boolean {
    return elementStates.get(this)?.connected === true
  }

  focus(): void {
    focusElement(this)
  }

  blur(): void {
    blurElement(this)
  }

  contains(node: unknown): boolean {
    if (node === this) return true
    return this.children.some((child) => nodeContains(child, node))
  }

  querySelector(selector: string): TestElement | null {
    const parsed = parseSelector(selector)
    if (parsed === null) return null
    for (const child of this.children) {
      const found = findSelector(child, parsed)
      if (found !== null) return found
    }
    return null
  }

  getAttribute(name: string): string | null {
    if (name === 'class') {
      return typeof this.props.className === 'string' ? this.props.className : null
    }
    if (name === 'for') {
      const htmlFor = this.props.htmlFor
      return typeof htmlFor === 'string' ? htmlFor : null
    }
    const value = this.props[name]
    if (value === undefined || value === null) return null
    if (typeof value === 'boolean') return value ? '' : null
    return String(value)
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null
  }

  getBoundingClientRect(): TestRect {
    return { left: 0, top: 0, width: 0, height: 0, bottom: 0 }
  }

  setPointerCapture(pointerId: number): void {
    elementStates.get(this)?.pointers.add(pointerId)
  }

  releasePointerCapture(pointerId: number): void {
    elementStates.get(this)?.pointers.delete(pointerId)
  }

  hasPointerCapture(pointerId: number): boolean {
    return elementStates.get(this)?.pointers.has(pointerId) === true
  }
}

/** Dispatch one handled element event through ancestors and document listeners. */
function dispatchElementEvent(
  element: TestElement | undefined,
  propName: string,
  type: string,
  init: Partial<TestEvent>,
  options: DispatchOptions = {},
): TestEvent | undefined {
  if (element === undefined) throw new Error(`element has no ${propName} handler`)
  const chain = elementChain(element)
  if (options.suppressDisabled === true && isDisabledControl(element)) return undefined
  const doc = options.document === false ? null : documentForElement(element)
  const runtime = doc === null ? null : ensureDocumentRuntime(doc)
  const { event, internals, explicitCurrentTarget } = buildEvent(
    element,
    options.defaults ?? {},
    init,
  )
  if (runtime !== null) {
    event.currentTarget = explicitCurrentTarget ?? (runtime.doc as unknown as TestEventTarget)
    runDocumentListeners(runtime, type, 'capture', event, internals)
    if (internals.propagationStopped || internals.immediateStopped) return event
  }
  for (const node of chain) {
    const handler = node.props?.[propName]
    if (typeof handler !== 'function') continue
    event.currentTarget = explicitCurrentTarget ?? (node as unknown as TestEventTarget)
    ;(handler as TestEventHandler)(event)
    if (internals.propagationStopped || internals.immediateStopped) break
  }
  if (internals.propagationStopped || internals.immediateStopped) return event
  if (runtime !== null) {
    event.currentTarget = explicitCurrentTarget ?? (runtime.doc as unknown as TestEventTarget)
    runDocumentListeners(runtime, type, 'bubble', event, internals)
  }
  return event
}

/** The document associated with an element, falling back to the global one. */
function documentForElement(element: TestElement): object | null {
  return stateOf(element)?.document ?? currentDocumentObject()
}

/** Build the current-target stand-in a scroll event carries. */
function eventTargetStub(): TestEventTarget {
  return {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0, bottom: 0 }),
    focus() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    hasPointerCapture: () => true,
    parentElement: null,
  }
}

/** Attach a function or object ref to a virtual node. */
function attachRef(ref: unknown, node: TestElement): void {
  if (typeof ref === 'function') {
    ;(ref as (value: TestElement) => unknown)(node)
    return
  }
  if (isObject(ref) && 'current' in ref) (ref as { current: unknown }).current = node
}

/** Clear a function or object ref. */
function detachRef(ref: unknown): void {
  if (typeof ref === 'function') {
    ;(ref as (value: null) => unknown)(null)
    return
  }
  if (isObject(ref) && 'current' in ref) (ref as { current: unknown }).current = null
}

/**
 * Mount one component with a mini React runtime.
 * @param options - harness options.
 * @returns harness with render, click, find, text, dispose.
 */
export function createHarness(options: HarnessOptions): TestHarness {
  const intervals = new Map<number, () => void>()
  const timeouts = new Map<number, () => void>()
  let timerId = 0
  timerGlobals.setInterval = (callback) => {
    const id = ++timerId
    intervals.set(id, callback)
    return id
  }
  timerGlobals.clearInterval = (id) => {
    intervals.delete(id as number)
  }
  timerGlobals.setTimeout = (callback) => {
    const id = ++timerId
    timeouts.set(id, callback)
    return id
  }
  timerGlobals.clearTimeout = (id) => {
    timeouts.delete(id as number)
  }
  timerGlobals.fetch = options.fetch

  const documentObject = currentDocumentObject()
  if (documentObject !== null) {
    const runtime = ensureDocumentRuntime(documentObject)
    const activeState = isObject(runtime.activeElement)
      ? elementStates.get(runtime.activeElement as TestElement)
      : undefined
    if (activeState !== undefined && !activeState.connected) {
      runtime.activeElement = runtime.body
    }
  }

  const hookStore = new Map<string, unknown[]>()
  const effectStore = new Map<string, { cleanup?: () => void }>()
  let current: RenderCursor | null = null
  let scheduled = false
  let effectQueue: PendingEffect[] = []
  let lastTree: TestNode = null
  let nextId = 0
  let disposed = false
  let nodesByPath = new Map<string, TestElement>()

  function activeRender(): RenderCursor {
    if (current === null) throw new Error('a hook was called outside a component render')
    return current
  }

  function hookCell<T>(index: number, create: () => T): T {
    const active = activeRender()
    const existing = active.hooks[index]
    if (existing === undefined) {
      const created = create()
      active.hooks[index] = created
      return created
    }
    return existing as T
  }

  const react: HarnessReact = {
    Fragment: FRAGMENT,
    version: options.reactVersion ?? '19.3.1',
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState<T>(initial: T | (() => T)) {
      const index = activeRender().index++
      const cell = hookCell(index, () => ({
        value: typeof initial === 'function' ? (initial as () => T)() : initial,
      }))
      const setState = (value: T | ((previous: T) => T)) => {
        const next = typeof value === 'function' ? (value as (previous: T) => T)(cell.value) : value
        if (Object.is(next, cell.value)) return
        cell.value = next
        scheduled = true
      }
      return [cell.value, setState] as [T, (value: T | ((previous: T) => T)) => void]
    },
    useRef<T>(initial: T) {
      const index = activeRender().index++
      return hookCell(index, () => ({ current: initial }))
    },
    useMemo<T>(factory: () => T, deps?: readonly unknown[]) {
      const index = activeRender().index++
      const cell = hookCell<DependencyCell<T>>(index, () => ({ deps: undefined, value: undefined }))
      if (cell.deps === undefined || !sameDeps(cell.deps, deps)) {
        cell.value = factory()
        cell.deps = deps
      }
      return cell.value as T
    },
    useCallback<T extends (...args: never[]) => unknown>(callback: T, deps?: readonly unknown[]) {
      const index = activeRender().index++
      const cell = hookCell<DependencyCell<T>>(index, () => ({ deps: undefined, value: undefined }))
      if (cell.deps === undefined || !sameDeps(cell.deps, deps)) {
        cell.value = callback
        cell.deps = deps
      }
      return cell.value as T
    },
    useId() {
      const index = activeRender().index++
      return hookCell(index, () => `test-react-${++nextId}`)
    },
    useEffect(callback, deps) {
      scheduleEffect(callback, deps)
    },
    // The harness has no paint, so a layout effect is scheduled like a data
    // effect: after the render that produced it.
    useLayoutEffect(callback, deps) {
      scheduleEffect(callback, deps)
    },
  }

  function scheduleEffect(
    callback: () => (() => void) | undefined,
    deps: readonly unknown[] | undefined,
  ): void {
    const active = activeRender()
    const index = active.index++
    const cell = hookCell<DependencyCell<undefined>>(index, () => ({
      deps: undefined,
      value: undefined,
    }))
    if (cell.deps === undefined || !sameDeps(cell.deps, deps)) {
      cell.deps = deps
      effectQueue.push({ path: active.path, index, callback })
    }
  }

  /** Compose a stable child path, keeping React keys across list reorders. */
  function childPath(parentPath: string, child: TestNode, index: number): string {
    if (isElementObject(child)) {
      const key = child.props?.key
      if (key !== undefined) return `${parentPath}#${String(key)}`
    }
    return `${parentPath}.${String(index)}`
  }

  function resolve(node: TestNode, path: string): TestNode {
    if (node === null || node === undefined || typeof node === 'boolean') return node
    if (typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) {
      return node.map((child, index) => resolve(child, childPath(path, child, index)))
    }
    if (node.type === FRAGMENT) return resolve(node.children, path)
    if (typeof node.type === 'function') {
      const rawChildren =
        node.children.length === 0
          ? undefined
          : node.children.length === 1
            ? node.children[0]
            : node.children
      const props: TestProps = {
        ...node.props,
        ...(rawChildren === undefined ? {} : { children: rawChildren }),
      }
      return invoke(node.type as TestComponent, props, path)
    }
    const children = node.children.map((child, index) =>
      resolve(child, childPath(path, child, index)),
    )
    const raw: RawElement = { type: node.type, props: node.props, children }
    rawPaths.set(raw, path)
    return raw as unknown as TestNode
  }

  function invoke(component: TestComponent, props: TestProps, path: string): TestNode {
    const saved = current
    current = { hooks: hookStore.get(path) ?? [], index: 0, path }
    let result: TestNode
    try {
      result = component(props)
    } finally {
      const finished = current
      current = saved
      if (finished !== null) hookStore.set(path, finished.hooks)
    }
    return resolve(result, `${path}/`)
  }

  /** Reconcile a render pass onto stable nodes, attaching refs and focus. */
  function commitTree(tree: TestNode): TestNode {
    const previous = nodesByPath
    const next = new Map<string, TestElement>()
    const reused = new Set<TestElement>()
    const mounted: TestElement[] = []
    const detachActions: Array<() => void> = []
    const attachActions: Array<() => void> = []

    const commitNode = (
      rawNode: TestNode,
      parent: TestElement | null,
      allowReuse: boolean,
    ): TestNode => {
      if (Array.isArray(rawNode)) {
        return rawNode.map((child) => commitNode(child, parent, allowReuse))
      }
      if (!isElementObject(rawNode)) return rawNode
      const path = rawPaths.get(rawNode as object) ?? ''
      const candidate = allowReuse ? previous.get(path) : undefined
      const canReuse = candidate !== undefined && candidate.type === rawNode.type
      let node: TestElement
      if (canReuse) {
        node = candidate
        reused.add(node)
        const oldRef = candidate.props.ref
        const newRef = rawNode.props.ref
        if (oldRef !== newRef) {
          detachActions.push(() => detachRef(oldRef))
          attachActions.push(() => attachRef(newRef, node))
        }
      } else {
        const state: ElementState = {
          path,
          parent,
          connected: true,
          document: documentObject,
          pointers: new Set(),
        }
        node = new VirtualElement(rawNode.type, rawNode.props, [], state)
        mounted.push(node)
        attachActions.push(() => attachRef(rawNode.props.ref, node))
      }
      const state = elementStates.get(node)
      if (state !== undefined) {
        state.path = path
        state.parent = parent
        state.connected = true
      }
      node.type = rawNode.type
      node.props = rawNode.props
      const children = rawNode.children.map((child) => commitNode(child, node, canReuse))
      node.children = children
      next.set(path, node)
      return node
    }

    const committed = commitNode(tree, null, true)
    for (const oldNode of previous.values()) {
      if (reused.has(oldNode)) continue
      const oldState = elementStates.get(oldNode)
      if (oldState !== undefined) {
        oldState.connected = false
        oldState.parent = null
      }
      const oldRef = oldNode.props.ref
      if (oldRef !== undefined) detachActions.push(() => detachRef(oldRef))
    }
    const runtime = documentObject === null ? null : ensureDocumentRuntime(documentObject)
    if (runtime !== null && isObject(runtime.activeElement)) {
      const activeState = elementStates.get(runtime.activeElement as TestElement)
      if (activeState !== undefined && !activeState.connected) {
        runtime.activeElement = runtime.body
      }
    }
    for (const detach of detachActions) detach()
    for (const attach of attachActions) attach()
    nodesByPath = next
    for (const node of mounted) {
      if (node.isConnected && node.props.autoFocus === true) focusElement(node)
    }
    return committed
  }

  async function settle(): Promise<void> {
    for (let index = 0; index < 4; index += 1) {
      await new Promise<void>((next) => {
        realSetTimeout(next, 0)
      })
    }
  }

  async function flushEffects(): Promise<void> {
    while (effectQueue.length > 0) {
      const next = effectQueue.shift()
      if (next === undefined) break
      const key = `${next.path}:${next.index}`
      const previous = effectStore.get(key)
      if (typeof previous?.cleanup === 'function') previous.cleanup()
      const cleanup = next.callback()
      // An effect that returns no teardown has no `cleanup` property at all,
      // matching the optional field of the stored record.
      effectStore.set(key, typeof cleanup === 'function' ? { cleanup } : {})
    }
  }

  async function flush(): Promise<TestNode> {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await settle()
      if (!scheduled) return lastTree
      await render()
    }
    return lastTree
  }

  async function render(): Promise<TestNode> {
    for (let iteration = 0; iteration < 80; iteration += 1) {
      scheduled = false
      effectQueue = []
      const rawTree = resolve(react.createElement(options.component, options.props), 'root')
      lastTree = commitTree(rawTree)
      await flushEffects()
      await settle()
      if (!scheduled) break
    }
    return lastTree
  }

  function walk(node: TestNode, visit: (element: TestElement) => void): void {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, visit)
      return
    }
    if (!isTestElement(node)) return
    visit(node)
    for (const child of node.children) walk(child, visit)
  }

  function findAll(predicate: (element: TestElement) => boolean): TestElement[] {
    const found: TestElement[] = []
    walk(lastTree, (element) => {
      if (predicate(element)) found.push(element)
    })
    return found
  }

  function text(): string {
    const parts: string[] = []
    walk(lastTree, (element) => {
      for (const child of element.children) {
        if (typeof child === 'string' || typeof child === 'number') parts.push(String(child))
      }
    })
    return parts.join(' ')
  }

  function click(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    return dispatchElementEvent(element, 'onClick', 'click', event, {
      suppressDisabled: true,
    })
  }

  function contextmenu(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    return dispatchElementEvent(element, 'onContextMenu', 'contextmenu', event, {
      defaults: { clientX: 0, clientY: 0 },
      suppressDisabled: true,
    })
  }

  function keydown(element: TestElement | undefined, event: Partial<TestEvent> = {}): unknown {
    return dispatchElementEvent(element, 'onKeyDown', 'keydown', event, {
      defaults: { key: '', repeat: false, nativeEvent: { isComposing: false } },
      suppressDisabled: true,
    })
  }

  function change(element: TestElement | undefined, value: string | boolean): unknown {
    const handler = element?.props?.onChange
    if (element === undefined || typeof handler !== 'function') {
      throw new Error('element has no onChange handler')
    }
    const event = buildEvent(
      { value: typeof value === 'string' ? value : '', checked: value === true },
      {
        target: { value: typeof value === 'string' ? value : '', checked: value === true },
      },
      {},
    ).event
    event.currentTarget = element as unknown as TestEventTarget
    return (handler as TestEventHandler)(event)
  }

  function pointer(
    element: TestElement | undefined,
    phase: TestPointerPhase,
    event: Partial<TestEvent> = {},
  ): unknown {
    const names: Record<TestPointerPhase, { prop: string; type: string }> = {
      down: { prop: 'onPointerDown', type: 'pointerdown' },
      move: { prop: 'onPointerMove', type: 'pointermove' },
      up: { prop: 'onPointerUp', type: 'pointerup' },
      cancel: { prop: 'onPointerCancel', type: 'pointercancel' },
    }
    const name = names[phase]
    return dispatchElementEvent(element, name.prop, name.type, event, {
      defaults: { pointerId: 1, clientX: 0, clientY: 0 },
    })
  }

  function scroll(element: TestElement | undefined, metrics: TestScrollMetrics): unknown {
    const handler = element?.props?.onScroll
    if (element === undefined || typeof handler !== 'function') {
      throw new Error('element has no onScroll handler')
    }
    const event = buildEvent(element, { ...metrics }, {}).event
    event.currentTarget = { ...eventTargetStub(), ...metrics }
    return (handler as TestEventHandler)(event)
  }

  function focus(element: TestElement | undefined): void {
    element?.focus?.()
  }

  function blur(element: TestElement | undefined): void {
    element?.blur?.()
  }

  function activeElement(): TestElement | null {
    if (documentObject === null) return null
    const runtime = documentRuntimes.get(documentObject)
    if (runtime === undefined || !isObject(runtime.activeElement)) return null
    if (runtime.activeElement === runtime.body) return null
    if (!elementStates.has(runtime.activeElement as TestElement)) return null
    return runtime.activeElement as TestElement
  }

  async function dispose(): Promise<void> {
    // Tests may dispose a lifetime explicitly and still rely on the file-level
    // safety net; a repeated call must not restore globals a later harness owns.
    if (disposed) return
    disposed = true
    const errors: unknown[] = []
    try {
      // One broken cleanup must not strand the remaining effects or the
      // globals: collect every failure, then restore unconditionally.
      for (const entry of effectStore.values()) {
        if (typeof entry.cleanup !== 'function') continue
        try {
          entry.cleanup()
        } catch (error) {
          errors.push(error)
        }
      }
    } finally {
      effectStore.clear()
      intervals.clear()
      timeouts.clear()
      timerGlobals.setInterval = originalGlobals.setInterval
      timerGlobals.clearInterval = originalGlobals.clearInterval
      timerGlobals.setTimeout = originalGlobals.setTimeout
      timerGlobals.clearTimeout = originalGlobals.clearTimeout
      timerGlobals.fetch = originalGlobals.fetch
    }
    walk(lastTree, (element) => {
      const state = elementStates.get(element)
      if (state !== undefined) {
        state.connected = false
        state.parent = null
      }
    })
    if (documentObject !== null) {
      const runtime = documentRuntimes.get(documentObject)
      if (runtime !== undefined && isObject(runtime.activeElement)) {
        const activeState = elementStates.get(runtime.activeElement as TestElement)
        if (activeState !== undefined && !activeState.connected) {
          runtime.activeElement = runtime.body
        }
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'harness effect cleanup failed')
    }
  }

  /**
   * Run every pending interval callback once, as one elapsed polling period
   * would. Tests call this (and then `flush`) to drive the panel's pollers,
   * whose delays are irrelevant to the behavior under test.
   */
  function runIntervals(): void {
    for (const callback of [...intervals.values()]) callback()
  }

  /**
   * Run every pending one-shot timeout once, as one elapsed exit animation
   * would. Tests call this (and then `flush`) to finish a surface that is
   * waiting for its motion to end before it unmounts.
   */
  function runTimeouts(): void {
    for (const [id, callback] of [...timeouts]) {
      timeouts.delete(id)
      callback()
    }
  }

  return {
    React: react,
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
    focus,
    blur,
    activeElement,
    dispose,
    runIntervals,
    runTimeouts,
    setComponent(component, props) {
      options.component = component
      options.props = props
    },
    hookStoreSize: () => hookStore.size,
  }
}

/** Whether two dependency lists are equal under React's `Object.is` rule. */
function sameDeps(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (previous === undefined || next === undefined) return false
  if (previous.length !== next.length) return false
  for (let index = 0; index < previous.length; index += 1) {
    if (!Object.is(previous[index], next[index])) return false
  }
  return true
}
