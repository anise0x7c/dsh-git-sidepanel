/**
 * Real-DOM view of a rendered element for the test helpers.
 *
 * Components render into real DOM through ReactDOM. The UI tests read a small
 * assertable shape (`type`, `props`, `children`) and pass elements back to the
 * harness, so this module wraps real `Element` nodes as `TestElement` objects.
 * `type` is the real tag name, `props` reads attributes, live form values and
 * inline styles from the node, and `children` walks the real child nodes.
 * Nothing here stores React hooks, props or a virtual tree.
 */
import type { TestElement, TestNode, TestProps, TestRect } from './types.ts'

/** Nodes that are mount containers and not part of the rendered component. */
const harnessRoots = new WeakSet<Element>()

/** One wrapper per DOM element, so queries and event targets keep identity. */
const wrappers = new WeakMap<Element, TestElement>()

/** Mark a container whose children are the rendered component root. */
export function markHarnessRoot(element: Element): void {
  harnessRoots.add(element)
}

/** Read the element a test wrapper refers to, if it is a DOM wrapper. */
export function unwrapElement(element: TestElement | undefined): Element | null {
  return element?.domNode instanceof Element ? element.domNode : null
}

/** Attributes whose DOM string value is a boolean for the test API. */
const BOOLEAN_ATTRIBUTES = new Set([
  'aria-modal',
  'aria-expanded',
  'aria-checked',
  'aria-pressed',
  'aria-selected',
  'aria-busy',
  'aria-invalid',
])

/** ARIA attributes the tests read as numbers. */
const NUMBER_ATTRIBUTES = new Set(['aria-valuenow', 'aria-valuemin', 'aria-valuemax'])

/** SVG geometry attributes the tests read as numbers. */
const NUMERIC_ATTRIBUTES = new Set([
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
])

/** Form controls whose `disabled` property is always a boolean. */
const DISABLED_PROPERTY_TAGS = new Set([
  'button',
  'fieldset',
  'input',
  'optgroup',
  'option',
  'select',
  'textarea',
])

/** Parse an inline style attribute into the camel-cased object tests read. */
function parseStyle(text: string): Record<string, string> {
  const style: Record<string, string> = {}
  for (const declaration of text.split(';')) {
    const separator = declaration.indexOf(':')
    if (separator === -1) continue
    const rawName = declaration.slice(0, separator).trim()
    const value = declaration.slice(separator + 1).trim()
    if (rawName === '' || value === '') continue
    const name = rawName.startsWith('--')
      ? rawName
      : rawName.replace(/-([a-z])/g, (_whole, letter: string) => letter.toUpperCase())
    style[name] = value
  }
  return style
}

/** Number value for a numeric-looking DOM attribute, or its string. */
function numericValue(value: string): number | string {
  const number = Number(value)
  return value.trim() !== '' && Number.isFinite(number) ? number : value
}

/**
 * Read the assertable props of one real DOM element.
 * @param element - rendered DOM element.
 * @returns attributes, live form state and inline style values.
 */
export function propsOf(element: Element): TestProps {
  const props: Record<string, unknown> = {}
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name
    const value = attribute.value
    if (name === 'class') {
      props.className = value
      continue
    }
    if (name === 'for') {
      props.htmlFor = value
      continue
    }
    if (name === 'style') {
      props.style = parseStyle(value)
      continue
    }
    if (name === 'tabindex') {
      props.tabIndex = Number(value)
      continue
    }
    if (name === 'inert') {
      props.inert = value === '' || value === 'true' ? true : value === 'false' ? false : value
      continue
    }
    if (name === 'focusable') {
      props.focusable = value === 'false' ? false : value === 'true' ? true : value
      continue
    }
    if (BOOLEAN_ATTRIBUTES.has(name)) {
      props[name] = value === 'true' ? true : value === 'false' ? false : value
      continue
    }
    if (NUMBER_ATTRIBUTES.has(name)) {
      props[name] = numericValue(value)
      continue
    }
    if (name === 'rows' || name === 'maxlength') {
      const key = name === 'maxlength' ? 'maxLength' : name
      props[key] = numericValue(value)
      continue
    }
    if (NUMERIC_ATTRIBUTES.has(name)) {
      props[name] = numericValue(value)
      continue
    }
    props[name] = value
  }
  const tag = element.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option') {
    props.value = (element as HTMLInputElement).value
  }
  if (tag === 'input') {
    props.checked = (element as HTMLInputElement).checked === true
    props.readOnly = (element as HTMLInputElement).readOnly === true
  } else if (tag === 'textarea') {
    props.readOnly = (element as HTMLTextAreaElement).readOnly === true
  }
  if (DISABLED_PROPERTY_TAGS.has(tag)) {
    props.disabled = (element as HTMLButtonElement).disabled === true
  }
  return props as TestProps
}

