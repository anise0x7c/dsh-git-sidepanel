#!/usr/bin/env node
/** Check captured-value menu semantics against a real, explicitly located DSH installation. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REGISTRY_PACKAGE = '@deepseek-ai/dsh-client-ui-context-menu'
const REGISTRY_CLIENT = join('node_modules', REGISTRY_PACKAGE, 'lib', 'client.js')
const SIDEBAR_PACKAGE = '@deepseek-ai/dsh-client-ui-sidebar-right'
const SIDEBAR_CLIENT = join('node_modules', SIDEBAR_PACKAGE, 'lib', 'client.js')
const PLUGIN_CLIENT = resolve(SCRIPT_DIR, '..', 'client.js')
/** Tab kinds this package owns. A kind is a registry-wide key, so these are the
 * namespace the Sidebar contract depends on; `git` and `git-diff` stay free for
 * another plugin's own Git panel (dsh-better-sidebar registers `git`). */
const TAB_KINDS = ['dsh-git-sidepanel', 'dsh-git-sidepanel-diff']
/** Loader row and Slot key of the settings page the bundle registers. */
const CONFIG_ENTRY_ID = 'git-sidepanel'
const ROW_CONFIG_KEY = `dsh-git-sidepanel#${CONFIG_ENTRY_ID}`

interface Artifact {
  apply(context: unknown): void
}
interface Registration {
  factory(requireDependency: (specifier: string) => unknown): Artifact
}
interface MenuView {
  id: string
  label: string
  children?: MenuView[]
}
interface ContextMenus {
  resolve(target: { kind: string; value: object }): {
    ready: Promise<void>
    source: { getSnapshot(): MenuView[] }
    dispose(): void
  }
}
interface ReactRuntime {
  Fragment: unknown
}
interface ToastNotice {
  id: number
  text: string
  success: boolean
}
interface PaneInjected {
  notify?: (text: string, success?: boolean) => void
  settingsForm?: unknown
}
interface TabTypeDefinition {
  id: string
  kind: string
  priority?: string
  title: (address: string) => string
}
interface TabTypeRegistry {
  register(definition: TabTypeDefinition): () => void
  guide(): Array<{ id: string; title: () => string }>
}

/** Print a concise diagnostic and preserve a failing exit status. */
function fail(message: string): never {
  console.error(`verify-contract: ${message}`)
  process.exit(1)
}

/** Explicit CLI path, then DSH_ROOT; never guess an installation location. */
function dshRoot(argv: string[]): string {
  const index = argv.findIndex((arg) => arg === '--dsh-root' || arg.startsWith('--dsh-root='))
  if (index === -1) {
    const configured = process.env.DSH_ROOT?.trim()
    if (!configured) fail('DSH root is required; pass --dsh-root <path> or set DSH_ROOT')
    return resolve(configured)
  }
  const argument = argv[index]
  if (argument === undefined) fail('--dsh-root requires a directory path')
  const value = argument.includes('=') ? argument.slice(argument.indexOf('=') + 1) : argv[index + 1]
  if (!value || value.startsWith('--')) fail('--dsh-root requires a directory path')
  return resolve(value)
}

const inert = () => {}
const browser = {
  window: {
    __ModuleLoader__: undefined as { load(value: Registration): void } | undefined,
    addEventListener: inert,
    removeEventListener: inert,
  },
  document: {
    querySelector: () => null,
    createElement: () => ({
      dataset: {},
      textContent: '',
      setAttribute: inert,
      appendChild: inert,
    }),
    head: { appendChild: inert },
    body: { appendChild: inert },
    activeElement: null,
    visibilityState: 'visible',
    execCommand: () => false,
    addEventListener: inert,
    removeEventListener: inert,
  },
}

/** Evaluate trusted installed artifacts in a non-rendering browser boundary. */
function loadArtifact(file: string, requireDependency: (specifier: string) => unknown): Artifact {
  let registration: Registration | undefined
  browser.window.__ModuleLoader__ = {
    load(value) {
      registration = value
    },
  }
  try {
    new Function('window', 'document', readFileSync(file, 'utf8'))(browser.window, browser.document)
  } finally {
    browser.window.__ModuleLoader__ = undefined
  }
  if (typeof registration?.factory !== 'function') throw new Error(`${file} has no module factory`)
  return registration.factory(requireDependency)
}

/** The contract check never renders; React is normally supplied by the Web shell. */
function inertReact() {
  return {
    createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
      type,
      props,
      children,
    }),
    Fragment: Symbol('Fragment'),
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, inert],
    useEffect: inert,
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (callback: unknown) => callback,
    useRef: (value: unknown) => ({ current: value }),
    useId: () => 'react-id',
    useContext: () => undefined,
    createContext: (value: unknown) => ({ Provider: null, Consumer: null, defaultValue: value }),
  }
}

