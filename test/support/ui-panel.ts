/**
 * Shared harness for the rendered-UI tests.
 *
 * `loadUiPanel` evaluates the built bundle once per test process, `mountGit`
 * mounts the real panel component with ReactDOM into a real jsdom document,
 * and the helpers below read the rendered DOM through `TestElement` wrappers
 * without reaching into component internals. Every harness and bundle lifetime
 * is registered so a failing assertion still restores the timer, fetch and DOM
 * globals.
 */

import assert from 'node:assert/strict'
import { act, type ComponentType, createElement, type ReactElement } from 'react'
import type { ToastStore } from '../../src/client/toast/notify.ts'
import type { ConfigFormsService } from '../../src/client/types/dsh.ts'
import type {
  AiCommitModelsResult,
  AiCommitSettings,
  BranchesResult,
  CommitDetails,
  GraphReferences,
  HistoryResult,
  OutputChannel,
  OutputResult,
  RemotesResult,
  RepositoriesResult,
  RepositoryEntry,
  RepositorySyncAction,
  StashesResult,
  StatusResult,
  TagsResult,
  WatchState,
} from '../../src/shared/git.ts'
import { focusedDomElement } from './dom-element.ts'
import {
  createConfigForm,
  createFakeContext,
  type FakeConfigForm,
  loadClientBundle,
  translate,
} from './fake-ctx.ts'
import { createMenuMock } from './fake-menu.ts'
import {
  BRANCHES,
  COMMIT_DETAILS,
  COMMIT_OUTPUT,
  HISTORY,
  OUTPUT,
  PLUGIN_OUTPUT,
  REMOTES,
  REPOSITORIES,
  STASHES,
  STATUS,
  TAGS,
} from './fixtures.ts'
import { createHarness as createHarnessRuntime } from './react-harness.ts'
import type {
  CapturedTarget,
  ClientRegistration,
  ContextMenuContribution,
  ContextMenusService,
  FetchResponseLike,
  MenuMock,
  MenuNotification,
  OpenedTab,
  RpcRequestRecord,
  SlotRegistration,
  TestComponent,
  TestContextMenusService,
  TestElement,
  TestHarness,
  TestMenuActionView,
  TestNode,
  TestProps,
} from './types.ts'

let loader: Promise<void> | undefined

/** The tab fixture the mounted panel reads through `useTabInfo`. */
export interface UiTab {
  id: string
  title: string
  visible: boolean
  signal: AbortSignal
  actions: {
    openTab(kind: string, options: { params: Record<string, unknown> }): void
    openResource(): void
    close(): void
    bindCommands(): () => void
  }
  navigation: { address?: string; params?: Record<string, unknown>; revision: number }
}

/** One tab-info hook stand-in. */
export type UiTabInfo = () => TestProps

/** Mount options a test may override. */
export interface MountOptions {
  status?: StatusResult
  history?: HistoryResult
  /** `history` answers in call order; the last page repeats once exhausted. */
  historyPages?: HistoryResult[]
  /** Zero-based `history` request indexes that answer with a failure. */
  failHistoryPages?: number[]
  /** Deferred fences awaited before the matching zero-based `history` call answers. */
  historyGates?: (Promise<void> | undefined)[]
  branches?: BranchesResult
  /** Branch answers by Host-assigned repository identity; falls back to `branches`. */
  branchesByRepo?: Readonly<Record<string, BranchesResult>>
  commitDetails?: CommitDetails
  /** Message the fake Host returns for `generate-commit-message`. */
  commitMessage?: string
  /** Default `remotes` response; the fixture carries one `origin`. */
  remotes?: RemotesResult
  /** Default `tags` response; the fixture carries one tag. */
  tags?: TagsResult
  /** Default `stashes` response; the fixture carries one stash. */
  stashes?: StashesResult
  /** Default `output` answer; the fake Host pages it by the request cursor. */
  output?: OutputResult
  /** Default `output` answer for the AI commit channel. */
  commitOutput?: OutputResult
  /** Default `output` answer for the plugin channel. */
  pluginOutput?: OutputResult
  /** `remotes` responses in call order; the last repeats. */
  remotesPages?: RemotesResult[]
  /** Zero-based `remotes` request indexes that answer with a failure. */
  failRemotesPages?: number[]
  /** Deferred fences awaited before the matching zero-based `remotes` call answers. */
  remotesGates?: (Promise<void> | undefined)[]
  /** Current `watch` counters; defaults to a watching repository with zero counters. */
  watchState?: () => WatchState
  /** Deferred fences awaited before the matching zero-based `watch` call answers. */
  watchGates?: (Promise<void> | undefined)[]
  /** `references` responses in call order; the last repeats. */
  referencePages?: GraphReferences[]
  failOp?: string
  /** Failure code `failOp` answers with; defaults to a Git command failure. */
  failCode?: string
  /** Failure message `failOp` answers with; defaults to `git said no`. */
  failMessage?: string
  /** Pause one operation before responding so busy controls can be exercised. */
  pending?: { op: string; until: Promise<void> }
  /** Zero-based `commit-details` request indexes that answer with a failure. */
  failCommitDetailsPages?: number[]
  /** Deferred fences awaited before the matching zero-based `commit-details` call answers. */
  commitDetailsGates?: (Promise<void> | undefined)[]
  /** `status` answers in call order; the last repeats once exhausted. */
  statusPages?: StatusResult[]
  /** `repositories` responses in call order; the last repeats once exhausted. */
  repositoryPages?: RepositoriesResult[]
  /** Default `repositories` response; the fixture carries the Session directory's repository. */
  repositories?: RepositoriesResult
  /** Adaptive sync actions the fake Host reports for each repository identity. */
  syncActions?: Readonly<Record<string, RepositorySyncAction>>
  /** Upstream divergence the fake Host reports beside those actions. */
  syncCounts?: Readonly<Record<string, { readonly ahead: number; readonly behind: number }>>
  /** Zero-based `repositories` request indexes that answer with a failure. */
  failRepositoryPages?: number[]
  /** Deferred fences awaited before the matching zero-based `repositories` call answers. */
  repositoryGates?: (Promise<void> | undefined)[]
  /** Zero-based `status` request indexes that answer with a failure. */
  failStatusPages?: number[]
  /** Deferred fences awaited before the matching zero-based `status` call answers. */
  statusGates?: (Promise<void> | undefined)[]
  /** Locale override for long translated copy and action labels. */
  t?: typeof translate
  diff?: boolean
  /** Provide the host's context-menu trigger hook; false removes only the trigger. */
  menus?: boolean
  /** Provide the optional shared notification/menu service to `ctx.inject`. */
  menuService?: boolean
  /** Module-table entries beside React the bundle may request. */
  hostModules?: Record<string, unknown>
  tabInfo?: UiTabInfo
  /** Browser storage the page exposes; defaults to a fresh in-memory one per mount. */
  storage?: Storage
  /** Configuration form the settings-domain stand-in hands out; defaults to a fresh one per mount. */
  preferenceForm?: FakeConfigForm
  /** Provide the optional settings-domain service; false removes it. */
  configForms?: boolean
}

