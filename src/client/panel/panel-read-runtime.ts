/**
 * Read-path runtime services: repository discovery, status, history and live
 * watch RPC lifecycles.
 *
 * The panel model stays pure: every request starts and settles through events,
 * and the model decides what state (if any) a result may change. These
 * services own the RPC calls, AbortControllers, promise queues and timers'
 * request bookkeeping; hooks only subscribe to state and bind browser
 * lifecycles. Ports supply the current callers, toast delivery, locale and the
 * graph-scroll reset without putting any of them into the model.
 */

import { OUTPUT_POLL_INTERVAL_MS } from '../constants.ts'
import { bindRepository, isCancelledFailure, makeFailure, toFailure } from '../data/caller.ts'
import { sortChangeEntries } from '../git/list.ts'
import type { Notify, ToastAction } from '../toast/notify.ts'
import type {
  BranchesResult,
  CallOptions,
  ChangedFile,
  CommitDetailsCommit,
  CommitFileRow,
  Failure,
  GraphReferences,
  HistoryResult,
  OutputChannel,
  OutputEntry,
  RemoteInfo,
  RemotesResult,
  RepositoryCall,
  RepositorySyncStatesResult,
  SessionCall,
  StashesResult,
  StatusResult,
  TagsResult,
  WatchState,
} from '../types/domain.ts'
import type { LocaleBinder } from '../types/dsh.ts'
import type {
  ClearOutputEffect,
  DiscoverySelection,
  PanelEffect,
  PanelEvent,
  ReadCommitDetailsEffect,
  ReadCommitExpansionEffect,
  ReadOutputEffect,
  ReadRepositorySyncStatesEffect,
  ReadScmListsEffect,
  StartOutputPollEffect,
  StopOutputPollEffect,
  WriteCommandEffect,
} from './panel-model.ts'
import type { PanelStore } from './panel-store.ts'

/** Options of one explicit discovery refresh. */
export interface ReloadRepositoriesOptions {
  /** Prefer this identity when it appears in the answer. */
  readonly prefer?: string
}

/** Options of one status load. */
export interface LoadStatusOptions {
  /** Skip the visible loading state. */
  readonly silent?: boolean
}

/** Current read ports bound by the panel hook. */
export interface ReadPortsPatch {
  /** Session-addressed RPC caller. */
  readonly sessionCall?: SessionCall | null
  /** Toast delivery for repository notices. */
  readonly notify?: Notify | null
  /** Locale binder for notice keys. */
  readonly translate?: LocaleBinder | null
  /** Reset the graph pane scroll position after a background history reload. */
  readonly scrollGraphTop?: (() => void) | null
}

interface ReadPorts {
  sessionCall: SessionCall | null
  notify: Notify | null
  translate: LocaleBinder | null
  scrollGraphTop: (() => void) | null
}

/** Runtime primitives the read services use. */
export interface PanelReadHost {
  /** The panel store every transition commits to. */
  readonly store: PanelStore
  /** Whether the runtime is active; false after dispose and before activate. */
  isActive(): boolean
  /** Track one controller until the next repository generation or disposal. */
  track(controller: AbortController): () => void
  /** Track one controller until disposal only. */
  trackLifetime(controller: AbortController): () => void
  /** Start a primary write a read-result transition asked for. */
  startWrite(effect: WriteCommandEffect): void
}

/** One remote-list read result, including the failure an intent may report. */
export interface RemoteRead {
  /** Configured remotes, or null when the read failed. */
  readonly list: RemoteInfo[] | null
  /** Localized failure when the read failed, otherwise null. */
  readonly failure: Failure | null
}

/** Repository discovery operations. */
export interface PanelDiscoveryReads {
  /** Discover again; resolves to the selection the answer applied, or null. */
  reload(options?: ReloadRepositoriesOptions): Promise<DiscoverySelection | null>
  /** Switch to one listed repository; ignored while a write runs. */
  select(repoId: string): void
  /** Replace the selected Workspace repositories and make one active. */
  selectMany(repoKeys: readonly string[], activeKey: string): void
}

/** Status read operations. */
export interface PanelStatusReads {
  /** Load the status once, waiting for a queued follow-up when required. */
  loadStatus(options?: LoadStatusOptions): Promise<void>
  /** Set or clear the status failure through the model. */
  setFailure(failure: Failure | null): void
}

/** Commit-history read operations. */
export interface PanelHistoryReads {
  /** Reload the newest page. */
  loadGraph(): Promise<void>
  /** Reload the newest page and return the graph pane to the top. */
  reloadHistory(): Promise<void>
  /** Reload only the checked-out, upstream and base references. */
  refreshReferences(): Promise<GraphReferences | null>
  /** Append the next earlier page. */
  loadMore(): Promise<void>
}

/** Live watch lifecycle operations. */
export interface PanelLiveReads {
  /** Remember the latest non-null subscription target for unmount release. */
  rememberTarget(repoId: string | null): void
  /** Start or replace the Host watch subscription. */
  subscribe(panelId: string): void
  /** Abort an in-flight subscription attempt without changing state. */
  cancelSubscription(): void
  /** Suspend and clear live watch state when no repository is selected. */
  suspend(): void
  /** Run one watch counter poll and its resulting refresh. */
  poll(panelId: string): Promise<void>
  /** Abort an in-flight watch poll (visibility or repository change). */
  cancelPoll(): void
  /** Release the Host subscription for the latest target on unmount. */
  release(panelId: string): Promise<void>
}

/** Configured remote-list read operations. */
export interface PanelRemoteReads {
  /** Read the list again, joining one in-flight read of the same generation. */
  read(): Promise<RemoteRead>
  /** Use a cached answer or failure when present, otherwise read. */
  ensure(): Promise<RemoteRead>
}

/** Branch-list read operations. */
export interface PanelBranchReads {
  /** Load the selected repository's local and remote-tracking branches once. */
  load(): Promise<void>
  /** Reload the branch list in place after a successful write. */
  reload(): Promise<void>
  /** Invalidate the cached list and abort its in-flight read. */
  reset(): void
}

/** Source Control menu lazy-list read operations. */
export interface PanelScmListsReads {
  /**
   * Execute one model-requested round. A duplicate request joins the active
   * round of the same scope; a reload or newer scope aborts it and starts over.
   */
  load(effect: ReadScmListsEffect): Promise<void>
  /** Start a fresh round through the model's reload event and await it. */
  reload(): Promise<void>
  /** Abort the active round, or only the round with the given request id. */
  cancel(requestId?: number): void
}

/** Repository-row sync-state read operations. */
export interface PanelRepositorySyncReads {
  /** Execute one model-started read; a newer request replaces the active one. */
  load(effect: ReadRepositorySyncStatesEffect): Promise<void>
  /** Abort the active read, or only the read with the given request id. */
  cancel(requestId?: number): void
}

/** Workspace status read operations for non-active selected repositories. */
export interface PanelWorkspaceReads {
  /** Load the status of one selected non-active repository. */
  load(repoKey: string, options?: LoadStatusOptions): Promise<void>
  /** Abort the active read of one repository. */
  cancel(repoKey: string): void
  /** Abort active reads of repositories that left the selection. */
  cancelMany(repoKeys: readonly string[]): void
}

/** Commit-details read operations. */
export interface PanelDetailsReads {
  /** Execute one model-started details read. */
  load(effect: ReadCommitDetailsEffect): Promise<void>
  /** Abort the active details read, or only the read with the given request id. */
  cancel(requestId?: number): void
}

/** Commit-expansion file-list read operations. */
export interface PanelExpansionReads {
  /** Execute one model-started file-list read for one expanded commit. */
  load(effect: ReadCommitExpansionEffect): Promise<void>
  /** Abort one expanded commit's read, or only the read with the given request id. */
  cancel(oid: string, requestId?: number): void
  /** Abort every expanded commit's in-flight file-list read. */
  cancelAll(): void
}

/** Output-channel read, clear and polling operations. */
export interface PanelOutputReads {
  /** Execute one model-started output read. */
  read(effect: ReadOutputEffect): Promise<void>
  /** Execute one model-started output clear. */
  clear(effect: ClearOutputEffect): Promise<void>
  /** Abort the active read request of one channel. */
  cancelRead(channel: OutputChannel): void
  /** Start (or replace) one channel's polling timer. */
  startPoll(effect: StartOutputPollEffect): void
  /** Stop one channel's polling timer. */
  stopPoll(effect: StopOutputPollEffect): void
}

