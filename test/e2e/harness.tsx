/**
 * Browser harness for the real-browser E2E smoke.
 *
 * The bundle is loaded exactly as DSH loads it: a classic script calls
 * `window.__ModuleLoader__.load({ id, factory })`, the harness evaluates that
 * factory with real React as the `react` external and renders the registered
 * Git pane with `react-dom/client`. A small DSH-shaped host supplies locale,
 * Slot, context-menu and sidebar registries; menus render as a real overlay and
 * actions flow through the bundle's own contribution and command bus. Every
 * Git command is served by the built Host entry over the real loopback RPC
 * route against a temporary Git repository.
 */

import * as React from 'react'
import { createRoot } from 'react-dom/client'
import type { E2eApi, E2eLoaderRegistration, E2eNotice, E2eRpcCall } from './support/api.ts'

type Cleanup = () => void

/** One registered Slot component plus the props its registration injects. */
interface SlotRegistration {
  readonly name: string
  readonly key?: string
  readonly id?: string
  readonly locale?: string
  readonly inject?: () => Readonly<Record<string, unknown>>
  readonly component: React.ComponentType<Record<string, unknown>>
}

/** One host dropdown-row description a context-menu contribution returns. */
interface MenuAction {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly children?: readonly MenuAction[]
  readonly run?: () => void | Promise<void>
  readonly failureLabel?: string
}

/** One resolved menu item with the callback the overlay executes. */
interface ResolvedMenuItem {
  readonly id: string
  readonly label: string
  readonly disabled: boolean
  readonly danger: boolean
  readonly separatorBefore: boolean
  readonly children?: readonly ResolvedMenuItem[]
  readonly run?: () => void | Promise<void>
  readonly failureLabel?: string
}

/** One namespaced contribution registered by the bundle. */
interface MenuContribution {
  readonly id: string
  readonly target: string
  readonly order: number
  readonly resolve: (
    value: unknown,
    signal: AbortSignal,
  ) => readonly MenuAction[] | Promise<readonly MenuAction[]>
}

/** Trigger target passed by the panel's row adapter. */
interface CapturedTarget {
  readonly kind: string
  readonly value: unknown
}

/** Props a menu trigger binding merges into an element. */
type TriggerProps = Record<string, unknown>

/** The host context-menu hook shape the panel consumes. */
type UseContextMenu = () => {
  getTriggerProps(target: CapturedTarget, handlers?: Record<string, unknown>): TriggerProps
}

/** Notice store shared between the host service and the rendered status area. */
function createNoticeStore() {
  let notices: E2eNotice[] = []
  let sequence = 0
  const listeners = new Set<() => void>()
  const update = (next: E2eNotice[]): void => {
    notices = next
    for (const listener of [...listeners]) listener()
  }
  return {
    push(text: string, success: boolean): void {
      sequence += 1
      update([...notices, { id: sequence, text, success }].slice(-10))
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: (): E2eNotice[] => notices,
  }
}

type NoticeStore = ReturnType<typeof createNoticeStore>

/** Render host-level notices through the shared-service fallback. */
function HostNotices(props: { readonly store: NoticeStore }): React.ReactElement {
  const notices = React.useSyncExternalStore(
    (listener) => props.store.subscribe(listener),
    () => props.store.getSnapshot(),
  )
  return (
    <div
      data-testid='host-notices'
      style={{
        position: 'fixed',
        right: '12px',
        top: '12px',
        zIndex: 10001,
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        maxWidth: '320px',
        pointerEvents: 'none',
        font: '12px/16px system-ui, sans-serif',
      }}
    >
      {notices.map((notice) => (
        <div
          key={notice.id}
          role='status'
          data-testid='host-notice'
          data-success={notice.success ? 'true' : 'false'}
          style={{
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-2)',
            color: 'var(--dsw-alias-label-primary)',
          }}
        >
          {notice.text}
        </div>
      ))}
    </div>
  )
}

/** One open context-menu state. */
interface OpenMenu {
  readonly target: CapturedTarget
  readonly x: number
  readonly y: number
  readonly invoker: HTMLElement | null
  readonly items: readonly ResolvedMenuItem[]
}