/** Components loaded from one bundle registration. */
export interface LoadedComponents {
  git: TestComponent
  diff: TestComponent
  gitTitle: TestComponent
  diffTitle: TestComponent
  contextMenus: TestContextMenusService
  contributions: ContextMenuContribution[]
  /** Toasts the bundle delivered through the host service. */
  notifications: MenuNotification[]
  /** Slot registrations, including the inject faces the host merges into props. */
  slots: SlotRegistration[]
  /** The AI commit settings page of the bundle's row, when the settings domain is available. */
  settings?: TestComponent
  /** Dispose every effect the bundle registered, as unloading the plugin would. */
  dispose(): void
}

/** One mounted panel plus its recorders. */
export interface MountedGit {
  harness: TestHarness
  calls: RpcRequestRecord[]
  /** AbortSignal passed with each recorded call, in call order. */
  signals: AbortSignal[]
  openedTabs: OpenedTab[]
  components: LoadedComponents
  useTabInfo: UiTabInfo
  menu: MenuMock
  /** The profile configuration form the panel's view and order choices travel through. */
  form: FakeConfigForm
}

let registration: ClientRegistration

/** Props of the test root that mounts the panel beside a native Toast host. */
interface MountedGitRootProps {
  readonly panel: ComponentType<TestProps>
  readonly panelProps: TestProps
  readonly toast: ComponentType<TestProps>
  readonly toastProps: TestProps
}

/** Render the panel and its frame-wide native Toast host as siblings. */
function MountedGitRoot(props: MountedGitRootProps): ReactElement {
  return createElement(
    'div',
    { 'data-test-root': '' },
    createElement(props.panel, props.panelProps),
    createElement(props.toast, props.toastProps),
  )
}

/**
 * Lifetimes created by the running test. A failing assertion skips the
 * `dispose()` call at the end of a test body, so everything created here is
 * disposed in reverse at the end of the test as a safety net. Explicit
 * disposal stays valid: both the harness and the bundle lifetime are
 * idempotent.
 */
const lifetimes: Array<() => void | Promise<void>> = []

/** Dispatch one outside pointerdown on the real document body. */
export function dispatchDocumentPointerdown(target: unknown): void {
  const doc = globalThis.document
  const element =
    target instanceof Element
      ? target
      : typeof target === 'object' &&
          target !== null &&
          'domNode' in target &&
          (target as { domNode?: unknown }).domNode instanceof Element
        ? (target as { domNode: Element }).domNode
        : doc.body
  const event = new PointerEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    clientX: 0,
    clientY: 0,
  })
  if (element === null) return
  act(() => {
    element.dispatchEvent(event)
  })
}

/** Register one lifetime for the test's final cleanup. */
export function trackLifetime(dispose: () => void | Promise<void>): void {
  lifetimes.push(dispose)
}

/** One in-memory `Storage` stand-in, so a test never touches a real browser store. */
export interface MemoryStorage extends Storage {
  /** Current key to value map, for assertions. */
  readonly entries: ReadonlyMap<string, string>
}

/**
 * Build the storage a mounted page exposes.
 * @returns an empty storage that keeps its values in memory.
 */
export function createMemoryStorage(): MemoryStorage {
  const values = new Map<string, string>()
  return {
    get entries(): ReadonlyMap<string, string> {
      return values
    },
    get length(): number {
      return values.size
    },
    clear(): void {
      values.clear()
    },
    getItem(key: string): string | null {
      return values.get(key) ?? null
    },
    key(index: number): string | null {
      return [...values.keys()][index] ?? null
    },
    removeItem(key: string): void {
      values.delete(key)
    },
    setItem(key: string, value: string): void {
      values.set(key, value)
    },
  }
}

/**
 * Expose one storage as the page's `localStorage`, as a browser does.
 * @param storage - storage the mounted panel reads and writes.
 * @returns the cleanup that puts the previous global back.
 */
export function installStorage(storage: Storage): () => void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
  return () => {
    // A harness disposed first already restored its enclosing environment's
    // storage; never write this mount's previous storage over that one.
    if (Object.getOwnPropertyDescriptor(globalThis, 'localStorage')?.value !== storage) return
    if (previous === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
    else Object.defineProperty(globalThis, 'localStorage', previous)
  }
}

/** Create one real ReactDOM harness and register its disposal as a fallback. */
export function createHarness(options: Parameters<typeof createHarnessRuntime>[0]): TestHarness {
  const harness = createHarnessRuntime(options)
  trackLifetime(() => harness.dispose())
  return harness
}

/**
 * Build one harness, load the bundle components against it, and mount a panel.
 * @param options - mount options.
 * @returns mounted test context.
 */
