#!/usr/bin/env node
/**
 * Check the plugin's contracts against a real, explicitly located DSH root.
 *
 * Each contract profile is a published DSH line with a locked client graph
 * (React/ReactDOM, Zod and the two DSH client registries). The check loads the
 * installed registries, builds and renders the plugin's real React components
 * with the profile's real React/ReactDOM, drives the real context-menu registry
 * and verifies the built Host entry against both Host admission shapes.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  CONTRACT_PROFILE_IDS,
  CONTRACT_PROFILES,
  type ContractProfile,
  type ContractProfileId,
  resolveContractProfile,
} from './contract-profiles.ts'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const WORKSPACE = resolve(SCRIPT_DIR, '..')
const REGISTRY_PACKAGE = '@deepseek-ai/dsh-client-ui-context-menu'
const REGISTRY_CLIENT = join('node_modules', REGISTRY_PACKAGE, 'lib', 'client.js')
const SIDEBAR_PACKAGE = '@deepseek-ai/dsh-client-ui-sidebar-right'
const SIDEBAR_CLIENT = join('node_modules', SIDEBAR_PACKAGE, 'lib', 'client.js')
const PLUGIN_CLIENT = join(WORKSPACE, 'client.js')
const HOST_CLIENT = join(WORKSPACE, 'index.js')
/** Tab kinds this package owns. A kind is a registry-wide key, so these are the
 * namespace the Sidebar contract depends on; `git` and `git-diff` stay free for
 * another plugin's own Git panel (dsh-better-sidebar registers `git`). */
const TAB_KINDS = ['dsh-git-sidepanel', 'dsh-git-sidepanel-diff']
const GIT_TAB_ID = 'dsh-git-sidepanel/git'
const DIFF_TAB_ID = 'dsh-git-sidepanel/diff'
/** Loader row and Slot key of the settings page the bundle registers. */
const CONFIG_ENTRY_ID = 'git-sidepanel'
const ROW_CONFIG_KEY = `dsh-git-sidepanel#${CONFIG_ENTRY_ID}`
const NS = 'gitSidepanel'

interface Artifact {
  apply(context: unknown, config?: unknown): unknown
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
  readonly Fragment: unknown
  readonly version: string
  createElement(type: unknown, props: unknown, ...children: unknown[]): unknown
}
interface ReactDomServer {
  renderToStaticMarkup(element: unknown): string
}
interface ReactJsxRuntime {
  readonly Fragment: unknown
  jsx(...args: unknown[]): unknown
  jsxs(...args: unknown[]): unknown
}
interface ToastNotice {
  id: number
  text: string
  success: boolean
}
interface PaneInjected {
  notify?: (text: string, success?: boolean) => void
  settingsForm?: unknown
  changePreference?: unknown
  viewPreference?: unknown
  store?: ToastStoreLike
  [key: string]: unknown
}
interface ToastStoreLike {
  getSnapshot(): unknown
  subscribe(listener: () => void): () => void
  push(input: { readonly text: string; readonly success: boolean }): void
  dismiss(): void
}
interface SettingsFormLike {
  getSnapshot(): {
    status: 'ready' | 'loading' | 'unavailable'
    value: unknown
    base: unknown
    user: unknown
    revision: number | undefined
    writable: boolean
  }
  subscribe(listener: () => void): () => void
  mutate(ops: readonly unknown[], expectedRevision?: number): Promise<boolean>
}
interface TabTypeDefinition {
  id: string
  kind: string
  priority?: string
  title: (address: string) => string
  guide?: readonly { id: string; title: () => string; description?: () => string }[]
}
interface TabTypeRegistry {
  register(definition: TabTypeDefinition): () => void
  guide(): Array<{ id: string; title: () => string }>
}
type Component = (props: Record<string, unknown>) => unknown
interface SlotRegisterOptions {
  name: string
  key?: string
  id?: string
  locale?: string
  inject?: () => Readonly<Record<string, unknown>>
}
interface HostConnection {
  requestRejection?(request: IncomingMessage): 401 | 403 | 503 | undefined
  admit?(request: IncomingMessage): { peer: unknown } | { rejection: 401 | 403 | 503 }
}
interface HostRoute {
  readonly kind?: string
  readonly path: string
  readonly auth?: string
  readonly handler: (request: IncomingMessage, response: ServerResponse, peer?: unknown) => unknown
}
interface ConsoleLog {
  warnings: string[]
  errors: string[]
}