/** Project one contribution action into a resolved menu item. */
function projectAction(contribution: MenuContribution, action: MenuAction): ResolvedMenuItem {
  return {
    id: `${contribution.id}/${encodeURIComponent(action.id)}`,
    label: action.label,
    disabled: action.disabled === true,
    danger: action.danger === true,
    separatorBefore: action.separatorBefore === true,
    ...(action.children === undefined
      ? {}
      : {
          children: action.children.map((child) => projectAction(contribution, child)),
        }),
    ...(action.run === undefined ? {} : { run: action.run }),
    ...(action.failureLabel === undefined ? {} : { failureLabel: action.failureLabel }),
  }
}

/** Resolve every matching contribution exactly as the shared registry does. */
async function resolveMenuItems(
  contributions: readonly MenuContribution[],
  target: CapturedTarget,
  notify: (text: string, success: boolean) => void,
): Promise<ResolvedMenuItem[]> {
  const matching = contributions
    .filter((contribution) => contribution.target === target.kind)
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id))
  const items: ResolvedMenuItem[] = []
  for (const contribution of matching) {
    try {
      const actions = await contribution.resolve(target.value, new AbortController().signal)
      for (const action of actions ?? []) items.push(projectAction(contribution, action))
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), false)
    }
  }
  return items
}

/** One rendered menu row, including nested groups. */
function MenuItems(props: {
  readonly items: readonly ResolvedMenuItem[]
  readonly onSelect: (item: ResolvedMenuItem) => void
  readonly level?: number
}): React.ReactElement {
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() => new Set())
  const level = props.level ?? 0
  return (
    <>
      {props.items.map((item) => {
        const hasChildren = item.children !== undefined && item.children.length > 0
        const isExpanded = expanded.has(item.id)
        return (
          <React.Fragment key={item.id}>
            {item.separatorBefore ? (
              <hr
                style={{
                  height: '1px',
                  margin: '4px 0',
                  border: 0,
                  background: 'var(--dsw-alias-border-l3)',
                }}
              />
            ) : null}
            <button
              type='button'
              role='menuitem'
              data-action-id={item.id}
              disabled={item.disabled}
              aria-disabled={item.disabled ? 'true' : undefined}
              aria-haspopup={hasChildren ? 'menu' : undefined}
              aria-expanded={hasChildren ? isExpanded : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '100%',
                minHeight: '24px',
                padding: `4px 8px 4px ${8 + level * 14}px`,
                border: 0,
                borderRadius: '4px',
                background: 'transparent',
                color: item.danger
                  ? 'var(--dsw-alias-state-error-primary)'
                  : 'var(--dsw-alias-label-primary)',
                opacity: item.disabled ? 0.45 : 1,
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                textAlign: 'left',
                font: '13px/18px system-ui, sans-serif',
              }}
              onClick={() => {
                if (item.disabled) return
                if (hasChildren) {
                  setExpanded((current) => {
                    const next = new Set(current)
                    if (next.has(item.id)) next.delete(item.id)
                    else next.add(item.id)
                    return next
                  })
                  return
                }
                props.onSelect(item)
              }}
            >
              {item.label}
            </button>
            {hasChildren && isExpanded ? (
              // biome-ignore lint/a11y/useSemanticElements: the group stays inside the popup's menu surface.
              <div
                role='group'
                aria-label={item.label}
                style={{ display: 'flex', flexDirection: 'column' }}
              >
                <MenuItems
                  items={item.children ?? []}
                  onSelect={props.onSelect}
                  level={level + 1}
                />
              </div>
            ) : null}
          </React.Fragment>
        )
      })}
    </>
  )
}