export async function mountGit(options: MountOptions = {}): Promise<MountedGit> {
  const form = options.preferenceForm ?? createConfigForm()
  const calls: RpcRequestRecord[] = []
  const signals: AbortSignal[] = []
  const statusPages = options.statusPages ?? [options.status ?? STATUS]
  const failedStatusPages = new Set(options.failStatusPages ?? [])
  const responses: Record<string, unknown> = {
    history: options.history ?? HISTORY,
    branches: options.branches ?? BRANCHES,
    tags: options.tags ?? TAGS,
    stashes: options.stashes ?? STASHES,
    'commit-details': options.commitDetails ?? COMMIT_DETAILS,
    'generate-commit-message': { message: options.commitMessage ?? '修复: 由 AI 生成提交信息' },
  }
  let liveRepositories: RepositoriesResult = {
    ...(options.repositories ?? REPOSITORIES),
    repositories: [...(options.repositories ?? REPOSITORIES).repositories],
  }
  const repositoryPages = options.repositoryPages ?? [liveRepositories]
  const failedRepositoryPages = new Set(options.failRepositoryPages ?? [])
  let repositoryPage = 0
  let statusPage = 0
  let watchPage = 0
  let commitDetailsPage = 0
  const failedCommitDetailsPages = new Set(options.failCommitDetailsPages ?? [])
  const historyPages = options.historyPages ?? [options.history ?? HISTORY]
  const failedHistoryPages = new Set(options.failHistoryPages ?? [])
  const referencePages = options.referencePages ?? [(options.history ?? HISTORY).references]
  let historyPage = 0
  let referencePage = 0
  let remotesPage = 0
  const failedRemotesPages = new Set(options.failRemotesPages ?? [])
  const remotesPages = options.remotesPages ?? [options.remotes ?? REMOTES]
  // A caller-provided result stays addressable, so a test can append an entry
  // between polls; the shared default is copied to keep mounts isolated.
  const outputByChannel: Record<OutputChannel, OutputResult> = {
    git:
      options.output === undefined ? { ...OUTPUT, entries: [...OUTPUT.entries] } : options.output,
    commit:
      options.commitOutput === undefined
        ? { ...COMMIT_OUTPUT, entries: [...COMMIT_OUTPUT.entries] }
        : options.commitOutput,
    plugin:
      options.pluginOutput === undefined
        ? { ...PLUGIN_OUTPUT, entries: [...PLUGIN_OUTPUT.entries] }
        : options.pluginOutput,
  }
  const harness = createHarness({
    fetch: async (
      _url: string,
      init: { body: string; signal?: AbortSignal },
    ): Promise<FetchResponseLike> => {
      const request = JSON.parse(init.body) as RpcRequestRecord
      calls.push(request)
      signals.push(init.signal ?? new AbortController().signal)
      if (request.op === options.pending?.op) await options.pending.until
      if (request.op === 'repositories') {
        const index = repositoryPage
        repositoryPage += 1
        const gate = options.repositoryGates?.[index]
        if (gate !== undefined) await gate
        if (failedRepositoryPages.has(index) || options.failOp === 'repositories') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        const page =
          options.repositoryPages === undefined
            ? liveRepositories
            : repositoryPages[Math.min(index, repositoryPages.length - 1)]
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, value: page }),
        }
      }
      if (request.op === 'repository-sync-states') {
        const repoIds = Array.isArray(request.repoIds) ? request.repoIds : []
        const countsOf = (repoId: string) => options.syncCounts?.[repoId]
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              actions: repoIds.map((repoId) => {
                const id = repoId as string
                const counts = countsOf(id)
                return {
                  repoId,
                  action: options.syncActions?.[id] ?? 'none',
                  ahead: counts?.ahead ?? 0,
                  behind: counts?.behind ?? 0,
                }
              }),
            },
          }),
        }
      }
      if (request.op === 'init') {
        if (options.failOp === 'init') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        const repoId = 'repo-new'
        const root = liveRepositories.sessionDirectory
        const name =
          root
            .split('/')
            .filter((part) => part !== '')
            .at(-1) ?? 'repo'
        const entry: RepositoryEntry = {
          repoId,
          name,
          root,
          relativePath: '',
          containsSession: true,
          kind: 'repository',
        }
        liveRepositories = {
          ...liveRepositories,
          repositories: [
            ...liveRepositories.repositories.filter((candidate) => !candidate.containsSession),
            entry,
          ],
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: { ok: true, branch: request.branch, repoId },
          }),
        }
      }
      if (request.op === 'clone') {
        if (options.failOp === 'clone') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        const relativePath = typeof request.path === 'string' ? request.path : 'clone'
        const repoId = 'repo-cloned'
        const base = liveRepositories.sessionDirectory.replace(/\/$/, '')
        const entry: RepositoryEntry = {
          repoId,
          name:
            relativePath
              .split('/')
              .filter((part) => part !== '')
              .at(-1) ?? relativePath,
          root: `${base}/${relativePath}`,
          relativePath,
          containsSession: false,
          kind: 'repository',
        }
        liveRepositories = {
          ...liveRepositories,
          repositories: [...liveRepositories.repositories, entry],
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: { ok: true, path: relativePath, repoId },
          }),
        }
      }
      if (request.op === 'status') {
        const index = statusPage
        statusPage += 1
        const gate = options.statusGates?.[index]
        if (gate !== undefined) await gate
        if (failedStatusPages.has(index) || options.failOp === 'status') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: statusPages[Math.min(index, statusPages.length - 1)],
          }),
        }
      }
      if (request.op === 'watch') {
        const index = watchPage
        watchPage += 1
        const gate = options.watchGates?.[index]
        if (gate !== undefined) await gate
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: options.watchState?.() ?? { watching: true, worktree: 0, references: 0 },
          }),
        }
      }
      if (request.op === 'references') {
        const index = referencePage
        referencePage += 1
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: referencePages[Math.min(index, referencePages.length - 1)],
          }),
        }
      }
      if (request.op === 'remotes') {
        const index = remotesPage
        remotesPage += 1
        const gate = options.remotesGates?.[index]
        if (gate !== undefined) await gate
        if (failedRemotesPages.has(index) || options.failOp === 'remotes') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: remotesPages[Math.min(index, remotesPages.length - 1)],
          }),
        }
      }
      if (request.op === 'unwatch') {
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { ok: true } }) }
      }
      if (request.op === 'output') {
        const channel: OutputChannel =
          request.channel === 'commit' ? 'commit' : request.channel === 'plugin' ? 'plugin' : 'git'
        const output = outputByChannel[channel]
        const since = typeof request.since === 'number' ? request.since : 0
        const entries = output.entries.filter((entry) => entry.seq > since).slice(0, 500)
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              entries,
              cursor: entries.at(-1)?.seq ?? since,
              truncated: output.truncated,
            },
          }),
        }
      }
      if (request.op === 'clear-output') {
        const channel: OutputChannel =
          request.channel === 'commit' ? 'commit' : request.channel === 'plugin' ? 'plugin' : 'git'
        outputByChannel[channel] = { ...outputByChannel[channel], entries: [] }
        return { ok: true, status: 200, json: async () => ({ ok: true, value: { ok: true } }) }
      }
      if (request.op === 'history') {
        const index = historyPage
        historyPage += 1
        const gate = options.historyGates?.[index]
        if (gate !== undefined) await gate
        if (failedHistoryPages.has(index)) {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: historyPages[Math.min(index, historyPages.length - 1)],
          }),
        }
      }
      if (request.op === 'commit-details') {
        const index = commitDetailsPage
        commitDetailsPage += 1
        const gate = options.commitDetailsGates?.[index]
        if (gate !== undefined) await gate
        if (failedCommitDetailsPages.has(index) || options.failOp === 'commit-details') {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: {
                code: options.failCode ?? 'git-command-failed',
                message: options.failMessage ?? 'git said no',
              },
            }),
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, value: responses['commit-details'] }),
        }
      }
      if (options.failOp !== undefined && request.op === options.failOp) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            ok: false,
            error: {
              code: options.failCode ?? 'git-command-failed',
              message: options.failMessage ?? 'git said no',
            },
          }),
        }
      }
      const branchValue =
        request.op === 'branches' && typeof request.repoId === 'string'
          ? options.branchesByRepo?.[request.repoId]
          : undefined
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          value: branchValue ?? responses[request.op] ?? { ok: true },
        }),
      }
    },
    component: null,
    props: {},
  })
  // The page always provides a storage; a mount that does not pass one starts
  // empty, so nothing an earlier release remembered leaks between tests. The
  // profile record is the settings form the settings-domain stand-in hands out.
  trackLifetime(installStorage(options.storage ?? createMemoryStorage()))
  const openedTabs: OpenedTab[] = []
  const tab: UiTab = {
    id: 'tab-1',
    title: 'Source control',
    visible: true,
    signal: new AbortController().signal,
    actions: {
      openTab: (kind, openOptions) => {
        openedTabs.push({ kind, options: openOptions })
      },
      openResource: () => {},
      close: () => {},
      bindCommands: () => () => {},
    },
    navigation: { address: 'sidebar://git', params: {}, revision: 0 },
  }
  // The panel calls this like a hook, but it is a plain callback closing over
  // this mount's tab, so it cannot live at module scope.
  // biome-ignore lint/correctness/noComponentHookFactories: a per-mount tab-info callback, not a React hook.
  const useTabInfo: UiTabInfo = () => ({
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: 'pane-1', isFloating: false },
    tab,
  })
  const components = loadComponents(harness, {
    ...(options.menuService === undefined ? {} : { contextMenus: options.menuService }),
    ...(options.hostModules === undefined ? {} : { hostModules: options.hostModules }),
    ...(options.configForms === false ? {} : { configForms: { get: () => form.form } }),
  })
  const component = options.diff === true ? components.diff : components.git
  const menu = createMenuMock()
  const panelProps: TestProps = {
    sessionId: 'session-1',
    t: options.t ?? translate,
    useTabInfo: options.tabInfo ?? useTabInfo,
    useSessions: () => undefined,
    ...(options.menus === false ? {} : { useContextMenu: menu.useContextMenu }),
  }
  const toast = nativeToastHost(components)
  if (toast === undefined) {
    harness.setComponent(component, panelProps)
  } else {
    // The bundle adds a frame-wide Toast host next to the panel. Render both
    // as siblings so the native toast surface is exercised alongside the
    // panel it reports for. The seat types are the loaded components
    // themselves, so mounting keeps one stable type per element.
    const Panel = component as unknown as ComponentType<TestProps>
    const Toast = toast.component as unknown as ComponentType<TestProps>
    const rootComponent = MountedGitRoot as unknown as TestComponent
    harness.setComponent(rootComponent, {
      panel: Panel,
      panelProps,
      toast: Toast,
      toastProps: toast.props,
    })
  }
  await harness.render()
  return { harness, calls, signals, openedTabs, components, useTabInfo, menu, form }
}

