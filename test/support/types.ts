/**
 * Test-only structural types shared by the fakes, fixtures, and the real
 * ReactDOM/DOM test harness.
 *
 * Domain and DSH service types come from the source modules (type-only), so a
 * test fake cannot drift from the contract the bundle actually expects. The
 * remaining declarations model what the tests themselves need: rendered
 * elements, captured menu targets, and recorders.
 */

import type * as React from 'react'
import type {
  ConfigForm,
  ConfigFormOp,
  ConfigFormSnapshot,
  ConfigFormsService,
  ContextMenuAction,
  ContextMenuContribution,
  ContextMenusService,
  LocaleBinder,
  LocaleParams,
  MenuActionView,
  ShortcutCommand,
  ShortcutResolution,
  SidebarRightGuideEntry,
  SidebarRightTabDefinition,
  SidebarRightTarget,
  SlotRegisterOptions,
} from '../../src/client/types/dsh.ts'

/** Services the bundle's `apply` receives. */
export type { ClientContext } from '../../src/client/types/dsh.ts'
/** Translation binder shape the plugin calls `ctx.locale.bind`. */
/** One contribution action with its execution callback. */
/** One application keyboard command registered by the bundle. */
/** Static face of one registered right-Sidebar tab type. */
/** One namespaced context-menu contribution. */
/** A page captured by the right Sidebar's navigation controller. */
/** Options of one keyed Slot registration. */
export type {
  ConfigForm,
  ConfigFormOp,
  ConfigFormSnapshot,
  ConfigFormsService,
  ContextMenuAction,
  ContextMenuContribution,
  ContextMenusService,
  LocaleBinder,
  LocaleParams,
  MenuActionView,
  ShortcutCommand,
  ShortcutResolution,
  SidebarRightTabDefinition,
  SidebarRightTarget,
  SlotRegisterOptions,
}

/** One dictionary pair registered through the locale service. */
export type LocaleDictionaries = Readonly<Record<string, Readonly<Record<string, string>>>>

/** A disposable registration. */
export type Disposable = () => void

/** An element as written by a component, before the harness commits it. */
export interface TestRenderElement {
  type: unknown
  props: TestProps
  children: TestNode[]
}

/** A rendered node as read by the UI test helpers from the real DOM. */
export type TestNode =
  | TestElement
  | TestRenderElement
  | TestNode[]
  | string
  | number
  | boolean
  | null
  | undefined

/** One rendered element with the small DOM surface the harness models. */
export interface TestElement extends TestRenderElement {
  /** The real DOM node behind this rendered element. */
  readonly domNode?: Element
  readonly tagName?: string
  readonly parentElement?: TestElement | null
  readonly isConnected?: boolean
  getBoundingClientRect?(): TestRect
  focus?(): void
  blur?(): void
  contains?(node: unknown): boolean
  querySelector?(selector: string): TestElement | null
  getAttribute?(name: string): string | null
  hasAttribute?(name: string): boolean
  setPointerCapture?(pointerId: number): void
  releasePointerCapture?(pointerId: number): void
  hasPointerCapture?(pointerId: number): boolean
  scrollTop?: number
  clientHeight?: number
  scrollHeight?: number
}

/** Props of one rendered element; named fields cover the assertions helpers use. */
export interface TestProps {
  [key: string]: unknown
  className?: string
  title?: string
  role?: string
  tabIndex?: number
  disabled?: boolean
  width?: number
  height?: number
  cx?: number
  cy?: number
  r?: number
  d?: string
  style?: {
    marginLeft?: string
    flexBasis?: string
    [property: string]: string | number | undefined
  }
  children?: TestNode
  onClick?: TestEventHandler
  onContextMenu?: TestEventHandler
  onKeyDown?: TestEventHandler
  onChange?: TestEventHandler
  onFocus?: TestEventHandler
  onBlur?: TestEventHandler
  onScroll?: TestEventHandler
  onMouseEnter?: TestEventHandler
  onMouseLeave?: TestEventHandler
  onPointerDown?: TestEventHandler
  onPointerMove?: TestEventHandler
  onPointerUp?: TestEventHandler
  onPointerCancel?: TestEventHandler
  'aria-label'?: string
  'aria-haspopup'?: string
  'aria-hidden'?: string | boolean
  'aria-expanded'?: boolean
  'aria-checked'?: boolean | string
  'aria-current'?: string
  'aria-disabled'?: string | boolean
  'aria-busy'?: boolean | string
  'aria-modal'?: boolean
  'aria-labelledby'?: string
  'aria-describedby'?: string
  'aria-live'?: string
  'aria-orientation'?: string
  'aria-valuemin'?: number
  'aria-valuemax'?: number
  'aria-valuenow'?: number
  inert?: boolean | string
  value?: string | number
  checked?: boolean
  readOnly?: boolean
  id?: string
  key?: string | number
  'data-dragging'?: string
  'data-lane'?: string
  'data-kind'?: string
  'data-section'?: string
  'data-plugin'?: string
  'data-dsh-git-sidepanel'?: string
  'data-dsh-git-sidepanel-diff'?: string
}