/** Read-path services attached to one panel runtime. */
export interface PanelReadRuntime {
  /** Stable repository-scoped caller with identity recovery. */
  readonly repositoryCall: RepositoryCall
  /** Repository-scoped caller bound to one canonical root with identity recovery. */
  readonly repositoryCallFor: (repoKey: string | null) => RepositoryCall
  /** Session-addressed caller with the current configured transport ports. */
  readonly sessionCall: SessionCall
  /** Deliver one already-localized notice through the configured Toast port. */
  notify(text: string, success?: boolean, action?: ToastAction): void
  /** Bind the current callers and presentation ports. */
  configure(ports: ReadPortsPatch): void
  /** Execute a read-related model effect (notices and watch warnings). */
  handleEffect(effect: PanelEffect): void
  /** Drop in-flight request bookkeeping when the runtime disposes. */
  dispose(): void
  readonly discovery: PanelDiscoveryReads
  readonly status: PanelStatusReads
  readonly history: PanelHistoryReads
  readonly live: PanelLiveReads
  readonly remote: PanelRemoteReads
  readonly branches: PanelBranchReads
  readonly scmLists: PanelScmListsReads
  readonly repositorySync: PanelRepositorySyncReads
  readonly workspace: PanelWorkspaceReads
  readonly details: PanelDetailsReads
  readonly expansion: PanelExpansionReads
  readonly output: PanelOutputReads
}

interface QueuedStatusRead {
  readonly silent: boolean
}

interface StatusEntry {
  readonly key: string
  readonly epoch: number
  queued: QueuedStatusRead | null
  promise: Promise<void>
}

interface BranchReadScope {
  readonly repoKey: string
  readonly repoId: string | null
  readonly epoch: number
  readonly requestId: number
}

interface ScmListRound {
  readonly key: string | null
  readonly repoId: string | null
  readonly epoch: number
  readonly requestId: number
  readonly controller: AbortController
  promise: Promise<void>
}

interface SyncStateRead {
  readonly requestId: number
  readonly repoIds: readonly string[]
  readonly controller: AbortController
}

interface WorkspaceStatusEntry {
  readonly key: string
  queued: QueuedStatusRead | null
  controller: AbortController | null
  promise: Promise<void>
}

interface DetailsRead {
  readonly requestId: number
  readonly controller: AbortController
  promise: Promise<void>
}

interface ExpansionRead {
  readonly requestId: number
  readonly controller: AbortController
  promise: Promise<void>
}

interface OutputRead {
  readonly requestId: number
  readonly controller: AbortController
  promise: Promise<void>
}

/**
 * Whether one thrown value is the Host's missing-repository failure.
 * @param error - value caught from a caller request.
 * @returns true for a `repository-not-found` failure.
 */
function isRepositoryNotFound(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    (error as { readonly code?: unknown }).code === 'repository-not-found'
  )
}

/**
 * Create the read-path services for one runtime.
 * @param host - store and lifecycle primitives supplied by the panel runtime.
 * @returns the read services.
 */