/** Render one resolved context menu and own dismissal and keyboard movement. */
function ContextMenuOverlay(props: {
  readonly menu: OpenMenu
  readonly onClose: (restoreFocus: boolean) => void
  readonly onSelect: (item: ResolvedMenuItem) => void
}): React.ReactElement {
  const menuRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    )
    first?.focus()
    const onPointerDown = (event: PointerEvent): void => {
      const root = menuRef.current
      if (root !== null && event.target instanceof Node && root.contains(event.target)) return
      props.onClose(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [props.onClose])
  const move = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      props.onClose(true)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ) ?? []),
    ]
    if (buttons.length === 0) return
    event.preventDefault()
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    let next = current
    if (event.key === 'ArrowDown') next = Math.min(current + 1, buttons.length - 1)
    else if (event.key === 'ArrowUp') next = Math.max(current - 1, 0)
    else if (event.key === 'Home') next = 0
    else next = buttons.length - 1
    buttons[next]?.focus()
  }
  return (
    <div
      ref={menuRef}
      role='menu'
      aria-label='Context menu'
      onKeyDown={move}
      style={{
        position: 'fixed',
        left: `${Math.max(0, props.menu.x)}px`,
        top: `${Math.max(0, props.menu.y)}px`,
        zIndex: 10000,
        display: 'flex',
        flexDirection: 'column',
        minWidth: '200px',
        maxHeight: '80vh',
        overflowY: 'auto',
        padding: '4px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        boxShadow: 'var(--dsw-elevation-prominent)',
      }}
    >
      <MenuItems items={props.menu.items} onSelect={props.onSelect} />
    </div>
  )
}

/** Catch harness render failures and show them in the page and state. */
class HarnessErrorBoundary extends React.Component<
  { readonly children?: React.ReactNode },
  { readonly error: string | null }
> {
  override state: { readonly error: string | null } = { error: null }

  static getDerivedStateFromError(error: unknown): { readonly error: string } {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  override componentDidCatch(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    window.__E2E__.status = 'error'
    window.__E2E__.error = message
  }

  override render(): React.ReactNode {
    if (this.state.error !== null) {
      return (
        <pre data-testid='harness-error' style={{ color: '#b00', whiteSpace: 'pre-wrap' }}>
          {this.state.error}
        </pre>
      )
    }
    return this.props.children
  }
}

/** Load `/client.js` as a classic script. */
function loadScript(source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = source
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`failed to load ${source}`))
    document.head.appendChild(script)
  })
}

/** Read one optional query parameter. */
function queryParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name)
}