/** Read one registered slot component, failing loudly when the seat is empty. */
export function slotComponent(seats: Map<string, TestComponent>, seat: string): TestComponent {
  const component = seats.get(seat)
  assert.ok(component !== undefined, `no slot component registered for ${seat}`)
  return component
}

/** Options of one mounted AI commit settings page. */
export interface MountSettingsOptions {
  /** Configuration form the settings-domain stand-in hands out. */
  form?: FakeConfigForm
  /** Routes the fake Host advertises; defaults to none. */
  models?: AiCommitModelsResult
  /** Whether a prompt preview request fails; evaluated per request. */
  failPrompt?: () => boolean
  /** Fence the route list awaits before it answers. */
  modelsGate?: Promise<void>
  /** Fail the route list request. */
  failModels?: boolean
  /** View the Plugins page asks the entry for. */
  view?: 'page' | 'summary'
  /** Locale binder override, for copy with interpolated values. */
  t?: typeof translate
}

/** One mounted settings page plus its recorders. */
export interface MountedSettings {
  harness: TestHarness
  calls: RpcRequestRecord[]
  form: FakeConfigForm
}

/**
 * Mount the bundle row's AI commit settings page with real ReactDOM and DOM.
 *
 * The fake Host answers the two Session-less operations the page calls: the
 * prompt preview echoes the settings it was sent, and the route list is the
 * one the test supplies.
 * @param options - form, advertised routes and the requested view.
 * @returns the mounted page, its requests and the configuration form.
 */
export async function mountSettings(options: MountSettingsOptions = {}): Promise<MountedSettings> {
  const calls: RpcRequestRecord[] = []
  const form = options.form ?? createConfigForm()
  const harness = createHarness({
    fetch: async (_url: string, init: { body: string }): Promise<FetchResponseLike> => {
      const request = JSON.parse(init.body) as RpcRequestRecord
      calls.push(request)
      if (request.op === 'ai-commit-prompt') {
        if (options.failPrompt?.() === true) {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: { code: 'git-command-failed', message: 'no preview' },
            }),
          }
        }
        const settings = request.settings as AiCommitSettings | undefined
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              system: `system:${settings?.language ?? 'auto'}/${settings?.scope ?? 'all'}/${settings?.instructions ?? ''}`,
              template: 'template:<N>',
              limits: { provider: 200, model: 200, instructions: 2_000 },
            },
          }),
        }
      }
      if (request.op === 'ai-commit-models') {
        if (options.modelsGate !== undefined) await options.modelsGate
        if (options.failModels === true) {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              ok: false,
              error: { code: 'git-command-failed', message: 'no routes' },
            }),
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, value: options.models ?? { providers: [] } }),
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { ok: true } }) }
    },
    component: null,
    props: {},
  })
  const components = loadComponents(harness, { configForms: { get: () => form.form } })
  const component = components.settings
  assert.ok(component !== undefined, 'the AI commit settings page was not registered')
  // The row's page passes a `form` of its own beside the view, as the real page
  // does; the entry reads the form its registration injects under that name's
  // neighbour, so a page that read the owner's prop would fail here.
  harness.setComponent(component, {
    t: options.t ?? translate,
    view: options.view ?? 'page',
    form: { state: form.form.getSnapshot(), mutate: form.form.mutate },
  })
  await harness.render()
  return { harness, calls, form }
}

/**
 * Let the settings page finish what it deferred: the preview waits for a
 * quiet period before it asks the Host, so a test runs the pending timers and
 * settles the answers.
 * @param mounted - the mounted settings page.
 */
export async function settleSettings(mounted: MountedSettings): Promise<void> {
  await mounted.harness.flush()
  mounted.harness.runTimeouts()
  await mounted.harness.flush()
}