/** A rectangle stand-in for `getBoundingClientRect` in tests. */
export interface TestRect {
  left: number
  top: number
  width: number
  height: number
  bottom: number
}

/** The element a test event reports as its current target. */
export interface TestEventTarget {
  getBoundingClientRect(): TestRect
  focus?(): void
  isConnected?: boolean
  setPointerCapture?(pointerId: number): void
  releasePointerCapture?(pointerId: number): void
  hasPointerCapture?(pointerId: number): boolean
  parentElement?: TestEventTarget | null
  /** Scroll offset of a scroll container, in pixels. */
  scrollTop?: number
  /** Visible height of a scroll container, in pixels. */
  clientHeight?: number
  /** Content height of a scroll container, in pixels. */
  scrollHeight?: number
}

/** Scroll metrics a test hands to a pane's `onScroll` handler. */
export interface TestScrollMetrics {
  /** Pixels the content is scrolled down. */
  scrollTop: number
  /** Visible height of the pane in pixels. */
  clientHeight: number
  /** Total height of the pane's content in pixels. */
  scrollHeight: number
}

/** Event object the harness hands to a component handler. */
export interface TestEvent {
  stopPropagation(): void
  stopImmediatePropagation?(): void
  preventDefault(): void
  target: unknown
  currentTarget?: TestEventTarget
  clientX?: number
  clientY?: number
  pointerId?: number
  defaultPrevented?: boolean
  key?: string
  repeat?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  /** Native keyboard composition state, as React's KeyboardEvent exposes it. */
  nativeEvent?: { isComposing?: boolean }
  /** Element that lost or gained focus during a focus transition. */
  relatedTarget?: unknown
  keyCode?: number
  /** Mouse button and button mask supplied by a pointer event. */
  button?: number
  buttons?: number
}

/** Pointer gesture phase the harness can invoke. */
export type TestPointerPhase = 'down' | 'move' | 'up' | 'cancel'

/** Handler signature the harness calls with a {@link TestEvent}. */
export type TestEventHandler = (event: TestEvent) => unknown

/** A component the harness can mount; loaded bundle components are cast here. */
export type TestComponent = (props: TestProps) => React.ReactNode

/** JSON body of one panel RPC request, as the panel sends it. */
export interface RpcRequestRecord {
  sessionId: string
  op: string
  path?: string
  paths?: string[]
  entries?: Array<{ path: string; origPath?: string; untracked?: boolean }>
  side?: string
  message?: string
  stageAll?: boolean
  commit?: string
  oid?: string
  branch?: string
  untracked?: boolean
  offset?: number
  [key: string]: unknown
}