/** Boot the harness against the built client bundle. */
async function boot(): Promise<void> {
  const sessionId = queryParam('session') ?? ''
  const notices = createNoticeStore()
  const calls: E2eRpcCall[] = []
  const openedTabs: E2eApi['openedTabs'][number][] = []
  const state: { status: E2eApi['status']; error: string | null } = {
    status: 'loading',
    error: null,
  }
  let moduleId: string | null = null
  let mounted = false
  let unmountImpl: (() => void) | undefined
  const api: E2eApi = {
    get status() {
      return state.status
    },
    set status(value) {
      state.status = value
    },
    get error() {
      return state.error
    },
    set error(value) {
      state.error = value
    },
    sessionId,
    get moduleId() {
      return moduleId
    },
    calls,
    get notices() {
      return notices.getSnapshot()
    },
    openedTabs,
    get mounted() {
      return mounted
    },
    unmount() {
      unmountImpl?.()
    },
  }
  window.__E2E__ = api
  const rootElement = document.getElementById('root')
  if (rootElement === null) throw new Error('the harness page has no #root')
  if (sessionId === '') throw new Error('the harness page needs a ?session= query parameter')

  const contributions: MenuContribution[] = []
  const registrations: SlotRegistration[] = []
  const tabTypes: Array<{ readonly id: string; readonly kind: string }> = []
  const cleanups: Cleanup[] = []
  const dictionaries = new Map<string, Record<string, Record<string, string>>>()
  const language = queryParam('lang') === 'zh' ? 'zh' : 'en'
  const translate = (namespace: string) => (key: string, params?: Record<string, unknown>) => {
    const dictionary = dictionaries.get(namespace)?.[language] ?? {}
    let text = dictionary[key] ?? key
    for (const [name, value] of Object.entries(params ?? {})) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
    return text
  }
  // Record every RPC request and the watch answers the panel reads. The real
  // fetch stays in charge of the response; a clone only observes it.
  const nativeFetch = window.fetch.bind(window)
  const recordResponse = (record: E2eRpcCall, response: Response): void => {
    if (record.op !== 'watch') return
    void response
      .clone()
      .json()
      .then((body: unknown) => {
        if (body === null || typeof body !== 'object') return
        const envelope = body as {
          readonly ok?: boolean
          readonly value?: {
            readonly watching?: boolean
            readonly worktree?: number
            readonly references?: number
          }
          readonly error?: { readonly code?: string; readonly message?: string }
        }
        if (envelope.ok === true && envelope.value !== undefined) {
          record.watch = envelope.value
        } else if (envelope.error !== undefined) {
          record.watch = { error: envelope.error }
        }
      })
      .catch(() => {})
  }
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let record: E2eRpcCall | undefined
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    let pathname = ''
    try {
      pathname = new URL(rawUrl, window.location.href).pathname
    } catch {
      pathname = ''
    }
    if (pathname === '/api/dsh-git-sidepanel/rpc' && typeof init?.body === 'string') {
      try {
        const parsed: unknown = JSON.parse(init.body)
        if (parsed !== null && typeof parsed === 'object') {
          const body = parsed as Record<string, unknown>
          record = {
            op: typeof body.op === 'string' ? body.op : '',
            body,
          }
          calls.push(record)
        }
      } catch {
        // A malformed body never leaves the test; the Host rejects it too.
      }
    }
    if (
      queryParam('view') === 'settings' &&
      record !== undefined &&
      (record.op === 'ai-commit-prompt' || record.op === 'ai-commit-models')
    ) {
      const value =
        record.op === 'ai-commit-prompt'
          ? {
              system: 'You write concise Git commit messages.',
              template: 'Write a message for:\n<changes>',
              limits: { provider: 200, model: 200, instructions: 2000 },
            }
          : { providers: [] }
      return new Response(JSON.stringify({ ok: true, value }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    const response = await nativeFetch(input, init)
    if (record !== undefined) recordResponse(record, response)
    return response
  }

  const contextMenus = {
    register(contribution: MenuContribution): Cleanup {
      contributions.push(contribution)
      return () => {
        const index = contributions.indexOf(contribution)
        if (index !== -1) contributions.splice(index, 1)
      }
    },
    notify(text: string, success = false): void {
      notices.push(text, success)
    },
  }

  const slots = {
    inject<Result>(_name: string, callback: () => Result): Cleanup {
      const result = callback()
      return () => {
        if (typeof result === 'function') (result as Cleanup)()
      }
    },
    register<Props extends object>(
      options: {
        readonly name: string
        readonly key?: string
        readonly id?: string
        readonly locale?: string
        readonly inject?: () => Readonly<Record<string, unknown>>
      },
      component: React.ComponentType<Props>,
    ): Cleanup {
      const registration: SlotRegistration = {
        ...options,
        component: component as unknown as React.ComponentType<Record<string, unknown>>,
      }
      registrations.push(registration)
      return () => {
        const index = registrations.indexOf(registration)
        if (index !== -1) registrations.splice(index, 1)
      }
    },
  }

  const locale = {
    register(
      namespace: string,
      values: Readonly<Record<string, Readonly<Record<string, string>>>>,
    ): Cleanup {
      dictionaries.set(namespace, values as Record<string, Record<string, string>>)
      return () => {
        dictionaries.delete(namespace)
      }
    },
    bind: translate,
  }

  const shortcuts = {
    register(): Cleanup {
      return () => {}
    },
  }

  const baseContext = {
    effect(callback: () => unknown): Cleanup {
      const cleanup = callback()
      let disposed = false
      const dispose = (): void => {
        if (disposed) return
        disposed = true
        if (typeof cleanup === 'function') cleanup()
      }
      cleanups.push(dispose)
      return dispose
    },
    locale,
    slots,
    sidebarRightTabs: {
      register(definition: { readonly id: string; readonly kind: string }): Cleanup {
        tabTypes.push(definition)
        return () => {
          const index = tabTypes.indexOf(definition)
          if (index !== -1) tabTypes.splice(index, 1)
        }
      },
    },
    sidebarRight: {
      commandTarget: () => undefined,
      openTabFromTarget: () => {},
    },
  }

  const view = queryParam('view') ?? 'panel'
  const services: Record<string, unknown> = { shortcuts, contextMenus }
  if (view === 'settings') {
    const snapshot = {
      status: 'ready',
      value: {
        aiCommit: {
          language: 'auto',
          route: 'session',
          provider: '',
          model: '',
          scope: 'all',
          instructions: '',
        },
        changes: { view: 'list', sort: 'path' },
        views: { repositories: false, workspace: true, graph: true },
      },
      base: {
        aiCommit: {
          language: 'auto',
          route: 'session',
          provider: '',
          model: '',
          scope: 'all',
          instructions: '',
        },
        changes: { view: 'list', sort: 'path' },
        views: { repositories: false, workspace: true, graph: true },
      },
      user: {},
      revision: 1,
      writable: true,
    }
    const listeners = new Set<() => void>()
    const settingsForm = {
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      async mutate(): Promise<boolean> {
        return true
      },
    }
    services.configForms = { get: () => settingsForm }
  }
  const context = {
    ...baseContext,
    inject(names: readonly string[], callback: (scoped: unknown) => void): void {
      const scoped: Record<string, unknown> = { ...baseContext }
      for (const name of names) scoped[name] = services[name]
      callback(scoped)
    },
  }

  let registration: E2eLoaderRegistration | undefined
  window.__ModuleLoader__ = {
    load(value) {
      registration = value
    },
  }

  await loadScript('/client.js')
  if (registration === undefined) throw new Error('client.js did not call ModuleLoader.load')
  moduleId = registration.id
  const plugin = registration.factory((specifier: string) => {
    if (specifier === 'react') return React
    if (specifier === '@deepseek-ai/dsh-client-ui-primitives') {
      // The guarded icon and Toast wrappers fall back to the plugin's own
      // artwork and the shared notification service when the Host provides no
      // usable primitives entry.
      return {}
    }
    throw new Error(`unexpected client external "${specifier}"`)
  }) as { apply(context: unknown): void }
  plugin.apply(context)

  const gitSlot = registrations.find(
    (candidate) =>
      candidate.name === 'sidebar.right.pane.tab' && candidate.key === 'dsh-git-sidepanel/git',
  )
  const diffSlot = registrations.find(
    (candidate) =>
      candidate.name === 'sidebar.right.pane.tab' && candidate.key === 'dsh-git-sidepanel/diff',
  )
  const settingsSlot = registrations.find((candidate) => candidate.name === 'plugins.row.config')
  const selectedSlot = view === 'diff' ? diffSlot : view === 'settings' ? settingsSlot : gitSlot
  if (selectedSlot === undefined) throw new Error(`the bundle registered no ${view} surface`)
  const panelComponent = selectedSlot.component
  const injected = selectedSlot.inject?.() ?? {}
  const t = translate('gitSidepanel') as (key: string, params?: Record<string, unknown>) => string
  const diffParams: Record<string, unknown> = {}
  for (const key of ['path', 'repoId', 'cwd', 'commit', 'shortOid', 'origPath', 'status']) {
    const value = queryParam(key)
    if (value !== null && value !== '') diffParams[key] = value
  }
  if (queryParam('staged') === 'true') diffParams.staged = true
  if (queryParam('untracked') === 'true') diffParams.untracked = true
  const tab = {
    id: view === 'diff' ? 'tab-diff' : 'tab-1',
    title: view === 'diff' ? 'Diff' : 'Source control',
    visible: true,
    signal: new AbortController().signal,
    actions: {
      openTab(kind: string, options?: Record<string, unknown>) {
        openedTabs.push({ kind, ...(options === undefined ? {} : { options }) })
      },
      openResource() {},
      close() {},
      bindCommands() {
        return () => {}
      },
    },
    navigation: {
      address: view === 'diff' ? 'sidebar://git-diff' : 'sidebar://git',
      params: view === 'diff' ? diffParams : {},
      revision: 0,
    },
  }
  // biome-ignore lint/correctness/noComponentHookFactories: a per-page tab-info callback handed to the panel, not a React hook.
  const useTabInfo = () => ({
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: 'pane-1', isFloating: false },
    tab,
  })

  let root: ReturnType<typeof createRoot> | undefined
  // biome-ignore lint/correctness/noComponentHookFactories: the one harness app owns the per-boot host registries.
  function App(): React.ReactElement {
    const [menu, setMenu] = React.useState<OpenMenu | null>(null)
    const openMenu = React.useCallback(
      (target: CapturedTarget, x: number, y: number, invoker: HTMLElement | null): void => {
        void resolveMenuItems(contributions, target, (text, success) =>
          notices.push(text, success),
        ).then((items) => {
          setMenu({ target, x, y, invoker, items })
        })
      },
      [],
    )
    const closeMenu = React.useCallback((restoreFocus: boolean): void => {
      setMenu((current) => {
        if (restoreFocus && current?.invoker?.isConnected) {
          current.invoker.focus()
        }
        return null
      })
    }, [])
    const selectItem = React.useCallback((item: ResolvedMenuItem): void => {
      setMenu((current) => {
        if (current?.invoker?.isConnected) current.invoker.focus()
        return null
      })
      try {
        const result = item.run?.()
        if (result instanceof Promise) {
          result.catch((error: unknown) => {
            notices.push(
              item.failureLabel ?? (error instanceof Error ? error.message : String(error)),
              false,
            )
          })
        }
      } catch (error) {
        notices.push(
          item.failureLabel ?? (error instanceof Error ? error.message : String(error)),
          false,
        )
      }
    }, [])
    const useContextMenu = React.useMemo<UseContextMenu>(
      () => () => ({
        getTriggerProps(target, handlers = {}) {
          const open = (
            event: {
              readonly defaultPrevented?: boolean
              preventDefault(): void
              stopPropagation(): void
              readonly currentTarget: HTMLElement
            },
            x: number,
            y: number,
          ): void => {
            event.preventDefault()
            event.stopPropagation()
            openMenu(target, x, y, event.currentTarget)
          }
          const originalContextMenu = handlers.onContextMenu
          const originalKeyDown = handlers.onKeyDown
          return {
            ...handlers,
            tabIndex: handlers.tabIndex ?? 0,
            onContextMenu(event: React.MouseEvent<HTMLElement>) {
              if (typeof originalContextMenu === 'function') {
                ;(originalContextMenu as (event: React.MouseEvent<HTMLElement>) => void)(event)
              }
              if (event.defaultPrevented) return
              const rect = event.currentTarget.getBoundingClientRect()
              open(
                event,
                event.clientX !== 0 ? event.clientX : rect.left,
                event.clientY !== 0 ? event.clientY : rect.bottom,
              )
            },
            onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
              if (typeof originalKeyDown === 'function') {
                ;(originalKeyDown as (event: React.KeyboardEvent<HTMLElement>) => void)(event)
              }
              if (
                event.defaultPrevented ||
                event.repeat ||
                event.ctrlKey ||
                event.altKey ||
                event.metaKey
              ) {
                return
              }
              if (!(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
                return
              }
              const rect = event.currentTarget.getBoundingClientRect()
              open(event, rect.left, rect.bottom)
            },
          }
        },
      }),
      [openMenu],
    )
    const Panel = panelComponent
    const panelProps: Record<string, unknown> = {
      sessionId,
      t,
      useTabInfo,
      useContextMenu,
      ...injected,
      ...(view === 'settings' ? { view: 'page' } : {}),
    }
    return (
      <HarnessErrorBoundary>
        <div style={{ display: 'flex', height: '100%', flexDirection: 'column' }}>
          <Panel {...panelProps} />
        </div>
        {menu === null ? null : (
          <ContextMenuOverlay menu={menu} onClose={closeMenu} onSelect={selectItem} />
        )}
        <HostNotices store={notices} />
      </HarnessErrorBoundary>
    )
  }

  root = createRoot(rootElement)
  root.render(<App />)
  mounted = true
  state.status = 'ready'

  function unmount(): void {
    if (!mounted) return
    mounted = false
    root?.unmount()
    for (const dispose of [...cleanups].reverse()) dispose()
    cleanups.length = 0
  }
  unmountImpl = unmount
}

boot().catch((error: unknown) => {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  if (window.__E2E__ !== undefined) {
    window.__E2E__.status = 'error'
    window.__E2E__.error = message
  }
  const rootElement = document.getElementById('root')
  if (rootElement !== null) {
    rootElement.textContent = `E2E harness failed: ${message}`
  }
  console.error('[e2e-harness]', error)
})