/**
 * Load the bundle's slot components, mirroring the host's Slot composition:
 * each registration's inject face is merged into the props its component sees.
 * @param harness - real ReactDOM harness the bundle requires.
 * @param options - optional host-service and module-table availability.
 * @returns components, service recorders and a lifetime disposer.
 */
export function loadComponents(
  harness: TestHarness,
  options: {
    contextMenus?: boolean
    hostModules?: Record<string, unknown>
    configForms?: ConfigFormsService
  } = {},
): LoadedComponents {
  const module = registration.factory((specifier) => {
    if (specifier === 'react') return harness.React
    const hostModule = options.hostModules?.[specifier]
    if (hostModule !== undefined) return hostModule
    throw new Error(`unexpected require("${specifier}")`)
  })
  const fake = createFakeContext({
    ...(options.contextMenus === undefined ? {} : { contextMenus: options.contextMenus }),
    ...(options.configForms === undefined ? {} : { configForms: options.configForms }),
  })
  const dispose = (): void => {
    act(() => {
      fake.dispose()
    })
  }
  // Register the bundle lifetime before applying it: a throw in `apply` still
  // leaves registered effects for the file-level cleanup to unwind.
  trackLifetime(dispose)
  module.apply(fake.ctx)
  const bySeat = new Map(
    fake.records.slots.map(({ options: slot, component }) => {
      const face = slot.inject?.() ?? {}
      const injected: TestComponent = (props) => component({ ...props, ...face })
      return [`${slot.name}:${slot.key}`, injected]
    }),
  )
  const settings = bySeat.get('plugins.row.config:dsh-git-sidepanel#git-sidepanel')
  return {
    git: slotComponent(bySeat, 'sidebar.right.pane.tab:dsh-git-sidepanel/git'),
    diff: slotComponent(bySeat, 'sidebar.right.pane.tab:dsh-git-sidepanel/diff'),
    gitTitle: slotComponent(bySeat, 'sidebar.right.pane.tab.title:dsh-git-sidepanel/git'),
    diffTitle: slotComponent(bySeat, 'sidebar.right.pane.tab.title:dsh-git-sidepanel/diff'),
    contextMenus: fake.menu.contextMenus,
    contributions: fake.menu.contributions,
    notifications: fake.menu.notifications,
    slots: fake.records.slots,
    ...(settings === undefined ? {} : { settings }),
    dispose,
  }
}

/** The Toast callback the Git pane's Slot registration injects. */
export function slotNotify(components: LoadedComponents): ContextMenusService['notify'] {
  const gitBody = components.slots.find(
    ({ options }) =>
      options.name === 'sidebar.right.pane.tab' && options.key === 'dsh-git-sidepanel/git',
  )
  assert.ok(gitBody, 'the Git pane body was not registered')
  const notify = gitBody.options.inject?.().notify
  assert.equal(typeof notify, 'function', 'the Git pane registration injects notify')
  return notify as ContextMenusService['notify']
}

/** Whether a rendered node is an element object. */
export function isElement(node: TestNode): node is TestElement {
  return typeof node === 'object' && node !== null && !Array.isArray(node)
}

/** Narrow one rendered node to an element. */
export function elementOf(node: TestNode): TestElement {
  assert.ok(isElement(node), 'expected a rendered element')
  return node
}

export function buttonByLabel(harness: TestHarness, label: string): TestElement {
  const buttons = harness.findAll(
    (element) => element.type === 'button' && element.props['aria-label'] === label,
  )
  assert.ok(buttons.length > 0, `no button labelled "${label}"`)
  const button = buttons[0]
  assert.ok(button)
  return button
}

export function collectElements(
  element: TestNode,
  predicate: (element: TestElement) => boolean,
): TestElement[] {
  const found: TestElement[] = []
  const visit = (node: TestNode): void => {
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    if (!isElement(node)) return
    if (predicate(node)) found.push(node)
    for (const child of node.children) visit(child)
  }
  visit(element)
  return found
}

export function elementText(element: TestNode): string {
  const parts: string[] = []
  const walk = (node: TestNode): void => {
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (typeof node === 'string' || typeof node === 'number') {
      parts.push(String(node))
      return
    }
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    for (const child of node.children) walk(child)
  }
  walk(element)
  return parts.join(' ').trim()
}

export function buttonContaining(harness: TestHarness, label: string): TestElement {
  const buttons = harness.findAll(
    (element) => element.type === 'button' && elementText(element) === label,
  )
  assert.ok(buttons.length > 0, `no button containing "${label}"`)
  const button = buttons[0]
  assert.ok(button)
  return button
}

export function remoteMenuItem(mounted: MountedGit, label: string): TestElement {
  const [item] = mounted.harness.findAll(
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuItem') &&
      elementText(element) === label,
  )
  assert.ok(item, `no remote menu item labelled "${label}"`)
  return item
}

/** Find one labelled text input in the open remote form. */
export function dialogInput(mounted: MountedGit, label: string): TestElement | undefined {
  return mounted.harness.findAll(
    (element) => element.type === 'input' && element.props['aria-label'] === label,
  )[0]
}

/** Count the `remotes` reads the panel has made. */
export function remotesCalls(mounted: MountedGit): number {
  return mounted.calls.filter((call) => call.op === 'remotes').length
}

/** Open the commit graph header's overflow menu and let its remote read settle. */
export async function openRemoteMenu(mounted: MountedGit): Promise<void> {
  mounted.harness.click(graphHeaderButton(mounted, 'menu.more'))
  await mounted.harness.flush()
}

export function buttonInside(element: TestElement, label: string): TestElement {
  const buttons: TestElement[] = []
  const walk = (node: TestNode): void => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (!isElement(node)) return
    if (node.type === 'button' && node.props?.['aria-label'] === label) buttons.push(node)
    for (const child of node.children) walk(child)
  }
  walk(element.children)
  assert.ok(buttons.length > 0, `no button labelled "${label}" inside the row`)
  const button = buttons[0]
  assert.ok(button)
  return button
}

/** Find the commit graph section so a control can be checked inside it. */
export function graphSection(mounted: MountedGit): TestElement {
  const [section] = mounted.harness.findAll(
    (element) => element.type === 'section' && element.props['data-section'] === 'graph',
  )
  assert.ok(section, 'no commit graph section rendered')
  return section
}

/** Find one button inside the commit graph section header. */
export function graphHeaderButton(mounted: MountedGit, label: string): TestElement {
  return buttonInside(graphSection(mounted), label)
}