/** Minimal fetch response the panel caller reads. */
export interface FetchResponseLike {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

/** Fetch stand-in installed into the harness global scope. */
export type FetchLike = (
  url: string,
  init: { body: string; method?: string; signal?: AbortSignal },
) => Promise<FetchResponseLike>

/** Options for the real ReactDOM harness. */
export interface HarnessOptions {
  fetch: FetchLike
  component: TestComponent | null
  props: TestProps
}

/** Public surface of the real ReactDOM harness. */
export interface TestHarness {
  React: typeof React
  render(): Promise<TestNode>
  flush(): Promise<TestNode>
  findAll(predicate: (element: TestElement) => boolean): TestElement[]
  text(): string
  click(element: TestElement | undefined, event?: Partial<TestEvent>): unknown
  contextmenu(element: TestElement | undefined, event?: Partial<TestEvent>): unknown
  keydown(element: TestElement | undefined, event?: Partial<TestEvent>): unknown
  change(element: TestElement | undefined, value: string | boolean): unknown
  pointer(
    element: TestElement | undefined,
    phase: TestPointerPhase,
    event?: Partial<TestEvent>,
  ): unknown
  scroll(element: TestElement | undefined, metrics: TestScrollMetrics): unknown
  /** Dispatch a real mouse enter over an element (React mouseover synthesis). */
  mouseEnter(element: TestElement | undefined): void
  /** Dispatch a real mouse leave from an element (React mouseout synthesis). */
  mouseLeave(element: TestElement | undefined): void
  /** Give an element keyboard focus, as its own `focus()` method does. */
  focus(element: TestElement | undefined): void
  /** Release focus from an element, falling back to the document body. */
  blur(element: TestElement | undefined): void
  /** The focused rendered element, or null when the document body owns focus. */
  activeElement(): TestElement | null
  /** Run every pending interval callback once (one elapsed poll period). */
  runIntervals(): void
  /** Run every pending one-shot timeout once (one elapsed exit animation). */
  runTimeouts(): void
  dispose(): Promise<void>
  setComponent(component: TestComponent, props: TestProps): void
  /** Run one synchronous update inside React's act scope. */
  act<T>(callback: () => T): T
}

/** Module-loader registration the browser artifact publishes. */
export interface ClientRegistration {
  id: string
  factory(require: (specifier: string) => unknown): ClientModule
}

/** Evaluated browser bundle module. */
export interface ClientModule {
  inject: readonly string[]
  apply(ctx: import('../../src/client/types/dsh.ts').ClientContext): void
}

/** Result of loading the built artifact once. */
export interface LoadedBrowser {
  registration: ClientRegistration
  styleTags: HTMLStyleElement[]
}

/** One resolved action view the shared overlay renders. */
export type TestMenuActionView = MenuActionView & {
  children?: readonly TestMenuActionView[]
  run?: () => void | Promise<void>
  failureLabel?: string
}

/** One captured context-menu target: the registered family plus the row value. */
export interface CapturedTarget {
  kind: string
  value: CapturedTargetValue
}

/** Row data the trigger captured; each row family fills its own fields. */
export interface CapturedTargetValue {
  sessionId?: string
  kind?: string
  section?: string
  path?: string
  cwd?: string
  panelId?: string
  busy?: boolean
  oid?: string
  shortOid?: string
  subject?: string
  [key: string]: unknown
}

/** One resolved menu occurrence returned by the registry stand-in. */
export interface MenuResolution {
  dispose(): void
  ready: Promise<void>
  source: { getSnapshot(): TestMenuActionView[] }
  select(id: string): void
}

/** Toast recorder shared by the menu service. */
export interface MenuNotification {
  text: string
  success: boolean
}

/** Menu service stand-in plus recorders and helpers. */
export interface MenuService {
  contextMenus: TestContextMenusService
  contributions: ContextMenuContribution[]
  notifications: MenuNotification[]
  views(target: CapturedTarget): TestMenuActionView[]
  select(target: CapturedTarget, id: string): Promise<void>
}

/** Context-menu registry plus the test-only resolve hook the shipped registry owns. */
export interface TestContextMenusService extends ContextMenusService {
  resolve(target: CapturedTarget): MenuResolution
}

/** Handler bag passed through `getTriggerProps`. */
export interface MenuTriggerHandlers {
  tabIndex?: number
  'aria-haspopup'?: string
  title?: string
  onContextMenu?: TestEventHandler
  onKeyDown?: TestEventHandler
}

/** Trigger props the fake binding returns. */
export interface MenuTriggerProps extends MenuTriggerHandlers {
  tabIndex: number
  onContextMenu(event: TestEvent): void
  onKeyDown(event: TestEvent): void
}

/** The fake binding object exposed to slots as `props.useContextMenu`. */
export interface MenuTriggerBindings {
  getTriggerProps(target: CapturedTarget, handlers?: MenuTriggerHandlers): MenuTriggerProps
}

/** Context-menu trigger mock. */
export interface MenuMock {
  opens: Array<{ target: CapturedTarget; point: { x: number; y: number } }>
  useContextMenu: () => MenuTriggerBindings
}

/** One slot registration recorded from the bundle. */
export interface SlotRegistration {
  options: SlotRegisterOptions
  component: TestComponent
}

/** Every registration the bundle made during `apply`. */
export interface FakeRecords {
  localeDictionaries: Array<{ namespace: string; dictionaries: LocaleDictionaries }>
  tabTypes: SidebarRightTabDefinition[]
  slots: SlotRegistration[]
  shortcuts: ShortcutCommand[]
}

/** Recording context built by `createFakeContext`. */
export interface FakeContext {
  ctx: import('../../src/client/types/dsh.ts').ClientContext
  records: FakeRecords
  menu: MenuService
  /** Dispose every effect the bundle registered, as unloading the plugin would. */
  dispose(): void
}

/** The services the fake context hands to an injected callback. */
export interface FakeSidebarTarget extends SidebarRightTarget {}

/** One envelope the Host answers; tests assert `ok` before reading one branch. */
export interface RpcFailure {
  code: string
  message: string
}

/**
 * Wire envelope of one RPC reply. Tests assert `ok` in the branch they read,
 * then read only that branch's field, so both fields stay addressable here.
 */
export interface RpcReply<T> {
  ok: boolean
  value: T
  error: RpcFailure
}

/** A tab the panel opened through `tab.actions.openTab`. */
export interface OpenedTab {
  kind: string
  options: { params: Record<string, unknown> }
}

/** Convenience re-export used by tab fixture helpers. */
export type { SidebarRightGuideEntry }