/** Only these browser shell capabilities are touched while registering contributions. */
function shellStubs() {
  const notices: ToastNotice[] = []
  const store = {
    /** The Sidebar registry announces every kind change through this export. */
    notifySubscribers: inert,
    createSnapshotStore(initial: unknown) {
      let value = initial
      return {
        getSnapshot: () => value,
        set(next: unknown) {
          value = next
        },
        subscribe: () => inert,
      }
    },
    defineStore({
      init,
      actions,
    }: {
      init(): unknown
      actions: Record<string, (state: unknown, ...args: unknown[]) => unknown>
    }) {
      return {
        create() {
          const state = init()
          return {
            getSnapshot: () => state,
            actions: Object.fromEntries(
              Object.entries(actions).map(([name, action]) => [
                name,
                (...args: unknown[]) => {
                  const result = action(state, ...args)
                  if (name === 'notify' && args[0] !== null) {
                    // The installed registry publishes this payload to its real Toast store.
                    notices.push({ ...(args[0] as ToastNotice) })
                  }
                  return result
                },
              ]),
            ),
          }
        },
      }
    },
  }
  const primitives = new Proxy<Record<string, unknown>>(
    {
      MENU_TRANSITION_MS: { prepare: 0, replace: 0, dismiss: 0 },
    },
    { get: (target, key: string) => target[key] ?? (() => null) },
  )
  return { store, primitives, notices }
}

/** Resolve the actual dictionaries registered by the plugin. */
function createLocale() {
  const dictionaries = new Map<string, Record<string, Record<string, string>>>()
  return {
    register(namespace: string, value: Record<string, Record<string, string>>) {
      dictionaries.set(namespace, value)
      return inert
    },
    bind: (namespace: string) => (key: string, params?: Record<string, unknown>) => {
      const text = dictionaries.get(namespace)?.en?.[key] ?? key
      return Object.entries(params ?? {}).reduce(
        (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
        text,
      )
    },
  }
}

/** Instantiate DSH's real registry; fake only its unrelated shell dependencies. */
function createRegistry(
  root: string,
  dependencies: Record<string, unknown>,
  locale: ReturnType<typeof createLocale>,
): ContextMenus {
  const provided: Record<string, unknown> = {}
  const context = {
    effect: (callback: () => unknown) => callback(),
    locale,
    shortcuts: { catalog: [] },
    provide: (name: string, value: unknown) => {
      provided[name] = value
    },
    slots: {
      register: inert,
      registerFactory: inert,
      provideRoot: inert,
      inject: (_name: string, callback: () => void) => callback(),
    },
  }
  loadArtifact(join(root, REGISTRY_CLIENT), (specifier) => {
    if (specifier in dependencies) return dependencies[specifier]
    throw new Error(`unexpected require("${specifier}") from ${REGISTRY_PACKAGE}`)
  }).apply(context)
  const service = provided.contextMenus
  if (
    typeof service !== 'object' ||
    service === null ||
    !('resolve' in service) ||
    typeof service.resolve !== 'function'
  ) {
    throw new Error(`${REGISTRY_PACKAGE} did not provide contextMenus`)
  }
  // An installed JavaScript artifact is the single dynamic boundary of this integration test.
  return service as ContextMenus
}

/**
 * Chainable stand-in for a shell module the packaged app does not ship, so the
 * Sidebar artifact can be loaded for its registry alone.
 */
function shellModuleStub(): Record<string, unknown> {
  const callable = (): unknown => undefined
  return new Proxy(callable as unknown as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? callable,
  })
}

/**
 * Instantiate DSH's real right-Sidebar tab registry. Only the shell services
 * `apply` touches while registering are faked: nothing renders and no Session
 * opens, so the store, the dock and the focus observer stay inert.
 */