/** Find one button inside the panel toolbar. */
export function toolbarButton(mounted: MountedGit, label: string): TestElement {
  const [toolbar] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-toolbar'))
  assert.ok(toolbar, 'no panel toolbar rendered')
  return buttonInside(toolbar, label)
}

/** Find the toolbar's combined repository and branch picker trigger. */
export function pickerChip(mounted: MountedGit): TestElement {
  const [chip] = mounted.harness.findAll(
    (element) => element.type === 'button' && hasClass(element, 'dshgg-pickerChip'),
  )
  assert.ok(chip, 'no toolbar picker rendered')
  return chip
}

/** Find one labelled group in the open toolbar picker. */
export function pickerGroup(mounted: MountedGit, label: string): TestElement {
  const [group] = mounted.harness.findAll(
    (element) =>
      (element.props.role === 'group' || element.type === 'fieldset') &&
      element.props['aria-label'] === label,
  )
  assert.ok(group, `no picker group labelled "${label}"`)
  return group
}

/**
 * List the rows of one group in the open toolbar picker panel. The
 * checked-out branch remains in the list as a disabled current row.
 */
export function pickerRows(mounted: MountedGit, label: string): TestElement[] {
  return collectElements(
    pickerGroup(mounted, label),
    (element) => element.type === 'button' && hasClass(element, 'dshgg-pickerRow'),
  )
}

/** Find the scrolling list of one group in the open toolbar picker panel. */
export function pickerList(mounted: MountedGit, label: string): TestElement {
  const [list] = collectElements(pickerGroup(mounted, label), (element) =>
    hasClass(element, 'dshgg-pickerList'),
  )
  assert.ok(list, `no picker list in the group labelled "${label}"`)
  return list
}

/** Open the toolbar picker panel and let its branch read settle. */
export async function openPickerPanel(mounted: MountedGit): Promise<void> {
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
}

/** Find the Workspace section. */
export function workspaceSection(mounted: MountedGit): TestElement {
  const [section] = mounted.harness.findAll(
    (element) => element.type === 'section' && element.props['data-section'] === 'workspace',
  )
  assert.ok(section, 'no Workspace section rendered')
  return section
}

/** Find the Repositories section. */
export function repositorySection(mounted: MountedGit): TestElement {
  const [section] = mounted.harness.findAll(
    (element) => element.type === 'section' && element.props['data-section'] === 'repositories',
  )
  assert.ok(section, 'no Repositories section rendered')
  return section
}

/** Every rendered repository row, in display order. */
export function repositoryRows(mounted: MountedGit): TestElement[] {
  return mounted.harness.findAll((element) => hasClass(element, 'dshgg-repoRow'))
}

/** Find one repository row's keyboard-focusable selection button. */
export function repositorySelectButton(row: TestElement): TestElement {
  const [button] = collectElements(
    row,
    (element) => element.type === 'button' && hasClass(element, 'dshgg-repoSelect'),
  )
  assert.ok(button, 'no repository selection button inside the row')
  return button
}

/** Find one changed-file row's keyboard-focusable selection button. */
export function fileOpenButton(row: TestElement): TestElement {
  const [button] = collectElements(
    row,
    (element) => element.type === 'button' && hasClass(element, 'dshgg-fileOpen'),
  )
  assert.ok(button, 'no changed-file selection button inside the row')
  return button
}

/** Find one button inside the Workspace section header. */
export function workspaceButton(mounted: MountedGit, label: string): TestElement {
  return buttonInside(workspaceSection(mounted), label)
}

/** Open the toolbar's More actions menu. */
export async function openToolbarMenu(mounted: MountedGit): Promise<void> {
  mounted.harness.click(toolbarButton(mounted, 'menu.more'))
  await mounted.harness.flush()
}

/** Open the Workspace header's Source Control menu. */
export async function openWorkspaceMenu(mounted: MountedGit): Promise<void> {
  mounted.harness.click(workspaceButton(mounted, 'menu.more'))
  await mounted.harness.flush()
}

/** Expand one in-place group of the open Source Control menu. */
export async function openToolbarGroup(mounted: MountedGit, label: string): Promise<void> {
  const [disclosure] = mounted.harness.findAll(
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuDisclosure') &&
      elementText(element) === label,
  )
  assert.ok(disclosure, `no toolbar menu group labelled "${label}"`)
  if (disclosure.props['aria-expanded'] === true) return
  mounted.harness.click(disclosure)
  await mounted.harness.flush()
}

/** Open the Workspace Source Control menu and expand its Remotes group. */
export async function openScmRemotes(mounted: MountedGit): Promise<void> {
  await openWorkspaceMenu(mounted)
  await openToolbarGroup(mounted, 'scm.remotes')
}

/** Open the Git output card through the toolbar menu. */
export async function openOutput(mounted: MountedGit): Promise<void> {
  await openToolbarMenu(mounted)
  mounted.harness.click(buttonContaining(mounted.harness, 'menu.showOutput'))
  await mounted.harness.flush()
}

/** Open the output card and switch it to the AI commit tab. */
export async function openCommitOutput(mounted: MountedGit): Promise<void> {
  await openOutput(mounted)
  mounted.harness.click(buttonContaining(mounted.harness, 'output.tabCommit'))
  await mounted.harness.flush()
}

/** Open the output card and switch it to the plugin tab. */
export async function openPluginOutput(mounted: MountedGit): Promise<void> {
  await openOutput(mounted)
  mounted.harness.click(buttonContaining(mounted.harness, 'output.tabPlugin'))
  await mounted.harness.flush()
}

/** Find the output card that overlays the panel. */
export function outputCard(harness: TestHarness): TestElement {
  const [card] = harness.findAll((element) => hasClass(element, 'dshgg-outputView'))
  assert.ok(card, 'no output card rendered')
  return card
}

/** Every rendered output row, oldest first. */
export function outputLines(harness: TestHarness): TestElement[] {
  return harness.findAll((element) => hasClass(element, 'dshgg-outputLine'))
}

export function buttonByText(harness: TestHarness, text: string): TestElement {
  const buttons = harness.findAll((element) => {
    if (element.type !== 'button' && element.type !== 'div') return false
    return element.children.some((child) => child === text)
  })
  assert.ok(buttons.length > 0, `no control with text "${text}"`)
  const button = buttons[0]
  assert.ok(button)
  return button
}

/** Open the split commit button's action menu. */
export async function openCommitMenu(mounted: MountedGit): Promise<void> {
  mounted.harness.click(buttonByLabel(mounted.harness, 'commit.menu'))
  await mounted.harness.flush()
}