/** Print a concise diagnostic and preserve a failing exit status. */
function fail(message: string): never {
  console.error(`verify-contract: ${message}`)
  process.exit(1)
}

/** Parse the explicit CLI root and optional profile, defaulting to DSH_ROOT. */
function parseOptions(argv: string[]): { dshRoot: string; profile: string | undefined } | null {
  let root: string | undefined
  let profile: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') {
      console.log(
        'Usage: verify-contract.ts --dsh-root <path> [--profile <id>]\n' +
          `Profiles: ${CONTRACT_PROFILE_IDS.join(', ')} (default ${CONTRACT_PROFILES['0.3'].id})`,
      )
      return null
    }
    if (argument === '--dsh-root') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--'))
        fail('--dsh-root requires a directory path')
      root = resolve(value)
      index += 1
      continue
    }
    if (argument?.startsWith('--dsh-root=')) {
      const value = argument.slice('--dsh-root='.length)
      if (value === '') fail('--dsh-root requires a directory path')
      root = resolve(value)
      continue
    }
    if (argument === '--profile') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) fail('--profile requires a profile name')
      profile = value
      index += 1
      continue
    }
    if (argument?.startsWith('--profile=')) {
      const value = argument.slice('--profile='.length)
      if (value === '') fail('--profile requires a profile name')
      profile = value
      continue
    }
    fail(`unknown argument "${argument ?? ''}"; usage: verify-contract.ts --dsh-root <path>`)
  }
  if (root === undefined) {
    const configured = process.env.DSH_ROOT?.trim()
    if (!configured) fail('DSH root is required; pass --dsh-root <path> or set DSH_ROOT')
    root = resolve(configured)
  }
  return { dshRoot: root, profile }
}

/** Read one installed package version from the selected DSH root. */
function installedVersion(root: string, name: string): string {
  const manifestPath = join(root, 'node_modules', ...name.split('/'), 'package.json')
  if (!existsSync(manifestPath)) throw new Error(`${name} is not installed at ${root}`)
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('version' in parsed) ||
    typeof (parsed as { version?: unknown }).version !== 'string'
  ) {
    throw new Error(`${name} at ${root} has no version in its package.json`)
  }
  return (parsed as { version: string }).version
}

/** Require one installed version to match the selected profile's lockfile pin. */
function requireInstalledVersion(
  root: string,
  name: string,
  expected: string,
  profile: ContractProfile,
): void {
  const actual = installedVersion(root, name)
  if (actual !== expected) {
    throw new Error(
      `${name} is ${actual} at ${root}, but profile ${profile.id} requires ${expected}; run scripts/prepare-contract.ts --profile ${profile.id}`,
    )
  }
}

