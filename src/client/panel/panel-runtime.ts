/**
 * Panel effect runtime: owns effect execution, request abort tracking,
 * unmount disposal and scope-checked result dispatch. It never mutates state
 * directly; every state change goes through the store's dispatch.
 */

import type { Failure } from '../types/domain.ts'
import type {
  EffectScope,
  PanelEffect,
  PanelEvent,
  PanelState,
  TransitionResult,
} from './panel-model.ts'
import { canStartWrite } from './panel-model.ts'
import type { PanelReadRuntime } from './panel-read-runtime.ts'
import { createPanelReadRuntime } from './panel-read-runtime.ts'
import type { PanelStore } from './panel-store.ts'
import { createPanelStore } from './panel-store.ts'
import type { PanelWriteRuntime } from './panel-write-runtime.ts'
import { createPanelWriteRuntime } from './panel-write-runtime.ts'

/** Handle of one write that holds the busy lock. */
export interface OperationHandle {
  /** Busy lock id of the operation. */
  readonly operationId: number
  /** Repository generation the operation started in. */
  readonly epoch: number
  /** Canonical root at start time. */
  readonly repoKey: string | null
  /** Host identity at start time. */
  readonly repoId: string | null
}

/** Runtime services the panel hooks use. */
export interface PanelRuntime {
  /** The panel store. */
  readonly store: PanelStore
  /** Read-path services owning RPC calls, aborts and promise queues. */
  readonly reads: PanelReadRuntime
  /** Write-path services owning command execution and suggestion requests. */
  readonly writes: PanelWriteRuntime
  /**
   * Atomically take the busy lock for one write.
   * @param name - operation name shown while it runs.
   * @returns the operation handle, or null while another write runs.
   */
  beginOperation(name: string): OperationHandle | null
  /**
   * Record a failure for one running operation.
   * @param handle - operation handle.
   * @param failure - failure to show.
   */
  failOperation(handle: OperationHandle, failure: Failure): void
  /**
   * Release the busy lock of one operation.
   * @param handle - operation handle.
   */
  finishOperation(handle: OperationHandle): void
  /**
   * Dispatch an async result only when its repository generation still matches.
   * @param scope - scope the request was issued for.
   * @param event - result event to dispatch.
   * @returns whether the event was dispatched.
   */
  dispatchResult(scope: EffectScope, event: PanelEvent): boolean
  /**
   * Track one AbortController for the current repository generation.
   * @param controller - controller of an in-flight request.
   * @returns untrack callback.
   */
  track(controller: AbortController): () => void
  /** Re-enable the runtime after a mount effect runs again. */
  activate(): void
  /** Abort tracked work and stop accepting results until activated again. */
  dispose(): void
}

/** Options of {@link createPanelRuntime}. */
export interface CreatePanelRuntimeOptions {
  /** Initial panel state. */
  readonly initialState?: PanelState
  /** Called synchronously after every committed transition. */
  readonly onState?: (state: PanelState) => void
}

interface TrackedController {
  readonly controller: AbortController
  /** Repository generation the controller belongs to, or null for lifetime scope. */
  readonly epoch: number | null
}

/**
 * Create the runtime and its store.
 * @param options - initial state and transition observer.
 * @returns the runtime.
 */