/** Every rendered commit-menu entry, in menu order, without the separator. */
export function commitMenuItems(mounted: MountedGit): TestElement[] {
  return mounted.harness.findAll(
    (element) => element.type === 'button' && element.props['data-action'] !== undefined,
  )
}

/** Find one commit-menu entry by its `data-action`. */
export function commitMenuItem(mounted: MountedGit, action: string): TestElement {
  const item = commitMenuItems(mounted).find((element) => element.props['data-action'] === action)
  assert.ok(item, `no commit menu item "${action}"`)
  return item
}

/** Check the shared accessible content/footer contract, not component internals. */
export function floatingPanel(
  harness: TestHarness,
  description = true,
  actions = 2,
): {
  dialog: TestElement
  body: TestElement
  footer: TestElement
} {
  const dialogs = harness.findAll((element) => element.props.role === 'alertdialog')
  assert.equal(dialogs.length, 1, 'exactly one operation prompt is visible')
  const [dialog] = dialogs
  assert.ok(dialog)
  assert.ok(hasClass(dialog, 'dshgg-floatingPanel'), 'the prompt uses the shared floating card')
  assert.equal(dialog.props['aria-modal'], true, 'the operation prompt is a modal dialog')
  assert.equal(typeof dialog.props['aria-label'], 'string')
  assert.notEqual(String(dialog.props['aria-label']).trim(), '', 'the dialog has a name')
  const [body] = collectElements(dialog, (element) => hasClass(element, 'dshgg-floatingPanelBody'))
  const [footer] = collectElements(dialog, (element) =>
    hasClass(element, 'dshgg-floatingPanelFooter'),
  )
  assert.ok(body, 'the prompt has its own scroll body')
  assert.ok(footer, 'the prompt has a separate action footer')
  assert.ok(dialog.children.includes(body) && dialog.children.includes(footer))
  assert.ok(dialog.children.indexOf(body) < dialog.children.indexOf(footer))
  assert.equal(collectElements(body, (element) => element === footer).length, 0)
  assert.equal(
    collectElements(footer, (element) => element.type === 'button').length,
    actions,
    'the prompt footer exposes its expected actions',
  )
  const describedBy = dialog.props['aria-describedby']
  if (description) {
    assert.equal(typeof describedBy, 'string', 'copy is associated with the dialog')
    const descriptions = collectElements(body, (element) => element.props.id === describedBy)
    assert.equal(descriptions.length, 1, 'description resolves inside the scrolling content')
    assert.notEqual(elementText(descriptions[0]).trim(), '', 'description is not empty')
  } else {
    assert.equal(describedBy, undefined, 'a title-only prompt has no dangling description id')
    assert.equal(
      collectElements(body, (element) => hasClass(element, 'dshgg-confirmDesc')).length,
      0,
      'a title-only prompt has no empty description block',
    )
  }
  return { dialog, body, footer }
}

/**
 * Whether a class attribute carries one authored class. The build scopes
 * authored classes as `dshgg-<local>_<path-hash>`, so a test names the stable
 * prefix (`dshgg-fileRow`) without spelling any hash.
 */
export function hasClass(element: TestElement, name: string): boolean {
  return String(element.props.className ?? '')
    .split(/\s+/)
    .some((token) => token === name || token.startsWith(`${name}_`))
}

/** The focused rendered element, or null when focus rests on the document body. */
export function focusedElement(): TestElement | null {
  return focusedDomElement(globalThis.document)
}

/**
 * Finish any exit animation and render what it was hiding. A dismissed prompt
 * and a returning details view stay mounted while they leave, so a test that
 * wants the surface gone runs the pending motion timer and flushes again.
 */
export async function finishMotion(harness: TestHarness): Promise<void> {
  // The close renders first: its effect is what schedules the exit timer.
  await harness.flush()
  harness.runTimeouts()
  await harness.flush()
}

/** Dispatch one real Escape keydown to the document and its listeners. */
export function escapeKeydown(defaultPrevented = false): { prevented: boolean; stopped: boolean } {
  const doc = globalThis.document
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  })
  const nativePrevent = event.preventDefault.bind(event)
  const nativeStop = event.stopPropagation.bind(event)
  if (defaultPrevented) nativePrevent()
  let prevented = false
  let stopped = false
  event.preventDefault = () => {
    prevented = true
    nativePrevent()
  }
  event.stopPropagation = () => {
    stopped = true
    nativeStop()
  }
  act(() => {
    doc.body.dispatchEvent(event)
  })
  return { prevented, stopped }
}

/**
 * Dispatch one real keydown on the document body (or another target) and
 * report whether the panel consumed it. Unlike `harness.keydown`, this reaches
 * document-level listeners even when focus is outside the panel.
 */
export function documentKeydown(
  key: string,
  options: {
    readonly target?: EventTarget
    readonly isComposing?: boolean
    readonly keyCode?: number
    readonly shiftKey?: boolean
  } = {},
): { prevented: boolean; stopped: boolean } {
  const doc = globalThis.document
  const init: KeyboardEventInit = {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: options.shiftKey === true,
    isComposing: options.isComposing === true,
  }
  const event = new KeyboardEvent('keydown', init)
  if (options.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: options.keyCode, configurable: true })
  }
  let prevented = false
  let stopped = false
  const nativePrevent = event.preventDefault.bind(event)
  const nativeStop = event.stopPropagation.bind(event)
  event.preventDefault = () => {
    prevented = true
    nativePrevent()
  }
  event.stopPropagation = () => {
    stopped = true
    nativeStop()
  }
  act(() => {
    ;(options.target ?? doc.body).dispatchEvent(event)
  })
  return { prevented, stopped }
}

/** Capture a fresh graph-row target through the host-shaped context menu. */
export function graphMenuTarget(mounted: MountedGit): CapturedTarget {
  const [row] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphRow'))
  assert.ok(row)
  mounted.harness.contextmenu(row)
  return lastTarget(mounted.menu)
}

/** Open an inline discard without executing the repository operation. */
export async function openDiscard(mounted: MountedGit, path = 'src/app.js'): Promise<void> {
  const row = mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-fileRow') && element.props.title === path)
    .at(-1)
  assert.ok(row, `no changed-file row rendered for ${path}`)
  mounted.harness.click(buttonInside(row, 'actions.discard'))
  await mounted.harness.flush()
}

/**
 * Build a two-page history: two recent commits on the first page and the root
 * commit on the second.
 * @returns the first and last `history` responses.
 */