/** Infer the profile from the installed registry versions when CLI omitted it. */
function inferProfile(root: string): ContractProfile | undefined {
  let menu: string
  let sidebar: string
  try {
    menu = installedVersion(root, REGISTRY_PACKAGE)
    sidebar = installedVersion(root, SIDEBAR_PACKAGE)
  } catch {
    return undefined
  }
  if (menu !== sidebar) return undefined
  for (const id of CONTRACT_PROFILE_IDS) {
    if (CONTRACT_PROFILES[id].dshVersion === menu) return CONTRACT_PROFILES[id]
  }
  return undefined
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

/** Evaluate trusted installed artifacts in a non-DOM browser boundary. */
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

/** Capture console output from one contract step so React warnings are caught. */
function captureConsole(run: () => void): ConsoleLog {
  const log: ConsoleLog = { warnings: [], errors: [] }
  const warn = console.warn
  const error = console.error
  console.warn = (...values: unknown[]) => {
    log.warnings.push(values.map((value) => String(value)).join(' '))
  }
  console.error = (...values: unknown[]) => {
    log.errors.push(values.map((value) => String(value)).join(' '))
  }
  try {
    run()
  } finally {
    console.warn = warn
    console.error = error
  }
  return log
}

/**
 * Shell doubles for the modules the packaged app does not ship in this check.
 * React, ReactDOM, Zod and the two DSH client registries stay real.
 */
function shellStubs(hostToast?: (props: Record<string, unknown>) => unknown) {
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
      ...(hostToast === undefined ? {} : { Toast: hostToast }),
    },
    {
      get: (target, key: string) =>
        // The plugin probes `Toast` to decide between the host Toast and the
        // shared-notification fallback; absent means the Host provides none.
        key === 'Toast' ? target[key] : (target[key] ?? (() => null)),
    },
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

/** Instantiate DSH's real context-menu registry; fake only its shell inputs. */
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
  return service as ContextMenus
}

/** Chainable stand-in for a shell module the packaged app does not ship. */
function shellModuleStub(): Record<string, unknown> {
  const callable = (): unknown => undefined
  return new Proxy(callable as unknown as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? callable,
  })
}

/** Instantiate DSH's real right-Sidebar tab registry; fake only its shell services. */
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
  // `apply` watches the document for focus changes; this check never uses a DOM.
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
  return registry as TabTypeRegistry
}