/** One rendered real DOM element exposed with the test element shape. */
class DomElement implements TestElement {
  readonly domNode: Element

  constructor(domNode: Element) {
    this.domNode = domNode
  }

  get type(): string {
    return this.domNode.tagName.toLowerCase()
  }

  get props(): TestProps {
    return propsOf(this.domNode)
  }

  get children(): TestNode[] {
    const result: TestNode[] = []
    for (const child of Array.from(this.domNode.childNodes)) {
      if (child.nodeType === 1) result.push(wrapElement(child as Element))
      else if (child.nodeType === 3) result.push((child as Text).data)
    }
    return result
  }

  get style(): Record<string, string> {
    return parseStyle(this.domNode.getAttribute('style') ?? '')
  }

  get tagName(): string {
    return this.type.toUpperCase()
  }

  get parentElement(): TestElement | null {
    const parent = this.domNode.parentElement
    if (parent === null || harnessRoots.has(parent)) return null
    if (parent === parent.ownerDocument.body || parent === parent.ownerDocument.documentElement)
      return null
    return wrapElement(parent)
  }

  get isConnected(): boolean {
    return this.domNode.isConnected
  }

  get scrollTop(): number {
    return (this.domNode as HTMLElement).scrollTop
  }

  get clientHeight(): number {
    return (this.domNode as HTMLElement).clientHeight
  }

  get scrollHeight(): number {
    return (this.domNode as HTMLElement).scrollHeight
  }

  focus(): void {
    const focus = (this.domNode as HTMLElement).focus
    if (typeof focus === 'function') focus.call(this.domNode)
  }

  blur(): void {
    const blur = (this.domNode as HTMLElement).blur
    if (typeof blur === 'function') blur.call(this.domNode)
  }

  contains(node: unknown): boolean {
    const candidate = node instanceof DomElement ? node.domNode : node
    return candidate instanceof Node && this.domNode.contains(candidate)
  }

  querySelector(selector: string): TestElement | null {
    const found = this.domNode.querySelector(selector)
    return found === null ? null : wrapElement(found)
  }

  getAttribute(name: string): string | null {
    return this.domNode.getAttribute(name)
  }

  hasAttribute(name: string): boolean {
    return this.domNode.hasAttribute(name)
  }

  getBoundingClientRect(): TestRect {
    const rect = this.domNode.getBoundingClientRect()
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      bottom: rect.bottom,
    }
  }

  setPointerCapture(pointerId: number): void {
    const element = this.domNode as Element & {
      setPointerCapture?: (id: number) => void
    }
    element.setPointerCapture?.(pointerId)
  }

  releasePointerCapture(pointerId: number): void {
    const element = this.domNode as Element & {
      releasePointerCapture?: (id: number) => void
    }
    element.releasePointerCapture?.(pointerId)
  }

  hasPointerCapture(pointerId: number): boolean {
    const element = this.domNode as Element & {
      hasPointerCapture?: (id: number) => boolean
    }
    return element.hasPointerCapture?.(pointerId) === true
  }
}

/**
 * Wrap one real DOM element in its stable test wrapper.
 * @param element - DOM element rendered by React.
 * @returns the cached test element wrapper.
 */
export function wrapElement(element: Element): TestElement {
  const existing = wrappers.get(element)
  if (existing !== undefined) return existing
  const wrapper = new DomElement(element)
  wrappers.set(element, wrapper)
  return wrapper
}

/**
 * Wrap the currently focused document element, or null when focus rests on
 * the body or a non-rendered node.
 * @param document - browser document.
 * @returns the focused rendered element.
 */
export function focusedDomElement(document: Document | undefined): TestElement | null {
  if (document === undefined) return null
  const active = document.activeElement
  if (active === null || active === document.body) return null
  if (!(active instanceof Element)) return null
  return wrapElement(active)
}