export function pagedHistory(): { first: HistoryResult; second: HistoryResult } {
  const now = Math.floor(Date.now() / 1000)
  const oid = (character: string): string => character.repeat(40)
  const commit = (
    character: string,
    parents: string[],
    subject: string,
    authoredAt: number,
  ): HistoryResult['commits'][number] => ({
    oid: oid(character),
    shortOid: character.repeat(7),
    author: 'Ann',
    authoredAt,
    refs: character === 'c' ? 'HEAD -> refs/heads/main' : '',
    parents,
    subject,
  })
  const references: HistoryResult['references'] = {
    current: { id: 'refs/heads/main', name: 'main', revision: oid('c') },
    remote: null,
    base: null,
  }
  return {
    first: {
      commits: [
        commit('c', [oid('b')], 'Recent work', now - 60),
        commit('b', [oid('a')], 'Older work', now - 3600),
      ],
      hasMore: true,
      references,
    },
    second: {
      commits: [commit('a', [], 'Root commit', now - 7200)],
      hasMore: false,
      references,
    },
  }
}

/** Find the rendered commit rows of the graph. */
export function graphRows(harness: TestHarness): TestElement[] {
  return harness.findAll((element) =>
    String(element.props?.className ?? '').includes('dshgg-graphRow'),
  )
}

/** Find the rows an expanded commit lists below itself. */
export function changeRows(harness: TestHarness): TestElement[] {
  return harness.findAll((element) => hasClass(element, 'dshgg-graphChange'))
}

/** Find the details card that overlays the still-mounted panel content. */
export function commitCard(harness: TestHarness): TestElement {
  const [card] = harness.findAll((element) => hasClass(element, 'dshgg-commitCard'))
  assert.ok(card, 'no commit details card rendered')
  return card
}

/** Open one commit's details view through its row's View Details menu action. */
export async function openCommitDetails(mounted: MountedGit, index = 0): Promise<void> {
  const row = graphRows(mounted.harness)[index]
  assert.ok(row, 'no graph row rendered')
  mounted.harness.contextmenu(row, { clientX: 1, clientY: 2 })
  await mounted.harness.flush()
  await runMenuAction(mounted.components, lastTarget(mounted.menu), 'view-details')
  await mounted.harness.flush()
}

/** Contribution id of the bundle's context-menu provider. */
export const MENU_ID = 'git-sidepanel.actions'

/** A resolved action id as the shared registry publishes it. */
export const menuActionId = (id: string): string => `${MENU_ID}/${id}`

/** Resolve the actions the shared overlay would show for a captured trigger target.
 *
 * The stand-in mirrors the shipped registry, which calls a contribution with the
 * captured target's value rather than the `{ kind, value }` wrapper the trigger
 * received. Calling the contribution directly with the wrapper would hide the
 * contract mismatch that opened empty menus in the real page.
 */
export function menuActions(
  components: LoadedComponents,
  target: CapturedTarget,
): TestMenuActionView[] {
  assert.equal(components.contributions.length, 1, 'no context-menu contribution was registered')
  return components.contextMenus.resolve(target).source.getSnapshot()
}

/** Read the most recently bound target, failing when no menu opened. */
export function lastTarget(menu: MenuMock): CapturedTarget {
  const open = menu.opens.at(-1)
  assert.ok(open, 'no context-menu target was bound')
  return open.target
}

/** Resolve and run one root or nested action from a captured menu target. */
export async function runMenuAction(
  components: LoadedComponents,
  target: CapturedTarget,
  ...ids: readonly [string, ...string[]]
): Promise<void> {
  const resolution = components.contextMenus.resolve(target)
  let candidates: readonly TestMenuActionView[] = resolution.source.getSnapshot()
  let published = MENU_ID
  for (const [index, id] of ids.entries()) {
    published += `/${encodeURIComponent(id)}`
    const action = candidates.find((candidate: TestMenuActionView) => candidate.id === published)
    assert.ok(action, `no context-menu action "${published}"`)
    if (index === ids.length - 1) {
      await act(async () => {
        resolution.select(action.id)
        await new Promise<void>((resolve) => {
          setImmediate(resolve)
        })
      })
      return
    }
    candidates = action.children ?? []
  }
}

/** Badge elements rendered inside one row. */
export function badgesIn(row: TestElement | undefined): TestElement[] {
  assert.ok(row, 'the row is rendered')
  return collectElements(row, (element) => hasClass(element, 'dshgg-graphBadge'))
}

/** Count recorded calls of one operation. */
export function opCount(mounted: MountedGit, op: string): number {
  return mounted.calls.filter((call) => call.op === op).length
}

/** One externally released await used to hold a Host answer open. */
export function deferred(): { readonly promise: Promise<void>; readonly release: () => void } {
  let release = (): void => {}
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

/** The commit box textarea, whose disabled state follows the busy lock. */
export function commitBox(harness: TestHarness): TestElement | undefined {
  return harness.findAll((element) => element.type === 'textarea')[0]
}

/** Hold a status poll open, so a write lands while the old snapshot is in flight. */
export async function holdSlowStatusPoll(mounted: MountedGit, counters: () => void): Promise<void> {
  counters()
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'status'), 2, 'the poll status read is in flight')
}

/**
 * Read the native Toast host registration the bundle adds to the frame overlay.
 * @param components - loaded bundle components.
 * @returns the host component, its injected store face, and the store.
 */
export function nativeToastHost(
  components: LoadedComponents,
): { component: TestComponent; props: TestProps; store: ToastStore } | undefined {
  const overlay = components.slots.find(({ options }) => options.name === 'shell.overlay')
  if (overlay === undefined) return undefined
  const props = overlay.options.inject?.() ?? {}
  const store = props.store as ToastStore | undefined
  if (store === undefined || typeof store.getSnapshot !== 'function') return undefined
  return { component: overlay.component, props, store }
}

/** Native Toast stand-in that records the props the plugin host passes. */
export function recordingToast(seen: TestProps[]): TestComponent {
  return (props: TestProps) => {
    seen.push(props)
    return createElement('div', { 'data-native-toast': '' })
  }
}

/** Resolve the built bundle once per test process, then record its listeners. */
export async function loadUiPanel(): Promise<void> {
  loader ??= loadClientBundle().then((loaded) => {
    registration = loaded.registration
    assert.equal(typeof registration.factory, 'function')
  })
  await loader
}

/** Dispose every harness and bundle lifetime the running test created. */
export async function disposeUiLifetimes(): Promise<void> {
  const errors: unknown[] = []
  for (const dispose of lifetimes.splice(0).reverse()) {
    try {
      await dispose()
    } catch (error) {
      // Keep disposing: one broken cleanup must not leave the next test with
      // this test's timer and fetch globals. The failures surface below.
      errors.push(error)
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'UI test lifetime cleanup failed')
}