/** Cover the services used by our plugin's apply while capturing slot seats. */
function createPluginContext(
  contextMenus: ContextMenus,
  locale: ReturnType<typeof createLocale>,
  tabs: TabTypeRegistry,
) {
  const slotInjections = new Map<string, () => PaneInjected>()
  const slotComponents = new Map<string, Component>()
  const tabTypes: TabTypeDefinition[] = []
  // A ready form exercises the settings page's actual fields instead of only
  // its unavailable notice. The Host's real settings domain supplies this shape.
  const settingsForm: SettingsFormLike = {
    getSnapshot: () => ({
      status: 'ready' as const,
      value: {
        aiCommit: {
          language: 'auto',
          route: 'session',
          provider: '',
          model: '',
          scope: 'all',
          instructions: '',
        },
      },
      base: {},
      user: {},
      revision: 1,
      writable: true,
    }),
    subscribe: () => inert,
    mutate: async () => true,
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
      inject: (_name: string, callback: () => void) => {
        callback()
        return inert
      },
      register: (options: SlotRegisterOptions, component: unknown) => {
        const key = options.key ?? options.id ?? ''
        const identity = `${options.name}:${key}`
        slotComponents.set(identity, component as Component)
        if (options.inject !== undefined)
          slotInjections.set(identity, options.inject as () => PaneInjected)
        return inert
      },
    },
  }
  return {
    ...base,
    settingsForm,
    slotInjections,
    slotComponents,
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

/** One tab-info hook value for rendering the registered pane bodies/titles. */
function tabInfo(title: string, params: Record<string, unknown> = {}) {
  return {
    tab: {
      title,
      visible: true,
      navigation: { address: '/', params, revision: 0 },
      actions: { openTab: inert, close: inert },
    },
  }
}

/** Render one registered component with the profile's real React/ReactDOM. */
function renderComponent(
  react: ReactRuntime,
  reactDomServer: ReactDomServer,
  component: Component | undefined,
  props: Record<string, unknown>,
  label: string,
  failures: string[],
  logs: ConsoleLog,
): string {
  if (component === undefined) {
    failures.push(`${label} is not registered`)
    return ''
  }
  let markup = ''
  let threw: unknown
  const log = captureConsole(() => {
    try {
      markup = reactDomServer.renderToStaticMarkup(react.createElement(component as unknown, props))
    } catch (error) {
      threw = error
    }
  })
  logs.warnings.push(...log.warnings)
  logs.errors.push(...log.errors)
  if (threw !== undefined) {
    failures.push(
      `${label} failed to render: ${threw instanceof Error ? threw.message : String(threw)}`,
    )
    return ''
  }
  return markup
}

/** Start a real loopback Host with one admission shape and a fake webServer queue. */
async function startHost(
  applyHost: (context: unknown) => unknown,
  profileId: ContractProfileId,
  connection: HostConnection | undefined,
): Promise<{
  routes: Map<string, HostRoute>
  connectionCalls: { value: number }
  base: string
  close: () => Promise<void>
}> {
  const routes = new Map<string, HostRoute>()
  const connectionCalls = { value: 0 }
  const reject = connection?.requestRejection
  const admit = connection?.admit
  const wrapped: HostConnection | undefined =
    connection === undefined
      ? undefined
      : {
          ...(reject === undefined
            ? {}
            : {
                requestRejection: (request: IncomingMessage) => {
                  connectionCalls.value += 1
                  return reject.call(connection, request)
                },
              }),
          ...(admit === undefined
            ? {}
            : {
                admit: (request: IncomingMessage) => {
                  connectionCalls.value += 1
                  return admit.call(connection, request)
                },
              }),
        }
  const context = {
    effect: (callback: () => unknown) => {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : inert
    },
    webServer: {
      register: (route: HostRoute) => {
        routes.set(route.path, route)
        return () => {
          routes.delete(route.path)
        }
      },
    },
    get: (name: string) => (name === 'connection' ? wrapped : undefined),
  }
  const dispose = applyHost(context)
  const owner = { principal: 'owner' }
  const server = createServer((request, response) => {
    void (async () => {
      const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      const route = routes.get(path)
      if (route === undefined) {
        response.writeHead(404)
        response.end()
        return
      }
      if (profileId === '0.3') {
        if (route.auth === 'required' && request.headers.authorization !== 'Bearer owner') {
          response.writeHead(401)
          response.end('unauthorized')
          return
        }
        await route.handler(request, response, owner)
        return
      }
      await route.handler(request, response)
    })().catch((error: unknown) => {
      if (!response.headersSent) response.writeHead(500)
      response.end(error instanceof Error ? error.message : 'error')
    })
  })
  await new Promise<void>((resolveListener, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListener())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Host did not bind a port')
  return {
    routes,
    connectionCalls,
    base: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error ? reject(error) : resolveClose()))
      })
      if (typeof dispose === 'function') dispose()
    },
  }
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2))
  if (options === null) return
  const root = options.dshRoot
  if (!existsSync(root) || !statSync(root).isDirectory())
    fail(`DSH installation not found at ${root}; pass --dsh-root <path> or set DSH_ROOT`)
  if (!existsSync(join(root, REGISTRY_CLIENT))) fail(`context-menu registry not found at ${root}`)
  if (!existsSync(join(root, SIDEBAR_CLIENT))) fail(`right-Sidebar registry not found at ${root}`)
  if (!existsSync(PLUGIN_CLIENT)) fail('plugin artifact not found; run pnpm build')
  if (!existsSync(HOST_CLIENT)) fail('Host artifact not found; run pnpm build')

  let profile: ContractProfile
  if (options.profile !== undefined) {
    try {
      profile = resolveContractProfile(options.profile)
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  } else {
    const inferred = inferProfile(root)
    if (inferred === undefined) {
      fail(
        `installed DSH registries at ${root} do not match a supported contract profile (${CONTRACT_PROFILE_IDS.join(', ')}); pass --profile <id>`,
      )
    }
    profile = inferred
    console.log(`verify-contract: inferred profile ${profile.id} from ${root}`)
  }
  try {
    requireInstalledVersion(root, REGISTRY_PACKAGE, profile.dshVersion, profile)
    requireInstalledVersion(root, SIDEBAR_PACKAGE, profile.dshVersion, profile)
    requireInstalledVersion(root, 'react', profile.reactVersion, profile)
    requireInstalledVersion(root, 'react-dom', profile.reactDomVersion, profile)
    requireInstalledVersion(root, 'zod', profile.zodVersion, profile)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }

  let react: ReactRuntime
  let reactDom: unknown
  let reactDomServer: ReactDomServer
  let jsxRuntime: ReactJsxRuntime
  let zod: unknown
  try {
    const fromRoot = createRequire(join(root, 'package.json'))
    react = fromRoot('react') as ReactRuntime
    reactDom = fromRoot('react-dom')
    reactDomServer = fromRoot('react-dom/server') as ReactDomServer
    jsxRuntime = fromRoot('react/jsx-runtime') as ReactJsxRuntime
    zod = fromRoot('zod')
  } catch (error) {
    fail(
      `could not load React/ReactDOM/Zod from ${root}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (react.version !== profile.reactVersion) {
    fail(
      `react loaded as ${react.version} from ${root}, but profile ${profile.id} pins ${profile.reactVersion}`,
    )
  }
  console.log(
    `verify-contract: profile ${profile.id} — DSH ${profile.dshVersion}, React ${react.version}; root ${root}`,
  )

  const locale = createLocale()
  const stubs = shellStubs()
  const dockkit = shellModuleStub()
  const dependencies = {
    react,
    'react/jsx-runtime': jsxRuntime,
    'react-dom': reactDom,
    '@deepseek-ai/dsh-client-store': stubs.store,
    '@deepseek-ai/dsh-client-ui-primitives': stubs.primitives,
    '@deepseek-ai/dsh-client-ui-primitives/client': stubs.primitives,
    '@deepseek-ai/dsh-client-ui-dockkit': dockkit,
    '@deepseek-ai/dsh-client-ui-dockkit/client': dockkit,
    zod,
  }
  const contextMenus = createRegistry(root, dependencies, locale)
  const tabTypes = createTabRegistry(root, dependencies, locale)
  const pluginContext = createPluginContext(contextMenus, locale, tabTypes)

  const failures: string[] = []
  const applyLog = captureConsole(() => {
    loadArtifact(PLUGIN_CLIENT, (specifier) => {
      if (specifier === 'react') return react
      if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return stubs.primitives
      throw new Error(`undeclared plugin external: ${specifier}`)
    }).apply(pluginContext)
  })
  console.log(`verify-contract: ${REGISTRY_PACKAGE} — ${join(root, REGISTRY_CLIENT)}`)
  console.log(`  React: ${react.version} from ${root}`)
  let total = 0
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

  const t = locale.bind(NS)
  const logs: ConsoleLog = { warnings: [], errors: [] }
  logs.warnings.push(...applyLog.warnings)
  logs.errors.push(...applyLog.errors)
  if (failures.length === 0) {
    // Render the real slot components with the profile's real React/ReactDOM.
    const gitBodyKey = `sidebar.right.pane.tab:${GIT_TAB_ID}`
    const diffBodyKey = `sidebar.right.pane.tab:${DIFF_TAB_ID}`
    const gitTitleKey = `sidebar.right.pane.tab.title:${GIT_TAB_ID}`
    const diffTitleKey = `sidebar.right.pane.tab.title:${DIFF_TAB_ID}`
    const gitTab = tabInfo('Source Control')
    const diffTab = tabInfo('Diff', { path: 'src/client/menu/actions.ts', shortOid: '7cac4e6' })
    const gitMarkup = renderComponent(
      react,
      reactDomServer,
      pluginContext.slotComponents.get(gitTitleKey),
      { t, useTabInfo: () => gitTab },
      'Git tab title',
      failures,
      logs,
    )
    if (gitMarkup !== '' && !gitMarkup.includes(t('title')))
      failures.push(`Git tab title did not render its localized title: ${gitMarkup}`)
    const diffMarkup = renderComponent(
      react,
      reactDomServer,
      pluginContext.slotComponents.get(diffTitleKey),
      { t, useTabInfo: () => diffTab },
      'Diff tab title',
      failures,
      logs,
    )
    if (
      diffMarkup !== '' &&
      (!diffMarkup.includes('actions.ts') || !diffMarkup.includes('7cac4e6'))
    )
      failures.push(`Diff tab title did not render the file name and short oid: ${diffMarkup}`)
    const gitInjected = pluginContext.slotInjections.get(gitBodyKey)?.() ?? {}
    const gitBodyMarkup = renderComponent(
      react,
      reactDomServer,
      pluginContext.slotComponents.get(gitBodyKey),
      { sessionId: 'session-verify', t, useTabInfo: () => gitTab, ...gitInjected },
      'right Sidebar Git pane body',
      failures,
      logs,
    )
    if (gitBodyMarkup !== '' && !gitBodyMarkup.includes('data-dsh-git-sidepanel'))
      failures.push('the Git pane body did not render its panel root')
    const diffInjected = pluginContext.slotInjections.get(diffBodyKey)?.() ?? {}
    const diffBodyMarkup = renderComponent(
      react,
      reactDomServer,
      pluginContext.slotComponents.get(diffBodyKey),
      { sessionId: 'session-verify', t, useTabInfo: () => diffTab, ...diffInjected },
      'right Sidebar Diff pane body',
      failures,
      logs,
    )
    if (diffBodyMarkup === '') failures.push('the Diff pane body rendered no markup')
    console.log('slot rendering: Git/Diff titles and pane bodies rendered with real React/ReactDOM')
  }

  const rowConfig = pluginContext.slotInjections.get(`plugins.row.config:${ROW_CONFIG_KEY}`)
  const settingsInjection = rowConfig?.()
  if (settingsInjection === undefined) {
    failures.push(
      `the AI commit settings page is not registered at plugins.row.config:${ROW_CONFIG_KEY}`,
    )
  } else if (settingsInjection.settingsForm !== pluginContext.settingsForm) {
    failures.push("the settings page did not receive its loader row's configuration form")
  } else {
    const settingsMarkup = renderComponent(
      react,
      reactDomServer,
      pluginContext.slotComponents.get(`plugins.row.config:${ROW_CONFIG_KEY}`),
      { t, view: 'page', settingsForm: settingsInjection.settingsForm },
      'AI commit settings page',
      failures,
      logs,
    )
    if (settingsMarkup !== '' && !settingsMarkup.includes(t('settings.title')))
      failures.push('the settings page did not render its form title')
    if (settingsMarkup !== '' && !settingsMarkup.includes('<textarea'))
      failures.push('the settings page did not render its editable form')
  }
  for (const message of logs.warnings) {
    if (message.startsWith('[git-sidepanel]')) {
      failures.push(`the bundle warned while registering or rendering: ${message}`)
    }
  }
  const unexpectedRenderErrors = logs.errors.filter(
    (message) => !message.includes('useLayoutEffect does nothing on the server'),
  )
  if (unexpectedRenderErrors.length > 0) {
    failures.push(
      `console.error during registration/rendering: ${unexpectedRenderErrors.join(' | ')}`,
    )
  }
  console.log(
    `settings page: plugins.row.config:${ROW_CONFIG_KEY} ${
      settingsInjection === undefined ? 'missing' : 'registered with its row form'
    }; ${logs.warnings.length} warning(s)`,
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

  // The native Toast path: provide a host Toast component through the declared
  // host-primitive entry and render the registered overlay with real React.
  const nativeLocale = createLocale()
  const hostToast = (props: Record<string, unknown>) =>
    react.createElement(
      'div',
      { 'data-host-toast': typeof props.tone === 'string' ? props.tone : 'error' },
      props.text,
    )
  const nativeStubs = shellStubs(hostToast)
  const nativeMenus = {
    register: () => inert,
    notify: inert,
    active: () => [],
    resolve: () => ({
      ready: Promise.resolve(),
      source: { getSnapshot: () => [] },
      dispose: inert,
    }),
  }
  const nativeTabs = {
    register: () => inert,
    guide: () => [],
  }
  const nativeContext = createPluginContext(
    nativeMenus as unknown as ContextMenus,
    nativeLocale,
    nativeTabs as unknown as TabTypeRegistry,
  )
  const nativeApplyLog = captureConsole(() => {
    loadArtifact(PLUGIN_CLIENT, (specifier) => {
      if (specifier === 'react') return react
      if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return nativeStubs.primitives
      throw new Error(`undeclared plugin external: ${specifier}`)
    }).apply(nativeContext)
  })
  logs.warnings.push(...nativeApplyLog.warnings)
  logs.errors.push(...nativeApplyLog.errors)
  const toastInjection = nativeContext.slotInjections.get('shell.overlay:git-sidepanel.toast')?.()
  if (toastInjection === undefined) {
    failures.push('the native Toast overlay was not registered when the host provides a Toast')
  } else if (typeof toastInjection.store?.push !== 'function') {
    failures.push('the native Toast overlay did not receive its single-notice store')
  } else {
    toastInjection.store.push({ text: 'Commit completed', success: true })
    const toastMarkup = renderComponent(
      react,
      reactDomServer,
      nativeContext.slotComponents.get('shell.overlay:git-sidepanel.toast'),
      { store: toastInjection.store },
      'native Toast overlay',
      failures,
      logs,
    )
    if (
      toastMarkup !== '' &&
      (!toastMarkup.includes('data-host-toast="success"') ||
        !toastMarkup.includes('Commit completed'))
    ) {
      failures.push(`native Toast overlay did not render the host Toast payload: ${toastMarkup}`)
    }
  }
  for (const message of logs.warnings) {
    if (message.startsWith('[git-sidepanel]')) {
      const already = failures.includes(
        `the bundle warned while registering or rendering: ${message}`,
      )
      if (!already) failures.push(`the bundle warned while registering or rendering: ${message}`)
    }
  }
  const nativeRenderErrors = logs.errors.filter(
    (message) =>
      !message.includes('useLayoutEffect does nothing on the server') &&
      !unexpectedRenderErrors.includes(message),
  )
  if (nativeRenderErrors.length > 0) {
    failures.push(`console.error during native Toast rendering: ${nativeRenderErrors.join(' | ')}`)
  }

  // Host admission contract: both built routes declare auth: required, a 0.2.2
  // Host dispatches with no Peer and asks Connection, while a 0.3 Host admits
  // an owner Peer before the handler and the handler never asks Connection again.
  const hostEntry = (await import(pathToFileURL(HOST_CLIENT).href)) as {
    inject?: unknown
    apply?: unknown
  }
  if (typeof hostEntry.apply !== 'function') {
    failures.push('the built Host entry does not export apply')
  } else {
    const applyHost = hostEntry.apply as (context: unknown) => unknown
    if (!Array.isArray(hostEntry.inject) || !hostEntry.inject.includes('webServer')) {
      failures.push('the built Host entry does not inject webServer')
    }
    const hostHeaders = { 'x-dsh-git-sidepanel': '1' }
    if (profile.id === '0.2.2') {
      const rejectionHost = await startHost(applyHost, profile.id, {
        requestRejection(request) {
          return request.headers.authorization === 'Bearer owner' ? undefined : 401
        },
      })
      try {
        for (const path of ['/api/dsh-git-sidepanel/health', '/api/dsh-git-sidepanel/rpc']) {
          const route = rejectionHost.routes.get(path)
          if (route === undefined) {
            failures.push(`the built Host entry did not register ${path}`)
          } else if (route.auth !== 'required') {
            failures.push(`${path} did not declare auth: required for the 0.3 line`)
          }
        }
        const refused = await fetch(`${rejectionHost.base}/api/dsh-git-sidepanel/health`, {
          headers: hostHeaders,
        })
        if (refused.status !== 401)
          failures.push(`a 0.2.2 Connection refusal answered ${refused.status}, not 401`)
        const rpcRefused = await fetch(`${rejectionHost.base}/api/dsh-git-sidepanel/rpc`, {
          method: 'POST',
          headers: hostHeaders,
          body: 'not-json',
        })
        if (rpcRefused.status !== 401)
          failures.push(
            `a 0.2.2 Connection refusal did not precede RPC body parsing (${rpcRefused.status})`,
          )
        const admitted = await fetch(`${rejectionHost.base}/api/dsh-git-sidepanel/health`, {
          headers: { ...hostHeaders, authorization: 'Bearer owner' },
        })
        if (admitted.status !== 200)
          failures.push(`a 0.2.2 admitted request answered ${admitted.status}, not 200`)
        if (rejectionHost.connectionCalls.value < 3)
          failures.push('the 0.2.2 Host Connection admission fallback was not consulted')
        console.log(
          `Host admission (0.2.2): no-Peer dispatch consulted Connection ${rejectionHost.connectionCalls.value} time(s); 401 before body read; admitted request answered 200`,
        )
      } finally {
        await rejectionHost.close()
      }

      const admitHost = await startHost(applyHost, profile.id, {
        admit(request) {
          return request.headers.authorization === 'Bearer owner'
            ? { peer: {} }
            : { rejection: 403 }
        },
      })
      try {
        const refused = await fetch(`${admitHost.base}/api/dsh-git-sidepanel/health`, {
          headers: hostHeaders,
        })
        if (refused.status !== 403)
          failures.push(`a 0.2.2 admit-only refusal answered ${refused.status}, not 403`)
        const admitted = await fetch(`${admitHost.base}/api/dsh-git-sidepanel/health`, {
          headers: { ...hostHeaders, authorization: 'Bearer owner' },
        })
        if (admitted.status !== 200)
          failures.push(`a 0.2.2 admit-only accepted request answered ${admitted.status}, not 200`)
      } finally {
        await admitHost.close()
      }

      const fenceHost = await startHost(applyHost, profile.id, undefined)
      try {
        const response = await fetch(`${fenceHost.base}/api/dsh-git-sidepanel/health`, {
          headers: hostHeaders,
        })
        if (response.status !== 200)
          failures.push(`a 0.2.2 Host without Connection answered ${response.status}, not 200`)
      } finally {
        await fenceHost.close()
      }
    } else {
      let connectionCalls = 0
      const peerHost = await startHost(applyHost, profile.id, {
        requestRejection() {
          connectionCalls += 1
          return 401
        },
        admit() {
          connectionCalls += 1
          return { rejection: 401 }
        },
      })
      try {
        for (const path of ['/api/dsh-git-sidepanel/health', '/api/dsh-git-sidepanel/rpc']) {
          const route = peerHost.routes.get(path)
          if (route === undefined) {
            failures.push(`the built Host entry did not register ${path}`)
          } else if (route.auth !== 'required') {
            failures.push(`${path} did not declare auth: required for the 0.3 line`)
          }
        }
        const admitted = await fetch(`${peerHost.base}/api/dsh-git-sidepanel/health`, {
          headers: { ...hostHeaders, authorization: 'Bearer owner' },
        })
        if (admitted.status !== 200)
          failures.push(`a 0.3 owner-Peer request answered ${admitted.status}, not 200`)
        const untrusted = await fetch(`${peerHost.base}/api/dsh-git-sidepanel/health`, {
          headers: { authorization: 'Bearer owner' },
        })
        if (untrusted.status !== 403)
          failures.push(`the 0.3 local trust fence answered ${untrusted.status}, not 403`)
        if (connectionCalls !== 0)
          failures.push(`a 0.3 owner-Peer request consulted Connection ${connectionCalls} time(s)`)
        console.log(
          'Host admission (0.3): both routes declare auth: required; owner Peer admitted by the Host; Connection was not consulted again',
        )
      } finally {
        await peerHost.close()
      }
    }
  }

  if (failures.length) fail(failures.join('\n'))
  console.log(
    `verify-contract: OK — profile ${profile.id}; 5 targets, ${total} commands, ${registered.length} right-Sidebar tab types, real React ${react.version} slot rendering, the settings page, shared and native Toast feedback, and both Host admission shapes`,
  )
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)))