export function createPanelRuntime(options: CreatePanelRuntimeOptions = {}): PanelRuntime {
  const tracked = new Set<TrackedController>()
  let disposed = false
  let reads: PanelReadRuntime | null = null
  let writes: PanelWriteRuntime | null = null

  const abortStale = (epoch: number): void => {
    for (const entry of [...tracked]) {
      if (entry.epoch !== null && entry.epoch !== epoch) {
        tracked.delete(entry)
        entry.controller.abort()
      }
    }
  }

  const handleEffects = (effects: readonly PanelEffect[]): void => {
    for (const effect of effects) {
      if (effect.type === 'invalidate-stale') abortStale(effect.scope.epoch)
      else if (effect.type === 'abort-suggestion') writes?.abortSuggestion(effect.requestId)
      else if (
        effect.type === 'notify' ||
        effect.type === 'warn-watch-fallback' ||
        effect.type === 'read-remotes' ||
        effect.type === 'read-branches' ||
        effect.type === 'read-scm-lists' ||
        effect.type === 'cancel-scm-lists' ||
        effect.type === 'read-repository-sync-states' ||
        effect.type === 'cancel-repository-sync-states' ||
        effect.type === 'read-workspace-status' ||
        effect.type === 'cancel-workspace-status' ||
        effect.type === 'read-commit-details' ||
        effect.type === 'cancel-commit-details' ||
        effect.type === 'read-commit-expansion' ||
        effect.type === 'cancel-commit-expansion' ||
        effect.type === 'cancel-all-commit-expansions' ||
        effect.type === 'read-output' ||
        effect.type === 'cancel-output-read' ||
        effect.type === 'start-output-poll' ||
        effect.type === 'stop-output-poll' ||
        effect.type === 'clear-output'
      ) {
        reads?.handleEffect(effect)
      }
    }
  }

  const store = createPanelStore({
    ...(options.initialState === undefined ? {} : { initialState: options.initialState }),
    ...(options.onState === undefined ? {} : { onState: options.onState }),
    onEffects: handleEffects,
  })

  const trackLifetime = (controller: AbortController): (() => void) => {
    if (disposed) {
      controller.abort()
      return () => {}
    }
    const entry: TrackedController = { controller, epoch: null }
    tracked.add(entry)
    return () => {
      tracked.delete(entry)
    }
  }

  const track = (controller: AbortController): (() => void) => {
    if (disposed) {
      controller.abort()
      return () => {}
    }
    const entry: TrackedController = {
      controller,
      epoch: store.getState().repository.epoch,
    }
    tracked.add(entry)
    return () => {
      tracked.delete(entry)
    }
  }

  const dispatchScoped = (scope: EffectScope, event: PanelEvent): TransitionResult | null => {
    if (disposed) return null
    const state = store.getState()
    if (state.repository.epoch !== scope.epoch) return null
    if (scope.repoKey === null) {
      if (state.repository.key !== null) return null
    } else if (state.repository.key !== scope.repoKey) {
      if (
        !state.discovery.selectedKeys.includes(scope.repoKey) ||
        !state.discovery.repositories.some((entry) => entry.root === scope.repoKey)
      ) {
        return null
      }
    }
    return store.dispatch(event)
  }

  const beginOperation = (name: string): OperationHandle | null => {
    if (disposed) return null
    const stateBefore = store.getState()
    if (!canStartWrite(stateBefore)) return null
    const before = stateBefore.changes.lastOperationId
    store.dispatch({ type: 'changes/operation-start', name })
    const state = store.getState()
    const busy = state.changes.busy
    if (busy === null || busy.id === before) return null
    return {
      operationId: busy.id,
      epoch: busy.epoch,
      repoKey: state.repository.key,
      repoId: state.repository.repoId,
    }
  }

  reads = createPanelReadRuntime({
    store,
    isActive: () => !disposed,
    track,
    trackLifetime,
    startWrite: (effect) => {
      void writes?.start(effect)
    },
  })

  const readRuntime = reads
  writes = createPanelWriteRuntime({
    store,
    isActive: () => !disposed,
    repositoryCallFor: (repoKey) => readRuntime.repositoryCallFor(repoKey),
    sessionCall: readRuntime.sessionCall,
    loadStatus: (statusOptions) => readRuntime.status.loadStatus(statusOptions),
    loadWorkspaceStatus: (repoKey, statusOptions) =>
      readRuntime.workspace.load(repoKey, statusOptions),
    loadGraph: () => readRuntime.history.reloadHistory(),
    track,
    dispatchScoped,
    resetBranches: () => {
      readRuntime.branches.reset()
    },
    reloadBranches: () => readRuntime.branches.reload(),
    loadRemotes: async () => {
      await readRuntime.remote.read()
    },
    reloadRepositories: async (reloadOptions) => {
      await readRuntime.discovery.reload(reloadOptions ?? {})
    },
  })

  return {
    store,
    reads,
    writes,
    beginOperation,
    failOperation(handle, failure) {
      if (disposed) return
      store.dispatch({
        type: 'changes/write-failed',
        operationId: handle.operationId,
        epoch: handle.epoch,
        failure,
      })
    },
    finishOperation(handle) {
      if (disposed) return
      store.dispatch({
        type: 'changes/operation-finished',
        operationId: handle.operationId,
        epoch: handle.epoch,
      })
    },
    dispatchResult(scope, event) {
      return dispatchScoped(scope, event) !== null
    },
    track,
    activate() {
      disposed = false
    },
    dispose() {
      disposed = true
      writes?.dispose()
      reads?.dispose()
      for (const entry of [...tracked]) {
        tracked.delete(entry)
        entry.controller.abort()
      }
    },
  }
}