function createTabRegistry(
  root: string,
  dependencies: Record<string, unknown>,
  locale: ReturnType<typeof createLocale>,
): TabTypeRegistry {
  const provided: Record<string, unknown> = {}
  const sessions = {
    retain: () => ({ ready: Promise.resolve(), release: inert }),
  } as Record<string, unknown>
  const inertSessions = new Proxy(sessions, {
    get: (target, key: string) => target[key] ?? (() => inert),
  })
  const context = {
    effect: (callback: () => unknown) => {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : inert
    },
    locale,
    reflect: {
      provide: (name: string, value: unknown) => {
        provided[name] = value
        return inert
      },
    },
    contextMenus: { register: inert, active: () => [] },
    slots: {
      inject: (_name: string, callback: () => unknown) => {
        callback()
        return inert
      },
      register: inert,
      entriesOfSlot: () => [],
      subscribe: inert,
    },
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => inert },
      openRightbar: inert,
      closeRightbar: inert,
    },
    resources: { pin: inert },
    sessions: inertSessions,
    uiSession: {
      adapter: {
        current: { getSnapshot: () => ({ key: 'session-verify' }), subscribe: () => inert },
      },
    },
    shortcuts: { catalog: [], register: () => inert, closeWindow: () => Promise.resolve() },
  }
  // `apply` watches the document for focus changes; this check never renders.
  const globals = globalThis as { MutationObserver?: unknown }
  const observer = globals.MutationObserver
  globals.MutationObserver = class {
    observe() {}
    disconnect() {}
  }
  try {
    loadArtifact(join(root, SIDEBAR_CLIENT), (specifier) => {
      if (specifier in dependencies) return dependencies[specifier]
      throw new Error(`unexpected require("${specifier}") from ${SIDEBAR_PACKAGE}`)
    }).apply(context)
  } finally {
    globals.MutationObserver = observer
  }
  const registry = provided.sidebarRightTabs
  if (
    typeof registry !== 'object' ||
    registry === null ||
    !('register' in registry) ||
    typeof registry.register !== 'function'
  ) {
    throw new Error(`${SIDEBAR_PACKAGE} did not provide sidebarRightTabs`)
  }
  // An installed JavaScript artifact is the single dynamic boundary of this integration test.
  return registry as TabTypeRegistry
}

/** Cover the services used by our plugin's apply without rendering the panel. */
function createPluginContext(
  contextMenus: ContextMenus,
  locale: ReturnType<typeof createLocale>,
  tabs: TabTypeRegistry,
) {
  const slotInjections = new Map<string, () => PaneInjected>()
  const tabTypes: TabTypeDefinition[] = []
  // The bundle's settings page is the form of its own loader row. Without this
  // service the plugin's optional `ctx.inject` never runs the registration, and
  // a broken `plugins.row.config` contribution would pass unnoticed.
  const settingsForm = {
    getSnapshot: () => ({
      status: 'unavailable' as const,
      value: undefined,
      base: undefined,
      user: undefined,
      revision: undefined,
      writable: false,
    }),
    subscribe: () => inert,
    mutate: async () => false,
  }
  const configForms = {
    get: (entryId: string) => {
      if (entryId !== CONFIG_ENTRY_ID) throw new Error(`unexpected settings row "${entryId}"`)
      return settingsForm
    },
  }
  const base = {
    effect: (callback: () => unknown) => callback(),
    locale,
    contextMenus,
    configForms,
    sidebarRight: {},
    sidebarRightTabs: {
      register: (definition: TabTypeDefinition) => {
        tabTypes.push(definition)
        return tabs.register(definition)
      },
    },
    slots: {
      inject: (_name: string, callback: () => void) => callback(),
      register: (options: { name: string; key: string; inject?: () => PaneInjected }) => {
        if (options.inject !== undefined)
          slotInjections.set(`${options.name}:${options.key}`, options.inject)
        return inert
      },
    },
  }
  return {
    ...base,
    settingsForm,
    slotInjections,
    tabTypes,
    inject: (required: string[], callback: (context: object) => unknown) =>
      callback(required.includes('shortcuts') ? { ...base, shortcuts: { register: inert } } : base),
  }
}

/** Targets mirror what rows capture, not what a contribution assumes it receives. */
function scenarios(): Array<{
  name: string
  expected: string[]
  nested?: Record<string, string[]>
  value: object
}> {
  const sessionId = 'session-verify',
    panelId = 'git-panel-verify'
  const cwd = '/home/example/project',
    path = 'src/client/menu/actions.ts'
  const change = (kind: string, detail: object) => ({
    sessionId,
    kind,
    cwd,
    busy: false,
    panelId,
    ...detail,
  })
  return [
    {
      name: 'changed file row',
      expected: ['open', 'stage', 'discard', 'ignore', 'copy-relative', 'copy-path'],
      value: change('file', { section: 'changes', path }),
    },
    {
      name: 'commit-details file row',
      expected: ['copy-relative', 'copy-path'],
      value: change('commitFile', { section: 'commit', path }),
    },
    {
      name: 'changes group header',
      expected: ['stage-all', 'discard-all', 'refresh'],
      value: { sessionId, kind: 'section', section: 'changes', busy: false, panelId },
    },
    {
      name: 'commit row with local heads',
      expected: [
        'checkout',
        'checkout-detached',
        'create-branch',
        'delete-branch',
        'create-tag',
        'copy-id',
        'copy-message',
      ],
      nested: {
        checkout: ['main', 'feature/menu'],
        'delete-branch': ['feature/menu'],
      },
      value: {
        sessionId,
        kind: 'commit',
        oid: '7cac4e6b1f9d2a6e0b4c8d7a5f3e1c9b'.padEnd(40, '0'),
        shortOid: '7cac4e6',
        subject: 'Fix empty context menus',
        branchHeads: [
          { name: 'main', current: true },
          { name: 'feature/menu', current: false },
        ],
      },
    },
    {
      name: 'diff header',
      expected: ['copy-relative', 'copy-path'],
      value: { sessionId, kind: 'diff', path, cwd },
    },
  ]
}