export function createPanelReadRuntime(host: PanelReadHost): PanelReadRuntime {
  const { store } = host
  const ports: ReadPorts = {
    sessionCall: null,
    notify: null,
    translate: null,
    scrollGraphTop: null,
  }

  let discoveryController: AbortController | null = null
  let activeStatus: StatusEntry | null = null
  let graphController: AbortController | null = null
  let referencesController: AbortController | null = null
  let moreController: AbortController | null = null
  let subscribeController: AbortController | null = null
  let pollController: AbortController | null = null
  let remoteActive: {
    readonly key: string
    readonly epoch: number
    readonly controller: AbortController
    promise: Promise<RemoteRead>
  } | null = null
  let branchController: AbortController | null = null
  let scmActive: ScmListRound | null = null
  let syncActive: SyncStateRead | null = null
  let detailsActive: DetailsRead | null = null
  const expansionActive = new Map<string, ExpansionRead>()
  const outputControllers = new Map<OutputChannel, OutputRead>()
  const outputClearActive = new Map<
    OutputChannel,
    { readonly clearId: number; promise: Promise<void> }
  >()
  const outputPolls = new Map<
    OutputChannel,
    { readonly pollId: number; readonly timer: ReturnType<typeof setInterval> }
  >()
  let lastTargetRepoId: string | null = null
  const recoveries = new Map<string, Promise<DiscoverySelection | null>>()
  const workspaceStatusActive = new Map<string, WorkspaceStatusEntry>()

  async function reloadDiscovery(
    options: ReloadRepositoriesOptions = {},
  ): Promise<DiscoverySelection | null> {
    const sessionCall = ports.sessionCall
    if (sessionCall === null || !host.isActive()) return null
    discoveryController?.abort()
    const controller = new AbortController()
    discoveryController = controller
    const untrack = host.trackLifetime(controller)
    try {
      const before = store.getState().discovery.requestId
      store.dispatch({ type: 'discovery/load-started' })
      const started = store.getState()
      if (started.discovery.requestId === before) return null
      const requestId = started.discovery.requestId
      try {
        const value = await sessionCall('repositories', undefined, {
          signal: controller.signal,
        })
        if (controller.signal.aborted || !host.isActive()) return null
        if (store.getState().discovery.requestId !== requestId) return null
        store.dispatch({
          type: 'discovery/load-succeeded',
          requestId,
          value,
          ...(options.prefer === undefined ? {} : { prefer: options.prefer }),
        })
        if (store.getState().discovery.requestId !== requestId) return null
        const selected = store.getState().repository
        return { repoId: selected.repoId, key: selected.key }
      } catch (error) {
        if (controller.signal.aborted || !host.isActive()) return null
        if (store.getState().discovery.requestId !== requestId) return null
        if (isCancelledFailure(error)) {
          store.dispatch({ type: 'discovery/load-cancelled', requestId })
        } else {
          store.dispatch({
            type: 'discovery/load-failed',
            requestId,
            failure: toFailure(error),
          })
        }
        return null
      }
    } finally {
      untrack()
      if (discoveryController === controller) discoveryController = null
    }
  }

  const sessionCall = (async (
    operation: Parameters<SessionCall>[0],
    payload?: Readonly<Record<string, unknown>>,
    options?: CallOptions,
  ): Promise<unknown> => {
    const call = ports.sessionCall
    if (call === null) throw new Error('The Session RPC caller is not configured.')
    const send = call as unknown as (
      op: string,
      body?: Readonly<Record<string, unknown>>,
      opts?: CallOptions,
    ) => Promise<unknown>
    return await send(operation, payload, options)
  }) as SessionCall

  function recoverRoot(root: string): Promise<DiscoverySelection | null> {
    const active = recoveries.get(root)
    if (active !== undefined) return active
    const promise = reloadDiscovery()
    recoveries.set(root, promise)
    void promise.finally(() => {
      if (recoveries.get(root) === promise) recoveries.delete(root)
    })
    return promise
  }

  async function callRepositoryRoot(
    root: string,
    repoId: string,
    op: Parameters<RepositoryCall>[0],
    args: [Record<string, unknown>?, CallOptions?],
  ): Promise<unknown> {
    const sessionCall = ports.sessionCall
    if (sessionCall === null) {
      throw makeFailure('no-repository', 'No Git repository is selected.')
    }
    const bound = bindRepository(sessionCall, repoId)
    try {
      return await bound(op, ...args)
    } catch (error) {
      if (!isRepositoryNotFound(error)) throw error
      // A failure from a repository the panel already left or deselected must
      // not rediscover or disturb the current selection.
      const before = store.getState()
      const targetActive = before.repository.key === root
      if (!targetActive) {
        if (
          !before.discovery.selectedKeys.includes(root) ||
          !before.discovery.repositories.some((entry) => entry.root === root)
        ) {
          throw error
        }
      }
      const discovered = await recoverRoot(root)
      if (discovered === null) throw error
      const after = store.getState()
      let retryId: string | null
      if (after.repository.key === root) {
        retryId = after.repository.repoId
      } else {
        if (targetActive || !after.discovery.selectedKeys.includes(root)) {
          throw error
        }
        retryId = after.discovery.repositories.find((entry) => entry.root === root)?.repoId ?? null
      }
      if (retryId === null) throw error
      const retry = bindRepository(sessionCall, retryId)
      try {
        return await retry(op, ...args)
      } catch {
        throw error
      }
    }
  }

  const repositoryCall = (async (
    op: Parameters<RepositoryCall>[0],
    ...args: [Record<string, unknown>?, CallOptions?]
  ): Promise<unknown> => {
    const state = store.getState()
    const root = state.repository.key
    const repoId = state.repository.repoId
    if (ports.sessionCall === null || root === null || repoId === null) {
      throw makeFailure('no-repository', 'No Git repository is selected.')
    }
    return await callRepositoryRoot(root, repoId, op, args)
  }) as RepositoryCall

  function repositoryCallFor(repoKey: string | null): RepositoryCall {
    return (async (
      op: Parameters<RepositoryCall>[0],
      ...args: [Record<string, unknown>?, CallOptions?]
    ): Promise<unknown> => {
      if (repoKey === null) {
        throw makeFailure('no-repository', 'No Git repository is selected.')
      }
      const state = store.getState()
      let repoId: string | null = null
      if (state.repository.key === repoKey) {
        repoId = state.repository.repoId
      } else if (state.discovery.selectedKeys.includes(repoKey)) {
        repoId =
          state.discovery.repositories.find((entry) => entry.root === repoKey)?.repoId ?? null
      }
      if (ports.sessionCall === null || repoId === null) {
        throw makeFailure('no-repository', 'No Git repository is selected.')
      }
      return await callRepositoryRoot(repoKey, repoId, op, args)
    }) as RepositoryCall
  }

  async function drainStatus(entry: StatusEntry, firstSilent: boolean): Promise<void> {
    let silent = firstSilent
    try {
      for (;;) {
        if (!host.isActive()) return
        const current = store.getState()
        if (current.repository.key !== entry.key || current.repository.epoch !== entry.epoch) {
          return
        }
        const before = current.status.requestId
        store.dispatch({
          type: 'status/load-started',
          repoKey: entry.key,
          epoch: entry.epoch,
          silent,
        })
        const started = store.getState()
        if (started.repository.key !== entry.key || started.repository.epoch !== entry.epoch) {
          return
        }
        if (started.status.requestId === before) return
        const requestId = started.status.requestId
        const controller = new AbortController()
        const untrack = host.track(controller)
        try {
          let outcome:
            | { readonly kind: 'loaded'; readonly value: StatusResult }
            | { readonly kind: 'failed'; readonly failure: Failure }
            | { readonly kind: 'cancelled' }
            | { readonly kind: 'aborted' }
          try {
            const value = await repositoryCall('status', undefined, {
              signal: controller.signal,
            })
            if (controller.signal.aborted || !host.isActive()) {
              outcome = { kind: 'aborted' }
            } else {
              outcome = { kind: 'loaded', value: value as StatusResult }
            }
          } catch (error) {
            if (controller.signal.aborted || !host.isActive()) {
              outcome = { kind: 'aborted' }
            } else if (isCancelledFailure(error)) {
              outcome = { kind: 'cancelled' }
            } else {
              outcome = { kind: 'failed', failure: toFailure(error) }
            }
          }
          if (outcome.kind === 'aborted') return
          const now = store.getState()
          if (now.repository.key !== entry.key || now.repository.epoch !== entry.epoch) {
            return
          }
          if (outcome.kind === 'cancelled') {
            store.dispatch({
              type: 'status/finished',
              repoKey: entry.key,
              epoch: entry.epoch,
              requestId,
            })
            return
          }
          let queued = entry.queued
          entry.queued = null
          const done = queued === null
          if (outcome.kind === 'loaded') {
            store.dispatch({
              type: 'status/loaded',
              repoKey: entry.key,
              epoch: entry.epoch,
              requestId,
              status: outcome.value,
              done,
            })
          } else {
            store.dispatch({
              type: 'status/load-failed',
              repoKey: entry.key,
              epoch: entry.epoch,
              requestId,
              failure: outcome.failure,
              done,
            })
          }
          // A listener may queue another read while this answer commits; keep
          // the active promise alive for it as well.
          if (queued === null) queued = entry.queued
          if (queued !== null) entry.queued = null
          if (queued === null) return
          silent = queued.silent
        } finally {
          untrack()
        }
      }
    } finally {
      if (activeStatus === entry) activeStatus = null
    }
  }

  function loadStatus(options: LoadStatusOptions = {}): Promise<void> {
    const state = store.getState()
    const key = state.repository.key
    if (key === null) return Promise.resolve()
    const epoch = state.repository.epoch
    const silent = options.silent === true
    const active = activeStatus
    if (active !== null && active.key === key && active.epoch === epoch) {
      active.queued = { silent: (active.queued?.silent ?? true) && silent }
      store.dispatch({
        type: 'status/queued',
        repoKey: key,
        epoch,
        requestId: store.getState().status.requestId,
      })
      return active.promise
    }
    if (!host.isActive()) return Promise.resolve()
    const entry: StatusEntry = {
      key,
      epoch,
      queued: null,
      promise: Promise.resolve(),
    }
    activeStatus = entry
    entry.promise = drainStatus(entry, silent)
    return entry.promise
  }

  async function drainWorkspaceStatus(
    entry: WorkspaceStatusEntry,
    firstSilent: boolean,
  ): Promise<void> {
    let silent = firstSilent
    try {
      for (;;) {
        if (!host.isActive()) return
        const current = store.getState()
        if (current.repository.key === entry.key) return
        const slice = current.workspace.entries[entry.key]
        if (slice === undefined) return
        const before = slice.requestId
        store.dispatch({
          type: 'workspace/status-load-started',
          repoKey: entry.key,
          silent,
        })
        const started = store.getState()
        const startedSlice = started.workspace.entries[entry.key]
        if (
          startedSlice === undefined ||
          startedSlice.requestId === before ||
          started.repository.key === entry.key
        ) {
          return
        }
        const requestId = startedSlice.requestId
        const controller = new AbortController()
        entry.controller = controller
        const untrack = host.trackLifetime(controller)
        try {
          let outcome:
            | { readonly kind: 'loaded'; readonly value: StatusResult }
            | { readonly kind: 'failed'; readonly failure: Failure }
            | { readonly kind: 'cancelled' }
            | { readonly kind: 'aborted' }
          try {
            const value = await repositoryCallFor(entry.key)('status', undefined, {
              signal: controller.signal,
            })
            outcome =
              controller.signal.aborted || !host.isActive()
                ? { kind: 'aborted' }
                : { kind: 'loaded', value: value as StatusResult }
          } catch (error) {
            if (controller.signal.aborted || !host.isActive()) {
              outcome = { kind: 'aborted' }
            } else if (isCancelledFailure(error)) {
              outcome = { kind: 'cancelled' }
            } else {
              outcome = { kind: 'failed', failure: toFailure(error) }
            }
          }
          if (outcome.kind === 'aborted') return
          const now = store.getState()
          const nowSlice = now.workspace.entries[entry.key]
          if (
            nowSlice === undefined ||
            nowSlice.requestId !== requestId ||
            now.repository.key === entry.key
          ) {
            return
          }
          if (outcome.kind === 'cancelled') {
            store.dispatch({
              type: 'workspace/status-finished',
              repoKey: entry.key,
              requestId,
            })
            return
          }
          let queued = entry.queued
          entry.queued = null
          const done = queued === null
          if (outcome.kind === 'loaded') {
            store.dispatch({
              type: 'workspace/status-loaded',
              repoKey: entry.key,
              requestId,
              status: outcome.value,
              done,
            })
          } else {
            store.dispatch({
              type: 'workspace/status-load-failed',
              repoKey: entry.key,
              requestId,
              failure: outcome.failure,
              done,
            })
          }
          if (queued === null) queued = entry.queued
          if (queued !== null) entry.queued = null
          if (queued === null) return
          silent = queued.silent
        } finally {
          untrack()
          if (entry.controller === controller) entry.controller = null
        }
      }
    } finally {
      if (workspaceStatusActive.get(entry.key) === entry) {
        workspaceStatusActive.delete(entry.key)
      }
    }
  }

  function loadWorkspaceStatus(repoKey: string, options: LoadStatusOptions = {}): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    const state = store.getState()
    if (repoKey === state.repository.key) return loadStatus(options)
    const slice = state.workspace.entries[repoKey]
    if (slice === undefined) return Promise.resolve()
    const silent = options.silent === true
    const active = workspaceStatusActive.get(repoKey)
    if (active !== undefined) {
      active.queued = { silent: (active.queued?.silent ?? true) && silent }
      store.dispatch({
        type: 'workspace/status-queued',
        repoKey,
        requestId: store.getState().workspace.entries[repoKey]?.requestId ?? slice.requestId,
      })
      return active.promise
    }
    const entry: WorkspaceStatusEntry = {
      key: repoKey,
      queued: null,
      controller: null,
      promise: Promise.resolve(),
    }
    workspaceStatusActive.set(repoKey, entry)
    entry.promise = drainWorkspaceStatus(entry, silent)
    return entry.promise
  }

  function cancelWorkspaceStatus(repoKeys: readonly string[]): void {
    for (const repoKey of repoKeys) {
      const active = workspaceStatusActive.get(repoKey)
      if (active === undefined) continue
      workspaceStatusActive.delete(repoKey)
      active.queued = null
      active.controller?.abort()
    }
  }

  function abortHistoryControllers(): void {
    graphController?.abort()
    graphController = null
    referencesController?.abort()
    referencesController = null
    moreController?.abort()
    moreController = null
  }

  async function loadGraph(): Promise<void> {
    const state = store.getState()
    const key = state.repository.key
    if (key === null) {
      abortHistoryControllers()
      store.dispatch({ type: 'history/cleared' })
      return
    }
    if (!host.isActive()) return
    const epoch = state.repository.epoch
    abortHistoryControllers()
    const before = store.getState().history.generation
    store.dispatch({ type: 'history/graph-started', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) return
    if (started.history.generation === before) return
    const generation = started.history.generation
    const controller = new AbortController()
    graphController = controller
    const untrack = host.track(controller)
    try {
      const value = await repositoryCall('history', undefined, {
        signal: controller.signal,
      })
      if (controller.signal.aborted || !host.isActive()) return
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return
      store.dispatch({
        type: 'history/graph-loaded',
        repoKey: key,
        epoch,
        generation,
        value: value as HistoryResult,
      })
    } catch (error) {
      if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return
      store.dispatch({
        type: 'history/graph-failed',
        repoKey: key,
        epoch,
        generation,
        failure: toFailure(error),
      })
    } finally {
      untrack()
      if (graphController === controller) graphController = null
    }
  }

  async function reloadHistory(): Promise<void> {
    await loadGraph()
    if (!host.isActive()) return
    const state = store.getState()
    if (state.repository.key === null) return
    ports.scrollGraphTop?.()
  }

  async function refreshReferences(): Promise<GraphReferences | null> {
    if (!host.isActive()) return null
    const state = store.getState()
    const key = state.repository.key
    if (key === null) return null
    const epoch = state.repository.epoch
    referencesController?.abort()
    const before = state.history.referencesRequestId
    store.dispatch({ type: 'history/references-started', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) return null
    if (started.history.referencesRequestId === before) return null
    const requestId = started.history.referencesRequestId
    const generation = started.history.generation
    const controller = new AbortController()
    referencesController = controller
    const untrack = host.track(controller)
    try {
      const value = await repositoryCall('references', undefined, {
        signal: controller.signal,
      })
      if (controller.signal.aborted || !host.isActive()) return null
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return null
      if (now.history.generation !== generation || now.history.referencesRequestId !== requestId) {
        return null
      }
      store.dispatch({
        type: 'history/references-loaded',
        repoKey: key,
        epoch,
        generation,
        requestId,
        references: value as GraphReferences,
      })
      return value as GraphReferences
    } catch (error) {
      if (!controller.signal.aborted && !isCancelledFailure(error)) {
        console.warn('[git-sidepanel] graph references could not be refreshed', error)
      }
      return null
    } finally {
      untrack()
      if (referencesController === controller) referencesController = null
    }
  }

  async function loadMore(): Promise<void> {
    if (!host.isActive()) return
    const state = store.getState()
    const key = state.repository.key
    if (key === null) return
    const epoch = state.repository.epoch
    const before = state.history.moreRequestId
    store.dispatch({ type: 'history/more-requested', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) return
    if (!started.history.moreLoading || started.history.moreRequestId === before) return
    const requestId = started.history.moreRequestId
    const generation = started.history.generation
    const offset = started.history.offset
    moreController?.abort()
    const controller = new AbortController()
    moreController = controller
    const untrack = host.track(controller)
    try {
      const value = await repositoryCall(
        'history',
        { offset },
        {
          signal: controller.signal,
        },
      )
      if (controller.signal.aborted || !host.isActive()) return
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return
      store.dispatch({
        type: 'history/more-loaded',
        repoKey: key,
        epoch,
        generation,
        requestId,
        value: value as HistoryResult,
      })
    } catch (error) {
      if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return
      store.dispatch({
        type: 'history/more-failed',
        repoKey: key,
        epoch,
        generation,
        requestId,
        failure: toFailure(error),
      })
    } finally {
      untrack()
      if (moreController === controller) moreController = null
    }
  }

  function rememberTarget(repoId: string | null): void {
    if (repoId !== null) lastTargetRepoId = repoId
  }

  function subscribe(panelId: string): void {
    const state = store.getState()
    const key = state.repository.key
    const repoId = state.repository.repoId
    if (key === null || repoId === null || !host.isActive()) return
    lastTargetRepoId = repoId
    subscribeController?.abort()
    const epoch = state.repository.epoch
    const before = state.live.subscribeRequestId
    store.dispatch({ type: 'live/subscribe-started', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) return
    if (started.live.subscribeRequestId === before) return
    const requestId = started.live.subscribeRequestId
    const controller = new AbortController()
    subscribeController = controller
    const untrack = host.track(controller)
    void (async () => {
      try {
        const result = await repositoryCall(
          'watch',
          { panel: panelId },
          {
            signal: controller.signal,
          },
        )
        if (controller.signal.aborted || !host.isActive()) return
        store.dispatch({
          type: 'live/subscribe-succeeded',
          repoKey: key,
          epoch,
          requestId,
          result: result as WatchState,
        })
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
        store.dispatch({
          type: 'live/subscribe-failed',
          repoKey: key,
          epoch,
          requestId,
          cause: error,
        })
      } finally {
        untrack()
        if (subscribeController === controller) subscribeController = null
      }
    })()
  }

  function cancelSubscription(): void {
    subscribeController?.abort()
    subscribeController = null
  }

  function suspend(): void {
    subscribeController?.abort()
    subscribeController = null
    store.dispatch({ type: 'live/suspended' })
  }

  async function refreshWorktree(key: string, epoch: number): Promise<void> {
    const state = store.getState()
    if (state.repository.key !== key || state.repository.epoch !== epoch) return
    await loadStatus({ silent: true })
  }

  async function refreshAfterReferences(key: string, epoch: number): Promise<void> {
    const state = store.getState()
    if (state.repository.key !== key || state.repository.epoch !== epoch) return
    const next = await refreshReferences()
    const afterRefs = store.getState()
    if (afterRefs.repository.key !== key || afterRefs.repository.epoch !== epoch) return
    await loadStatus({ silent: true })
    const now = store.getState()
    if (now.repository.key !== key || now.repository.epoch !== epoch) return
    const revision = next?.current?.revision
    const graph = now.history.graph
    if (revision === undefined || graph === null) return
    if (graph.some((commit) => commit.oid === revision)) return
    await loadGraph()
    const final = store.getState()
    if (final.repository.key === key && final.repository.epoch === epoch) {
      ports.scrollGraphTop?.()
    }
  }

  async function poll(panelId: string): Promise<void> {
    const state = store.getState()
    const key = state.repository.key
    if (key === null || !host.isActive() || state.live.pollInFlight) return
    const epoch = state.repository.epoch
    const before = state.live.pollRequestId
    store.dispatch({ type: 'live/poll-started', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) return
    if (!started.live.pollInFlight || started.live.pollRequestId === before) return
    const requestId = started.live.pollRequestId
    const controller = new AbortController()
    pollController = controller
    const untrack = host.track(controller)
    try {
      let result: WatchState
      try {
        result = (await repositoryCall(
          'watch',
          { panel: panelId },
          {
            signal: controller.signal,
          },
        )) as WatchState
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
        const now = store.getState()
        if (now.repository.key !== key || now.repository.epoch !== epoch) return
        store.dispatch({
          type: 'live/poll-failed',
          repoKey: key,
          epoch,
          requestId,
          cause: error,
        })
        return
      }
      if (controller.signal.aborted || !host.isActive()) return
      const now = store.getState()
      if (now.repository.key !== key || now.repository.epoch !== epoch) return
      const dispatched = store.dispatch({
        type: 'live/poll-succeeded',
        repoKey: key,
        epoch,
        requestId,
        result,
      })
      for (const effect of dispatched.effects) {
        if (effect.type === 'refresh-worktree') await refreshWorktree(key, epoch)
        else if (effect.type === 'refresh-references') await refreshAfterReferences(key, epoch)
      }
    } finally {
      untrack()
      if (pollController === controller) pollController = null
      if (host.isActive()) {
        store.dispatch({
          type: 'live/poll-finished',
          repoKey: key,
          epoch,
          requestId,
        })
      }
    }
  }

  function cancelPoll(): void {
    pollController?.abort()
    pollController = null
  }

  function branchScopeCurrent(scope: BranchReadScope): boolean {
    const state = store.getState()
    return (
      state.repository.key === scope.repoKey &&
      state.repository.epoch === scope.epoch &&
      state.branches.requestId === scope.requestId
    )
  }

  async function loadBranches(): Promise<void> {
    if (!host.isActive()) return
    const state = store.getState()
    const key = state.repository.key
    if (key === null) return
    const repoId = state.repository.repoId
    const epoch = state.repository.epoch
    branchController?.abort()
    const controller = new AbortController()
    branchController = controller
    const untrack = host.track(controller)
    let scope: BranchReadScope | null = null
    try {
      const before = store.getState().branches.requestId
      store.dispatch({ type: 'branches/load-started', repoKey: key, epoch })
      const started = store.getState()
      if (
        started.repository.key !== key ||
        started.repository.epoch !== epoch ||
        started.branches.requestId === before
      ) {
        return
      }
      // A same-key repoId refresh keeps the cached list and repositoryCall
      // recovers the renewed identity; root, epoch and request id guard staleness.
      const current: BranchReadScope = {
        repoKey: key,
        repoId,
        epoch,
        requestId: started.branches.requestId,
      }
      scope = current
      let value: BranchesResult
      try {
        value = (await repositoryCall('branches', undefined, {
          signal: controller.signal,
        })) as BranchesResult
      } catch (error) {
        if (controller.signal.aborted || !host.isActive()) return
        if (!branchScopeCurrent(current)) return
        if (isCancelledFailure(error)) {
          store.dispatch({
            type: 'branches/load-finished',
            repoKey: current.repoKey,
            requestId: current.requestId,
            epoch: current.epoch,
          })
          return
        }
        store.dispatch({
          type: 'branches/load-failed',
          repoKey: current.repoKey,
          requestId: current.requestId,
          epoch: current.epoch,
          failure: toFailure(error),
        })
        return
      }
      if (controller.signal.aborted || !host.isActive()) return
      if (!branchScopeCurrent(current)) return
      const branches = Array.isArray(value.branches) ? value.branches : []
      const remoteBranches = Array.isArray(value.remoteBranches) ? value.remoteBranches : []
      store.dispatch({
        type: 'branches/loaded',
        repoKey: current.repoKey,
        requestId: current.requestId,
        epoch: current.epoch,
        branches,
        remoteBranches,
      })
    } finally {
      untrack()
      if (branchController === controller) branchController = null
      if (scope !== null && !controller.signal.aborted && host.isActive()) {
        if (branchScopeCurrent(scope)) {
          store.dispatch({
            type: 'branches/load-finished',
            repoKey: scope.repoKey,
            requestId: scope.requestId,
            epoch: scope.epoch,
          })
        }
      }
    }
  }

  function reloadBranches(): Promise<void> {
    return loadBranches()
  }

  function resetBranches(): void {
    branchController?.abort()
    branchController = null
    store.dispatch({ type: 'branches/reset' })
  }

  function scmRoundCurrent(round: ScmListRound): boolean {
    const state = store.getState()
    return (
      state.repository.key === round.key &&
      state.repository.repoId === round.repoId &&
      state.repository.epoch === round.epoch &&
      state.scmLists.requestId === round.requestId
    )
  }

  function scmReadStopped(round: ScmListRound, controller: AbortController): boolean {
    return controller.signal.aborted || !host.isActive() || !scmRoundCurrent(round)
  }

  async function readScmBranches(round: ScmListRound, controller: AbortController): Promise<void> {
    try {
      const value = (await repositoryCall('branches', undefined, {
        signal: controller.signal,
      })) as BranchesResult
      if (scmReadStopped(round, controller)) return
      const branches = Array.isArray(value?.branches) ? value.branches : []
      const remoteBranches = Array.isArray(value?.remoteBranches) ? value.remoteBranches : []
      store.dispatch({
        type: 'scmLists/branches-loaded',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        branches,
        remoteBranches,
      })
    } catch (error) {
      if (scmReadStopped(round, controller)) return
      if (isCancelledFailure(error)) {
        store.dispatch({
          type: 'scmLists/branches-finished',
          repoKey: round.key,
          repoId: round.repoId,
          epoch: round.epoch,
          requestId: round.requestId,
        })
        return
      }
      store.dispatch({
        type: 'scmLists/branches-failed',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        failure: toFailure(error),
      })
    }
  }

  async function readScmTags(round: ScmListRound, controller: AbortController): Promise<void> {
    try {
      const value = (await repositoryCall('tags', undefined, {
        signal: controller.signal,
      })) as TagsResult
      if (scmReadStopped(round, controller)) return
      const tags = Array.isArray(value?.tags) ? value.tags : []
      store.dispatch({
        type: 'scmLists/loaded',
        key: 'tags',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        items: tags,
      })
    } catch (error) {
      if (scmReadStopped(round, controller)) return
      if (isCancelledFailure(error)) {
        store.dispatch({
          type: 'scmLists/finished',
          key: 'tags',
          repoKey: round.key,
          repoId: round.repoId,
          epoch: round.epoch,
          requestId: round.requestId,
        })
        return
      }
      store.dispatch({
        type: 'scmLists/failed',
        key: 'tags',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        failure: toFailure(error),
      })
    }
  }

  async function readScmStashes(round: ScmListRound, controller: AbortController): Promise<void> {
    try {
      const value = (await repositoryCall('stashes', undefined, {
        signal: controller.signal,
      })) as StashesResult
      if (scmReadStopped(round, controller)) return
      const stashes = Array.isArray(value?.stashes) ? value.stashes : []
      store.dispatch({
        type: 'scmLists/loaded',
        key: 'stashes',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        items: stashes,
      })
    } catch (error) {
      if (scmReadStopped(round, controller)) return
      if (isCancelledFailure(error)) {
        store.dispatch({
          type: 'scmLists/finished',
          key: 'stashes',
          repoKey: round.key,
          repoId: round.repoId,
          epoch: round.epoch,
          requestId: round.requestId,
        })
        return
      }
      store.dispatch({
        type: 'scmLists/failed',
        key: 'stashes',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        failure: toFailure(error),
      })
    }
  }

  async function readScmRemotes(round: ScmListRound, controller: AbortController): Promise<void> {
    try {
      const value = (await repositoryCall('remotes', undefined, {
        signal: controller.signal,
      })) as RemotesResult
      if (scmReadStopped(round, controller)) return
      const remotes = Array.isArray(value?.remotes) ? value.remotes : []
      store.dispatch({
        type: 'scmLists/loaded',
        key: 'remotes',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        items: remotes,
      })
    } catch (error) {
      if (scmReadStopped(round, controller)) return
      if (isCancelledFailure(error)) {
        store.dispatch({
          type: 'scmLists/finished',
          key: 'remotes',
          repoKey: round.key,
          repoId: round.repoId,
          epoch: round.epoch,
          requestId: round.requestId,
        })
        return
      }
      store.dispatch({
        type: 'scmLists/failed',
        key: 'remotes',
        repoKey: round.key,
        repoId: round.repoId,
        epoch: round.epoch,
        requestId: round.requestId,
        failure: toFailure(error),
      })
    }
  }

  function loadScmLists(effect: ReadScmListsEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    const state = store.getState()
    const key = state.repository.key
    const repoId = state.repository.repoId
    const epoch = state.repository.epoch
    if (
      effect.scope.repoKey !== key ||
      effect.scope.repoId !== repoId ||
      effect.scope.epoch !== epoch
    ) {
      return Promise.resolve()
    }
    const active = scmActive
    if (
      effect.mode === 'load' &&
      active !== null &&
      !active.controller.signal.aborted &&
      active.key === key &&
      active.repoId === repoId &&
      active.epoch === epoch
    ) {
      return active.promise
    }
    active?.controller.abort()
    scmActive = null
    const before = store.getState().scmLists.requestId
    store.dispatch({ type: 'scmLists/load-started', repoKey: key, repoId, epoch })
    const started = store.getState()
    if (
      started.repository.key !== key ||
      started.repository.repoId !== repoId ||
      started.repository.epoch !== epoch ||
      started.scmLists.requestId === before
    ) {
      return Promise.resolve()
    }
    const requestId = started.scmLists.requestId
    const controller = new AbortController()
    const untrack = host.track(controller)
    const round: ScmListRound = {
      key,
      repoId,
      epoch,
      requestId,
      controller,
      promise: Promise.resolve(),
    }
    scmActive = round
    const task = (async (): Promise<void> => {
      try {
        await Promise.all([
          readScmBranches(round, controller),
          readScmTags(round, controller),
          readScmStashes(round, controller),
          readScmRemotes(round, controller),
        ])
      } finally {
        untrack()
        if (scmActive === round) scmActive = null
      }
    })()
    round.promise = task
    return task
  }

  function reloadScmLists(): Promise<void> {
    store.dispatch({ type: 'scmLists/reload-requested' })
    const state = store.getState()
    const active = scmActive
    if (active !== null && active.requestId === state.scmLists.requestId) {
      return active.promise
    }
    return Promise.resolve()
  }

  function cancelScmLists(requestId?: number): void {
    const active = scmActive
    if (active === null) return
    if (requestId !== undefined && active.requestId !== requestId) return
    scmActive = null
    active.controller.abort()
  }

  function syncReadCurrent(requestId: number): boolean {
    const state = store.getState()
    return state.repositorySync.requestId === requestId && state.repositorySync.loading
  }

  function loadRepositorySyncStates(effect: ReadRepositorySyncStatesEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    if (!syncReadCurrent(effect.requestId)) return Promise.resolve()
    const sessionCall = ports.sessionCall
    if (sessionCall === null) {
      store.dispatch({ type: 'repository-sync/load-finished', requestId: effect.requestId })
      return Promise.resolve()
    }
    syncActive?.controller.abort()
    const controller = new AbortController()
    const entry: SyncStateRead = {
      requestId: effect.requestId,
      repoIds: [...effect.repoIds],
      controller,
    }
    syncActive = entry
    const untrack = host.trackLifetime(controller)
    return (async (): Promise<void> => {
      try {
        let value: RepositorySyncStatesResult
        try {
          value = (await sessionCall(
            'repository-sync-states',
            { repoIds: [...entry.repoIds] },
            { signal: controller.signal },
          )) as RepositorySyncStatesResult
        } catch (error) {
          if (controller.signal.aborted || !host.isActive()) return
          if (!syncReadCurrent(entry.requestId)) return
          if (isCancelledFailure(error)) {
            store.dispatch({
              type: 'repository-sync/load-finished',
              requestId: entry.requestId,
            })
            return
          }
          store.dispatch({ type: 'repository-sync/load-failed', requestId: entry.requestId })
          return
        }
        if (controller.signal.aborted || !host.isActive()) return
        if (!syncReadCurrent(entry.requestId)) return
        const actions = Array.isArray(value?.actions) ? value.actions : []
        store.dispatch({
          type: 'repository-sync/loaded',
          requestId: entry.requestId,
          actions,
        })
      } finally {
        untrack()
        if (syncActive === entry) syncActive = null
      }
    })()
  }

  function cancelRepositorySync(requestId?: number): void {
    const active = syncActive
    if (active === null) return
    if (requestId !== undefined && active.requestId !== requestId) return
    syncActive = null
    active.controller.abort()
  }

  function cancelCommitDetails(requestId?: number): void {
    const active = detailsActive
    if (active === null) return
    if (requestId !== undefined && active.requestId !== requestId) return
    detailsActive = null
    active.controller.abort()
  }

  function loadCommitDetails(effect: ReadCommitDetailsEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    const state = store.getState()
    if (
      state.repository.key !== effect.scope.repoKey ||
      state.repository.repoId !== effect.scope.repoId ||
      state.repository.epoch !== effect.scope.epoch ||
      state.details.selectionId !== effect.selectionId ||
      state.details.requestId !== effect.requestId ||
      !state.details.loading
    ) {
      return Promise.resolve()
    }
    if (detailsActive !== null && detailsActive.requestId === effect.requestId) {
      return detailsActive.promise
    }
    detailsActive?.controller.abort()
    const controller = new AbortController()
    const active: DetailsRead = {
      requestId: effect.requestId,
      controller,
      promise: Promise.resolve(),
    }
    detailsActive = active
    const untrack = host.track(controller)
    const task = (async (): Promise<void> => {
      try {
        let value: unknown
        try {
          value = await repositoryCall(
            'commit-details',
            { oid: effect.oid },
            { signal: controller.signal },
          )
        } catch (error) {
          if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
          const now = store.getState()
          if (
            now.repository.key !== effect.scope.repoKey ||
            now.repository.epoch !== effect.scope.epoch ||
            now.details.selectionId !== effect.selectionId ||
            now.details.requestId !== effect.requestId ||
            !now.details.loading
          ) {
            return
          }
          store.dispatch({
            type: 'commit-details/failed',
            repoKey: effect.scope.repoKey,
            epoch: effect.scope.epoch,
            selectionId: effect.selectionId,
            requestId: effect.requestId,
            failure: toFailure(error),
          })
          return
        }
        if (controller.signal.aborted || !host.isActive()) return
        const now = store.getState()
        if (
          now.repository.key !== effect.scope.repoKey ||
          now.repository.epoch !== effect.scope.epoch ||
          now.details.selectionId !== effect.selectionId ||
          now.details.requestId !== effect.requestId ||
          !now.details.loading
        ) {
          return
        }
        const answer = value as {
          readonly commit?: CommitDetailsCommit | null
          readonly files?: readonly ChangedFile[]
          readonly truncated?: unknown
        } | null
        store.dispatch({
          type: 'commit-details/loaded',
          repoKey: effect.scope.repoKey,
          epoch: effect.scope.epoch,
          selectionId: effect.selectionId,
          requestId: effect.requestId,
          commit: answer?.commit ?? null,
          files: Array.isArray(answer?.files) ? answer.files : [],
          truncated: answer?.truncated === true,
        })
      } finally {
        untrack()
        if (detailsActive === active) detailsActive = null
      }
    })()
    active.promise = task
    return task
  }

  function expansionReadCurrent(effect: ReadCommitExpansionEffect): boolean {
    const state = store.getState()
    const entry = state.expansion.expanded.get(effect.oid)
    return (
      state.repository.key === effect.scope.repoKey &&
      state.repository.repoId === effect.scope.repoId &&
      state.repository.epoch === effect.scope.epoch &&
      entry !== undefined &&
      entry.requestId === effect.requestId &&
      entry.loading
    )
  }

  function expansionResultCurrent(
    oid: string,
    repoKey: string | null,
    epoch: number,
    requestId: number,
  ): boolean {
    const state = store.getState()
    if (state.repository.key !== repoKey) return false
    if (state.repository.epoch !== epoch) return false
    const entry = state.expansion.expanded.get(oid)
    return entry !== undefined && entry.requestId === requestId && entry.loading
  }

  function cancelCommitExpansion(oid: string, requestId?: number): void {
    const active = expansionActive.get(oid)
    if (active === undefined) return
    if (requestId !== undefined && active.requestId !== requestId) return
    expansionActive.delete(oid)
    active.controller.abort()
  }

  function cancelAllCommitExpansions(): void {
    for (const active of expansionActive.values()) active.controller.abort()
    expansionActive.clear()
  }

  function loadCommitExpansion(effect: ReadCommitExpansionEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    if (!expansionReadCurrent(effect)) return Promise.resolve()
    const active = expansionActive.get(effect.oid)
    if (active !== undefined && active.requestId === effect.requestId) {
      return active.promise
    }
    active?.controller.abort()
    const controller = new AbortController()
    const current: ExpansionRead = {
      requestId: effect.requestId,
      controller,
      promise: Promise.resolve(),
    }
    expansionActive.set(effect.oid, current)
    const untrack = host.track(controller)
    const task = (async (): Promise<void> => {
      try {
        let value: unknown
        try {
          value = await repositoryCall(
            'commit-details',
            { oid: effect.oid },
            { signal: controller.signal },
          )
        } catch (error) {
          if (controller.signal.aborted || isCancelledFailure(error) || !host.isActive()) return
          if (
            !expansionResultCurrent(
              effect.oid,
              effect.scope.repoKey,
              effect.scope.epoch,
              effect.requestId,
            )
          ) {
            return
          }
          store.dispatch({
            type: 'expansion/load-failed',
            repoKey: effect.scope.repoKey,
            oid: effect.oid,
            requestId: effect.requestId,
            epoch: effect.scope.epoch,
            failure: toFailure(error),
          })
          return
        }
        if (controller.signal.aborted || !host.isActive()) return
        if (
          !expansionResultCurrent(
            effect.oid,
            effect.scope.repoKey,
            effect.scope.epoch,
            effect.requestId,
          )
        ) {
          return
        }
        const answer = value as {
          readonly files?: readonly ChangedFile[]
          readonly truncated?: unknown
        } | null
        const files = sortChangeEntries(Array.isArray(answer?.files) ? answer.files : []).map(
          (file): CommitFileRow => ({ ...file, kind: 'commit' }),
        )
        store.dispatch({
          type: 'expansion/load-succeeded',
          repoKey: effect.scope.repoKey,
          oid: effect.oid,
          requestId: effect.requestId,
          epoch: effect.scope.epoch,
          files,
          truncated: answer?.truncated === true,
        })
      } finally {
        untrack()
        if (expansionActive.get(effect.oid) === current) expansionActive.delete(effect.oid)
      }
    })()
    current.promise = task
    return task
  }

  function cancelOutputRead(channel: OutputChannel): void {
    const active = outputControllers.get(channel)
    if (active === undefined) return
    outputControllers.delete(channel)
    active.controller.abort()
  }

  function readOutput(effect: ReadOutputEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    const state = store.getState()
    const slice = state.output[effect.channel]
    if (
      slice.requestId !== effect.requestId ||
      !slice.inFlight ||
      slice.clearing ||
      slice.cursor !== effect.cursor
    ) {
      return Promise.resolve()
    }
    const current = outputControllers.get(effect.channel)
    if (current !== undefined && current.requestId === effect.requestId) {
      return current.promise
    }
    cancelOutputRead(effect.channel)
    const controller = new AbortController()
    const active: OutputRead = {
      requestId: effect.requestId,
      controller,
      promise: Promise.resolve(),
    }
    outputControllers.set(effect.channel, active)
    const untrack = host.trackLifetime(controller)
    const task = (async (): Promise<void> => {
      try {
        let value: unknown
        try {
          value = await sessionCall(
            'output',
            { since: effect.cursor, channel: effect.channel },
            { signal: controller.signal },
          )
        } catch (error) {
          if (controller.signal.aborted || !host.isActive()) return
          const now = store.getState().output[effect.channel]
          if (now.requestId !== effect.requestId || !now.inFlight) return
          if (isCancelledFailure(error)) {
            store.dispatch({
              type: 'output/load-cancelled',
              channel: effect.channel,
              requestId: effect.requestId,
            })
            return
          }
          store.dispatch({
            type: 'output/load-failed',
            channel: effect.channel,
            requestId: effect.requestId,
            failure: toFailure(error),
          })
          return
        }
        if (controller.signal.aborted || !host.isActive()) return
        const now = store.getState().output[effect.channel]
        if (now.requestId !== effect.requestId || !now.inFlight || now.clearing) return
        const answer = value as {
          readonly entries?: readonly OutputEntry[]
          readonly cursor?: unknown
          readonly truncated?: unknown
        } | null
        const cursor = typeof answer?.cursor === 'number' ? answer.cursor : undefined
        store.dispatch({
          type: 'output/loaded',
          channel: effect.channel,
          requestId: effect.requestId,
          entries: Array.isArray(answer?.entries) ? answer.entries : [],
          truncated: answer?.truncated === true,
          ...(cursor === undefined ? {} : { cursor }),
        })
      } finally {
        untrack()
        if (outputControllers.get(effect.channel) === active) {
          outputControllers.delete(effect.channel)
        }
      }
    })()
    active.promise = task
    return task
  }

  function clearOutput(effect: ClearOutputEffect): Promise<void> {
    if (!host.isActive()) return Promise.resolve()
    const state = store.getState()
    const slice = state.output[effect.channel]
    if (!slice.clearing || slice.clearId !== effect.clearId) return Promise.resolve()
    const current = outputClearActive.get(effect.channel)
    if (current !== undefined && current.clearId === effect.clearId) {
      return current.promise
    }
    const active: { readonly clearId: number; promise: Promise<void> } = {
      clearId: effect.clearId,
      promise: Promise.resolve(),
    }
    outputClearActive.set(effect.channel, active)
    const task = (async (): Promise<void> => {
      try {
        try {
          await sessionCall('clear-output', { channel: effect.channel })
          if (!host.isActive()) return
          const now = store.getState().output[effect.channel]
          if (!now.clearing || now.clearId !== effect.clearId) return
          store.dispatch({
            type: 'output/cleared',
            channel: effect.channel,
            clearId: effect.clearId,
          })
        } catch (error) {
          if (!host.isActive()) return
          const now = store.getState().output[effect.channel]
          if (!now.clearing || now.clearId !== effect.clearId) return
          store.dispatch({
            type: 'output/clear-failed',
            channel: effect.channel,
            clearId: effect.clearId,
            failure: toFailure(error),
          })
        }
      } finally {
        if (outputClearActive.get(effect.channel) === active) {
          outputClearActive.delete(effect.channel)
        }
      }
    })()
    active.promise = task
    return task
  }

  function startOutputPoll(effect: StartOutputPollEffect): void {
    if (!host.isActive()) return
    const state = store.getState()
    if (state.output.pollChannel !== effect.channel || state.output.pollId !== effect.pollId) {
      return
    }
    const existing = outputPolls.get(effect.channel)
    if (existing !== undefined) clearInterval(existing.timer)
    const timer = setInterval(() => {
      if (!host.isActive()) return
      const now = store.getState()
      if (now.output.pollChannel !== effect.channel || now.output.pollId !== effect.pollId) {
        return
      }
      store.dispatch({
        type: 'output/poll-tick',
        channel: effect.channel,
        pollId: effect.pollId,
      })
    }, OUTPUT_POLL_INTERVAL_MS)
    outputPolls.set(effect.channel, { pollId: effect.pollId, timer })
  }

  function stopOutputPoll(effect: StopOutputPollEffect): void {
    const existing = outputPolls.get(effect.channel)
    if (existing !== undefined && existing.pollId !== effect.pollId) return
    if (existing !== undefined) {
      clearInterval(existing.timer)
      outputPolls.delete(effect.channel)
    }
    cancelOutputRead(effect.channel)
  }

  function settleRemote(event: PanelEvent): void {
    // Only result transitions can ask for a write (a single-remote publish);
    // the panel runtime's side-effect listener ignores write-command effects,
    // so the read service starts it explicitly.
    const transition = store.dispatch(event)
    for (const effect of transition.effects) {
      if (effect.type === 'write-command') host.startWrite(effect)
    }
  }

  function readRemote(): Promise<RemoteRead> {
    if (!host.isActive()) return Promise.resolve({ list: null, failure: null })
    const state = store.getState()
    const key = state.repository.key
    const repoId = state.repository.repoId
    if (key === null || repoId === null) {
      return Promise.resolve({ list: null, failure: null })
    }
    const epoch = state.repository.epoch
    const active = remoteActive
    if (active !== null && active.key === key && active.epoch === epoch) {
      return active.promise
    }
    if (active !== null) {
      active.controller.abort()
      remoteActive = null
    }
    const before = store.getState().remote.requestId
    store.dispatch({ type: 'remote/load-started', repoKey: key, epoch })
    const started = store.getState()
    if (started.repository.key !== key || started.repository.epoch !== epoch) {
      return Promise.resolve({ list: null, failure: null })
    }
    if (started.remote.requestId === before) {
      return Promise.resolve({ list: null, failure: null })
    }
    const requestId = started.remote.requestId
    const controller = new AbortController()
    const untrack = host.track(controller)
    const entry: {
      readonly key: string
      readonly epoch: number
      readonly controller: AbortController
      promise: Promise<RemoteRead>
    } = {
      key,
      epoch,
      controller,
      promise: Promise.resolve({ list: null, failure: null }),
    }
    const task = (async (): Promise<RemoteRead> => {
      try {
        const value = (await repositoryCall('remotes', undefined, {
          signal: controller.signal,
        })) as RemotesResult
        if (controller.signal.aborted || !host.isActive()) {
          return { list: null, failure: null }
        }
        const list = Array.isArray(value.remotes) ? value.remotes : []
        settleRemote({
          type: 'remote/loaded',
          repoKey: key,
          epoch,
          requestId,
          remotes: list,
        })
        return { list, failure: null }
      } catch (error) {
        if (controller.signal.aborted || !host.isActive()) {
          return { list: null, failure: null }
        }
        if (isCancelledFailure(error)) {
          settleRemote({
            type: 'remote/load-finished',
            repoKey: key,
            epoch,
            requestId,
          })
          return { list: null, failure: null }
        }
        const raw = toFailure(error)
        const failure: Failure = raw.message === undefined ? { code: 'remotes' } : raw
        settleRemote({
          type: 'remote/load-failed',
          repoKey: key,
          epoch,
          requestId,
          failure,
        })
        return { list: null, failure }
      } finally {
        untrack()
        if (remoteActive?.promise === entry.promise) remoteActive = null
      }
    })()
    entry.promise = task
    remoteActive = entry
    return task
  }

  function ensureRemote(): Promise<RemoteRead> {
    const state = store.getState()
    const key = state.repository.key
    if (key === null || state.repository.repoId === null) {
      return Promise.resolve({ list: null, failure: null })
    }
    const epoch = state.repository.epoch
    if (
      state.remote.generation === epoch &&
      (state.remote.remotes !== null || state.remote.failure !== null)
    ) {
      return Promise.resolve({
        list: state.remote.remotes === null ? null : [...state.remote.remotes],
        failure: state.remote.failure,
      })
    }
    return readRemote()
  }

  async function release(panelId: string): Promise<void> {
    const repoId = lastTargetRepoId
    lastTargetRepoId = null
    const sessionCall = ports.sessionCall
    if (repoId === null || sessionCall === null) return
    try {
      await sessionCall('unwatch', { panel: panelId, repoId })
    } catch (error) {
      if (!isCancelledFailure(error)) {
        console.warn(
          '[git-sidepanel] the repository watcher subscription could not be released',
          error,
        )
      }
    }
  }

  function handleEffect(effect: PanelEffect): void {
    if (effect.type === 'read-remotes') {
      const state = store.getState()
      if (
        state.repository.key !== effect.scope.repoKey ||
        state.repository.epoch !== effect.scope.epoch
      ) {
        return
      }
      if (effect.mode === 'ensure') void ensureRemote()
      else void readRemote()
    } else if (effect.type === 'notify') {
      const notify = ports.notify
      if (notify === null) return
      const translate = ports.translate
      const message =
        translate === null
          ? effect.notice
          : effect.params === undefined
            ? translate(effect.notice)
            : translate(effect.notice, effect.params)
      if (effect.action === undefined) {
        notify(message, effect.success)
        return
      }
      const action = effect.action
      const label = translate === null ? action.labelKey : translate(action.labelKey)
      notify(message, effect.success, {
        label,
        run: () => {
          store.dispatch(action.event)
        },
      })
    } else if (effect.type === 'warn-watch-fallback') {
      console.warn(
        '[git-sidepanel] live updates are unavailable; falling back to polling',
        effect.cause,
      )
    } else if (effect.type === 'read-branches') {
      const state = store.getState()
      if (
        state.repository.key !== effect.scope.repoKey ||
        state.repository.epoch !== effect.scope.epoch
      ) {
        return
      }
      void loadBranches()
    } else if (effect.type === 'read-scm-lists') {
      const state = store.getState()
      if (
        state.repository.key !== effect.scope.repoKey ||
        state.repository.repoId !== effect.scope.repoId ||
        state.repository.epoch !== effect.scope.epoch
      ) {
        return
      }
      void loadScmLists(effect)
    } else if (effect.type === 'cancel-scm-lists') {
      cancelScmLists(effect.requestId)
    } else if (effect.type === 'read-repository-sync-states') {
      void loadRepositorySyncStates(effect)
    } else if (effect.type === 'cancel-repository-sync-states') {
      cancelRepositorySync(effect.requestId)
    } else if (effect.type === 'read-workspace-status') {
      void loadWorkspaceStatus(effect.repoKey)
    } else if (effect.type === 'cancel-workspace-status') {
      cancelWorkspaceStatus(effect.repoKeys)
    } else if (effect.type === 'read-commit-details') {
      void loadCommitDetails(effect)
    } else if (effect.type === 'cancel-commit-details') {
      cancelCommitDetails(effect.requestId)
    } else if (effect.type === 'read-commit-expansion') {
      void loadCommitExpansion(effect)
    } else if (effect.type === 'cancel-commit-expansion') {
      cancelCommitExpansion(effect.oid, effect.requestId)
    } else if (effect.type === 'cancel-all-commit-expansions') {
      cancelAllCommitExpansions()
    } else if (effect.type === 'read-output') {
      void readOutput(effect)
    } else if (effect.type === 'cancel-output-read') {
      cancelOutputRead(effect.channel)
    } else if (effect.type === 'start-output-poll') {
      startOutputPoll(effect)
    } else if (effect.type === 'stop-output-poll') {
      stopOutputPoll(effect)
    } else if (effect.type === 'clear-output') {
      void clearOutput(effect)
    }
  }

  function dispose(): void {
    activeStatus = null
    discoveryController = null
    graphController = null
    referencesController = null
    moreController = null
    subscribeController = null
    pollController = null
    branchController?.abort()
    branchController = null
    scmActive?.controller.abort()
    scmActive = null
    syncActive?.controller.abort()
    syncActive = null
    remoteActive?.controller.abort()
    remoteActive = null
    detailsActive?.controller.abort()
    detailsActive = null
    for (const active of expansionActive.values()) active.controller.abort()
    expansionActive.clear()
    for (const active of outputControllers.values()) active.controller.abort()
    outputControllers.clear()
    outputClearActive.clear()
    for (const poll of outputPolls.values()) clearInterval(poll.timer)
    outputPolls.clear()
    for (const active of workspaceStatusActive.values()) {
      active.queued = null
      active.controller?.abort()
    }
    workspaceStatusActive.clear()
    recoveries.clear()
  }

  return {
    repositoryCall,
    repositoryCallFor,
    sessionCall,
    notify(text, success, action) {
      ports.notify?.(text, success, action)
    },
    configure(patch) {
      if (patch.sessionCall !== undefined) ports.sessionCall = patch.sessionCall
      if (patch.notify !== undefined) ports.notify = patch.notify
      if (patch.translate !== undefined) ports.translate = patch.translate
      if (patch.scrollGraphTop !== undefined) ports.scrollGraphTop = patch.scrollGraphTop
    },
    handleEffect,
    dispose,
    discovery: {
      reload: reloadDiscovery,
      select(repoId) {
        store.dispatch({ type: 'discovery/select-requested', repoId })
      },
      selectMany(repoKeys, activeKey) {
        store.dispatch({
          type: 'discovery/selection-requested',
          repoKeys: [...repoKeys],
          activeKey,
        })
      },
    },
    status: {
      loadStatus,
      setFailure(failure) {
        store.dispatch({ type: 'status/failure-set', failure })
      },
    },
    history: {
      loadGraph,
      reloadHistory,
      refreshReferences,
      loadMore,
    },
    live: {
      rememberTarget,
      subscribe,
      cancelSubscription,
      suspend,
      poll,
      cancelPoll,
      release,
    },
    remote: {
      read: readRemote,
      ensure: ensureRemote,
    },
    branches: {
      load: loadBranches,
      reload: reloadBranches,
      reset: resetBranches,
    },
    scmLists: {
      load: loadScmLists,
      reload: reloadScmLists,
      cancel: cancelScmLists,
    },
    repositorySync: {
      load: loadRepositorySyncStates,
      cancel: cancelRepositorySync,
    },
    workspace: {
      load: loadWorkspaceStatus,
      cancel(repoKey) {
        cancelWorkspaceStatus([repoKey])
      },
      cancelMany: cancelWorkspaceStatus,
    },
    details: {
      load: loadCommitDetails,
      cancel: cancelCommitDetails,
    },
    expansion: {
      load: loadCommitExpansion,
      cancel: cancelCommitExpansion,
      cancelAll: cancelAllCommitExpansions,
    },
    output: {
      read: readOutput,
      clear: clearOutput,
      cancelRead: cancelOutputRead,
      startPoll: startOutputPoll,
      stopPoll: stopOutputPoll,
    },
  }
}