async function main(): Promise<void> {
  const root = dshRoot(process.argv.slice(2))
  if (!existsSync(root) || !statSync(root).isDirectory())
    fail(`DSH installation not found at ${root}; pass --dsh-root <path> or set DSH_ROOT`)
  if (!existsSync(join(root, REGISTRY_CLIENT))) fail(`context-menu registry not found at ${root}`)
  if (!existsSync(join(root, SIDEBAR_CLIENT))) fail(`right-Sidebar registry not found at ${root}`)
  if (!existsSync(PLUGIN_CLIENT)) fail(`plugin artifact not found; run pnpm build`)
  const locale = createLocale()
  let react: ReactRuntime | undefined, jsxRuntime: unknown
  try {
    const fromRoot = createRequire(join(root, 'package.json'))
    react = fromRoot('react') as ReactRuntime
    jsxRuntime = fromRoot('react/jsx-runtime')
  } catch {
    /* Packaged DSH can omit React; the Web shell supplies it. */
  }
  const installed = react !== undefined
  react ??= inertReact()
  jsxRuntime ??= { Fragment: react.Fragment, jsx: () => null, jsxs: () => null }
  const stubs = shellStubs()
  const fromRoot = (() => {
    try {
      return createRequire(join(root, 'package.json'))
    } catch {
      return undefined
    }
  })()
  // 0.2.2 artifacts import the client entry from the package root; 0.2.3 moved
  // the same modules behind `/client`, so map both spellings to one stub.
  const dockkit = shellModuleStub()
  const dependencies = {
    react,
    'react/jsx-runtime': jsxRuntime,
    'react-dom': { createPortal: (node: unknown) => node },
    '@deepseek-ai/dsh-client-store': stubs.store,
    '@deepseek-ai/dsh-client-ui-primitives': stubs.primitives,
    '@deepseek-ai/dsh-client-ui-primitives/client': stubs.primitives,
    '@deepseek-ai/dsh-client-ui-dockkit': dockkit,
    '@deepseek-ai/dsh-client-ui-dockkit/client': dockkit,
    zod: (() => {
      try {
        return fromRoot?.('zod') ?? shellModuleStub()
      } catch {
        return shellModuleStub()
      }
    })(),
  }
  const contextMenus = createRegistry(root, dependencies, locale)
  const tabTypes = createTabRegistry(root, dependencies, locale)
  const pluginContext = createPluginContext(contextMenus, locale, tabTypes)
  // The bundle reports a refused optional registration through `console.warn`
  // instead of throwing, so a warning from its own namespace is a failure here:
  // the artifact must register every contribution the installed Host admits.
  const warnings: string[] = []
  const warn = console.warn
  console.warn = (...values: unknown[]) => {
    warnings.push(values.map((value) => String(value)).join(' '))
  }
  try {
    loadArtifact(PLUGIN_CLIENT, (specifier) => {
      if (specifier === 'react') return react
      throw new Error(`undeclared plugin external: ${specifier}`)
    }).apply(pluginContext)
  } finally {
    console.warn = warn
  }
  console.log(`verify-contract: ${REGISTRY_PACKAGE} — ${join(root, REGISTRY_CLIENT)}`)
  console.log(`  React: ${installed ? 'installed' : 'inert stand-in (Web shell seeds React)'}`)
  let total = 0
  const failures: string[] = []
  for (const scenario of scenarios()) {
    const resolution = contextMenus.resolve({ kind: 'gitSidepanelItem', value: scenario.value })
    try {
      await resolution.ready
      const views = resolution.source.getSnapshot()
      const ids = views.map((view) => view.id)
      const expected = scenario.expected.map((action) => `git-sidepanel.actions/${action}`)
      for (const id of expected)
        if (!ids.includes(id)) failures.push(`${scenario.name}: missing ${id}`)
      const flattened = views.flatMap(function flatten(view): MenuView[] {
        return [view, ...(view.children ?? []).flatMap(flatten)]
      })
      for (const [parent, children] of Object.entries(scenario.nested ?? {})) {
        for (const child of children) {
          const nested = `git-sidepanel.actions/${parent}/${encodeURIComponent(child)}`
          if (!flattened.some((view) => view.id === nested))
            failures.push(`${scenario.name}: missing nested action ${nested}`)
        }
      }
      for (const view of flattened) {
        if (typeof view.label !== 'string' || !view.label)
          failures.push(`${scenario.name}: ${view.id} has no label`)
      }
      total += flattened.length
      console.log(`${scenario.name}: ${flattened.length} commands — ${ids.join(', ')}`)
    } finally {
      resolution.dispose()
    }
  }
  const registered = pluginContext.tabTypes.map((definition) => definition.kind)
  if (registered.join(',') !== TAB_KINDS.join(',')) {
    failures.push(
      `right Sidebar tab kinds are ${registered.join(', ') || 'none'}; this package owns ${TAB_KINDS.join(', ')}`,
    )
  }
  // A second panel registering a generic Git tab must load next to this one, and
  // the registry must still refuse a real duplicate — the rule that failed
  // dsh-better-sidebar's `git` type before the kinds were namespaced.
  for (const kind of ['git', 'git-diff']) {
    try {
      tabTypes.register({
        id: `contract/foreign-${kind}`,
        kind,
        priority: 'extension',
        title: () => kind,
      })
    } catch (error) {
      failures.push(
        `the panel holds the generic tab kind "${kind}" another sidebar plugin registers: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }
  for (const kind of TAB_KINDS) {
    let duplicate = true
    try {
      tabTypes.register({
        id: `contract/duplicate-${kind}`,
        kind,
        priority: 'extension',
        title: () => kind,
      })
      duplicate = false
    } catch {
      /* The registry is expected to reject the duplicate. */
    }
    if (!duplicate) failures.push(`the real registry accepted a second "${kind}" type`)
  }
  const guide = tabTypes.guide().map((entry) => entry.id)
  if (!registered.length) failures.push('no right Sidebar tab type was registered')
  if (!guide.includes('source-control'))
    failures.push(
      `the panel's guide card is missing from the real registry (${guide.join(', ') || 'empty'})`,
    )
  console.log(
    `right Sidebar: tab kinds ${registered.join(', ')}; guide cards ${guide.join(', ')}; a foreign "git" type is admitted and duplicate kinds are rejected`,
  )
  const rowConfig = pluginContext.slotInjections.get(`plugins.row.config:${ROW_CONFIG_KEY}`)
  const settingsInjection = rowConfig?.()
  if (settingsInjection === undefined) {
    failures.push(
      `the AI commit settings page is not registered at plugins.row.config:${ROW_CONFIG_KEY}`,
    )
  } else if (settingsInjection.settingsForm !== pluginContext.settingsForm) {
    failures.push("the settings page did not receive its loader row's configuration form")
  }
  for (const message of warnings) {
    if (message.startsWith('[git-sidepanel]')) {
      failures.push(`the bundle warned while registering: ${message}`)
    }
  }
  console.log(
    `settings page: plugins.row.config:${ROW_CONFIG_KEY} ${
      settingsInjection === undefined ? 'missing' : 'registered with its row form'
    }; ${warnings.length} warning(s)`,
  )
  const face = pluginContext.slotInjections.get('sidebar.right.pane.tab:dsh-git-sidepanel/git')?.()
  if (typeof face?.notify !== 'function') {
    failures.push('Git pane has no injected host notification callback')
  } else {
    face.notify('Commit completed', true)
    face.notify('Commit completed', true)
    face.notify('Repository is busy')
    const [first, repeated, guard] = stubs.notices
    if (
      stubs.notices.length !== 3 ||
      first?.text !== 'Commit completed' ||
      first.success !== true ||
      repeated?.text !== first.text ||
      repeated.success !== true ||
      repeated.id <= first.id ||
      guard?.text !== 'Repository is busy' ||
      guard.success !== false ||
      guard.id <= repeated.id
    ) {
      failures.push(
        'Git pane feedback did not reach the real host Toast store with fresh ids and correct success styling',
      )
    }
  }
  if (failures.length) fail(failures.join('\n'))
  console.log(
    `verify-contract: OK — 5 targets, ${total} commands, ${registered.length} right-Sidebar tab types, the settings page and shared Toast feedback verified through the real registries`,
  )
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)))
