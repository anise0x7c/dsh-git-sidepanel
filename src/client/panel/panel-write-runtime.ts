/**
 * Write-path runtime: executes the pure model's write effects, owns the
 * per-operation promise bookkeeping and the in-flight commit-message
 * suggestion controllers, and forwards results only for the current scope.
 *
 * The model decides every command guard, confirmation mapping, success state
 * change and follow-up chain. This service translates the abstract commands
 * into Host RPC calls, awaits the read refreshes the model asks for before the
 * busy lock is released, and never decides what a write should do.
 */

import { toFailure } from '../data/caller.ts'
import type { RepositoryCall, SessionCall } from '../types/domain.ts'
import type {
  EffectScope,
  PanelEffect,
  PanelEvent,
  TransitionResult,
  WriteCommand,
  WriteScope,
} from './panel-model.ts'
import type { PanelStore } from './panel-store.ts'

/** Upper bound of one generation request; the Host gives up after 60 s. */
export const SUGGEST_TIMEOUT_MS = 75_000

/** Runtime primitives the write service uses. */
export interface PanelWriteHost {
  /** The panel store every transition commits to. */
  readonly store: PanelStore
  /** Whether the runtime is active; false after dispose and before activate. */
  isActive(): boolean
  /** Stable repository-scoped Host caller with identity recovery. */
  readonly repositoryCall: RepositoryCall
  /** Session-addressed Host caller for clone and creation writes. */
  readonly sessionCall: SessionCall
  /** Serialized silent status refresh owned by the read runtime. */
  loadStatus(options?: { readonly silent?: boolean }): Promise<void>
  /** History refresh that also returns the graph pane to the top. */
  loadGraph(): Promise<void>
  /** Track one controller until the next repository generation or disposal. */
  track(controller: AbortController): () => void
  /** Dispatch an event only while its repository key and epoch are current. */
  dispatchScoped(scope: EffectScope, event: PanelEvent): TransitionResult | null
  /** Invalidate the cached branch list after a successful write. */
  resetBranches(): void
  /** Reload the branch list in place after a successful write. */
  reloadBranches(): Promise<void>
  /** Reload the configured remote list owned by the read runtime. */
  loadRemotes(): Promise<void>
  /** Reload repository discovery after a clone or creation. */
  reloadRepositories(options?: { readonly prefer?: string }): Promise<void>
}

/** Write-path services attached to one panel runtime. */
export interface PanelWriteRuntime {
  /**
   * Dispatch one write intent (or suggestion offer) and run the write effect
   * its transition asked for. Resolves with the primary command's result, or
   * undefined when the intent was rejected or the write failed.
   */
  request(event: PanelEvent): Promise<unknown | undefined>
  /** Start one primary write effect a read transition asked for. */
  start(effect: {
    readonly scope: WriteScope
    readonly command: WriteCommand
  }): Promise<unknown | undefined>
  /** Settle pending promises and abort suggestion controllers on disposal. */
  dispose(): void
}

interface PendingOperation {
  readonly resolve: (value: unknown) => void
  result: unknown
  resultReady: boolean
  failed: boolean
  settled: boolean
}

/**
 * Create the write-path runtime service.
 * @param host - store, caller, refresh and presentation ports.
 * @returns the write service.
 */
export function createPanelWriteRuntime(host: PanelWriteHost): PanelWriteRuntime {
  const pending = new Map<number, PendingOperation>()
  const suggestions = new Map<number, AbortController>()

  const settle = (operationId: number, value: unknown): void => {
    const entry = pending.get(operationId)
    if (entry === undefined) return
    pending.delete(operationId)
    entry.settled = true
    entry.resolve(value)
  }

  const isScopeCurrent = (scope: EffectScope): boolean => {
    const state = host.store.getState()
    return state.repository.key === scope.repoKey && state.repository.epoch === scope.epoch
  }

  const invokeCommand = (command: WriteCommand): Promise<unknown> => {
    switch (command.kind) {
      case 'stage':
        return host.repositoryCall('stage', { entries: [...command.entries] })
      case 'unstage':
        return host.repositoryCall('unstage', { entries: [...command.entries] })
      case 'ignore':
        return host.repositoryCall('ignore', { path: command.path })
      case 'discard':
        return host.repositoryCall('discard', {
          side: command.side,
          entries: [...command.entries],
        })
      case 'commit':
        return host.repositoryCall('commit', {
          message: command.message,
          ...(command.stageAll ? { stageAll: true } : {}),
          ...(command.amend ? { amend: true } : {}),
          ...(command.signoff ? { signoff: true } : {}),
        })
      case 'undo-commit':
        return host.repositoryCall('undo-commit')
      case 'stash-drop':
        return host.repositoryCall('stash-drop', { ref: command.ref })
      case 'stash-drop-all':
        return host.repositoryCall('stash-drop-all')
      case 'stash': {
        if (command.includeUntracked) {
          return host.repositoryCall('stash', { includeUntracked: true })
        }
        if (command.staged) {
          return host.repositoryCall('stash', { staged: true })
        }
        return host.repositoryCall('stash')
      }
      case 'stash-apply':
        return command.ref === null
          ? host.repositoryCall('stash-apply')
          : host.repositoryCall('stash-apply', { ref: command.ref })
      case 'stash-pop':
        return command.ref === null
          ? host.repositoryCall('stash-pop')
          : host.repositoryCall('stash-pop', { ref: command.ref })
      case 'merge':
        return host.repositoryCall('merge', { ref: command.ref })
      case 'rebase':
        return host.repositoryCall('rebase', { ref: command.ref })
      case 'rebase-abort':
        return host.repositoryCall('rebase-abort')
      case 'fetch-prune':
        return host.repositoryCall('fetch-prune')
      case 'fetch-all':
        return host.repositoryCall('fetch-all')
      case 'pull-from':
        return host.repositoryCall('pull-from', {
          remote: command.remote,
          branch: command.branch,
        })
      case 'push-to':
        return host.repositoryCall('push-to', { remote: command.remote })
      case 'push-tags':
        return host.repositoryCall('push-tags')
      case 'delete-tag':
        return host.repositoryCall('delete-tag', { tag: command.tag })
      case 'delete-remote-branch':
        return host.repositoryCall('delete-remote-branch', {
          remote: command.remote,
          branch: command.branch,
        })
      case 'checkout':
        return host.repositoryCall('checkout', { branch: command.branch })
      case 'checkout-remote':
        return host.repositoryCall('checkout-remote', {
          remote: command.remote,
          branch: command.branch,
        })
      case 'checkout-detached':
        return host.repositoryCall('checkout-detached', { oid: command.oid })
      case 'create-branch':
        return host.repositoryCall('create-branch', {
          oid: command.oid,
          name: command.name,
        })
      case 'delete-branch':
        return host.repositoryCall('delete-branch', { branch: command.branch })
      case 'create-tag':
        return host.repositoryCall('create-tag', {
          oid: command.oid,
          name: command.name,
          message: command.message,
        })
      case 'fetch-all-prune':
        return host.repositoryCall('fetch-all-prune')
      case 'pull':
        return host.repositoryCall('pull', { rebase: command.rebase })
      case 'push':
        return host.repositoryCall('push')
      case 'sync':
        return host.repositoryCall('sync')
      case 'publish':
        return host.repositoryCall('publish', { remote: command.remote })
      case 'add-remote':
        return host.repositoryCall('add-remote', {
          name: command.name,
          url: command.url,
        })
      case 'remove-remote':
        return host.repositoryCall('remove-remote', { name: command.name })
      case 'clone':
        return host.sessionCall('clone', { url: command.url, path: command.path })
      case 'init':
        return host.sessionCall('init', {
          branch: command.branch,
          objectFormat: command.objectFormat,
        })
      case 'checkout-ref':
        return host.repositoryCall('checkout-ref', { ref: command.ref })
      case 'create-branch-from':
        return host.repositoryCall('create-branch-from', {
          source: command.source,
          name: command.name,
        })
      case 'rename-branch':
        return host.repositoryCall('rename-branch', { name: command.name })
      case 'delete-remote-tag':
        return host.repositoryCall('delete-remote-tag', {
          remote: command.remote,
          tag: command.tag,
        })
    }
  }

  const finishWrite = (scope: WriteScope): void => {
    const entry = pending.get(scope.operationId)
    const value = entry !== undefined && !entry.failed ? entry.result : undefined
    host.dispatchScoped(scope, {
      type: 'changes/operation-finished',
      operationId: scope.operationId,
      epoch: scope.epoch,
    })
    settle(scope.operationId, value)
  }

  const runFollowUp = async (effect: {
    readonly scope: WriteScope
    readonly command: 'push' | 'sync'
  }): Promise<void> => {
    if (!host.isActive() || !isScopeCurrent(effect.scope)) return
    try {
      if (effect.command === 'push') await host.repositoryCall('push')
      else await host.repositoryCall('sync')
    } catch (error) {
      if (!host.isActive() || !isScopeCurrent(effect.scope)) return
      const transition = host.dispatchScoped(effect.scope, {
        type: 'changes/write-followup-failed',
        operationId: effect.scope.operationId,
        epoch: effect.scope.epoch,
        failure: toFailure(error),
      })
      if (transition !== null) await processEffects(transition.effects)
      return
    }
    if (!host.isActive() || !isScopeCurrent(effect.scope)) return
    const transition = host.dispatchScoped(effect.scope, {
      type: 'changes/write-followup-succeeded',
      operationId: effect.scope.operationId,
      epoch: effect.scope.epoch,
    })
    if (transition !== null) await processEffects(transition.effects)
  }

  const startSuggestion = (effect: {
    readonly scope: EffectScope
    readonly requestId: number
  }): void => {
    if (!host.isActive() || !isScopeCurrent(effect.scope)) return
    const repoKey = effect.scope.repoKey
    if (repoKey === null) return
    const requestId = effect.requestId
    const controller = new AbortController()
    suggestions.set(requestId, controller)
    const untrack = host.track(controller)
    void (async () => {
      try {
        const value = await host.repositoryCall('generate-commit-message', undefined, {
          timeout: SUGGEST_TIMEOUT_MS,
          signal: controller.signal,
        })
        if (!host.isActive() || controller.signal.aborted) return
        const message =
          value !== null &&
          typeof value === 'object' &&
          'message' in value &&
          typeof (value as { readonly message?: unknown }).message === 'string'
            ? (value as { readonly message: string }).message
            : ''
        host.dispatchScoped(effect.scope, {
          type: 'changes/suggestion-succeeded',
          repoKey,
          epoch: effect.scope.epoch,
          requestId,
          message,
        })
      } catch (error) {
        if (!host.isActive() || controller.signal.aborted) return
        host.dispatchScoped(effect.scope, {
          type: 'changes/suggestion-failed',
          repoKey,
          epoch: effect.scope.epoch,
          requestId,
          failure: toFailure(error),
        })
      } finally {
        untrack()
        if (suggestions.get(requestId) === controller) suggestions.delete(requestId)
      }
    })()
  }

  const abortSuggestion = (requestId: number): void => {
    const controller = suggestions.get(requestId)
    if (controller === undefined) return
    suggestions.delete(requestId)
    controller.abort()
  }

  const processEffects = async (effects: readonly PanelEffect[]): Promise<void> => {
    for (const effect of effects) {
      switch (effect.type) {
        case 'write-followup':
          await runFollowUp(effect)
          break
        case 'refresh-status-after-write':
          if (host.isActive() && isScopeCurrent(effect.scope)) {
            await host.loadStatus({ silent: true })
          }
          break
        case 'refresh-history-after-write':
          if (host.isActive() && isScopeCurrent(effect.scope)) {
            await host.loadGraph()
          }
          break
        case 'refresh-branches-after-write':
          if (host.isActive() && isScopeCurrent(effect.scope)) {
            if (effect.mode === 'reset') host.resetBranches()
            else await host.reloadBranches()
          }
          break
        case 'refresh-remotes-after-write':
          if (host.isActive() && isScopeCurrent(effect.scope)) {
            await host.loadRemotes()
          }
          break
        case 'reload-repositories-after-write':
          if (host.isActive() && isScopeCurrent(effect.scope)) {
            if (effect.prefer === null) void host.reloadRepositories()
            else void host.reloadRepositories({ prefer: effect.prefer })
          }
          break
        case 'finish-write':
          finishWrite(effect.scope)
          break
        case 'request-commit-suggestion':
          startSuggestion(effect)
          break
        case 'abort-suggestion':
          abortSuggestion(effect.requestId)
          break
        default:
          // Notifications and invalidation are handled by the runtime's
          // synchronous effect dispatcher; write-command is only an intent.
          break
      }
    }
  }

  const executePrimary = async (effect: {
    readonly scope: WriteScope
    readonly command: WriteCommand
  }): Promise<void> => {
    const { operationId, epoch } = effect.scope
    const entry = pending.get(operationId)
    if (!host.isActive() || !isScopeCurrent(effect.scope)) {
      settle(operationId, undefined)
      return
    }
    let result: unknown
    try {
      result = await invokeCommand(effect.command)
    } catch (error) {
      if (entry !== undefined) entry.failed = true
      if (!host.isActive()) {
        settle(operationId, undefined)
        return
      }
      const transition = host.dispatchScoped(effect.scope, {
        type: 'changes/write-failed',
        operationId,
        epoch,
        failure: toFailure(error),
      })
      if (transition === null) {
        settle(operationId, undefined)
        return
      }
      await processEffects(transition.effects)
      if (entry !== undefined && !entry.settled) settle(operationId, undefined)
      return
    }
    if (entry !== undefined) entry.result = result
    if (entry !== undefined) entry.resultReady = true
    if (!host.isActive()) {
      settle(operationId, result)
      return
    }
    const transition = host.dispatchScoped(effect.scope, {
      type: 'changes/write-succeeded',
      operationId,
      epoch,
      result,
    })
    if (transition === null) {
      settle(operationId, result)
      return
    }
    await processEffects(transition.effects)
    if (entry !== undefined && !entry.settled) settle(operationId, result)
  }

  const runPrimary = (effect: {
    readonly scope: WriteScope
    readonly command: WriteCommand
  }): Promise<unknown | undefined> => {
    const operationId = effect.scope.operationId
    const promise = new Promise<unknown | undefined>((resolve) => {
      pending.set(operationId, {
        resolve: resolve as (value: unknown) => void,
        result: undefined,
        resultReady: false,
        failed: false,
        settled: false,
      })
    })
    void executePrimary(effect)
    return promise
  }

  async function request(event: PanelEvent): Promise<unknown | undefined> {
    if (!host.isActive()) return undefined
    const transition = host.store.dispatch(event)
    let primary: Promise<unknown | undefined> | null = null
    for (const effect of transition.effects) {
      if (effect.type === 'write-command') {
        primary = runPrimary(effect)
      } else if (effect.type === 'request-commit-suggestion') {
        startSuggestion(effect)
      } else if (effect.type === 'abort-suggestion') {
        abortSuggestion(effect.requestId)
      }
    }
    return primary === null ? undefined : await primary
  }

  return {
    request,
    start(effect) {
      if (!host.isActive()) return Promise.resolve(undefined)
      return runPrimary(effect)
    },
    dispose() {
      for (const controller of suggestions.values()) controller.abort()
      suggestions.clear()
      for (const [operationId, entry] of [...pending]) {
        if (entry.resultReady || entry.failed) {
          settle(operationId, entry.failed ? undefined : entry.result)
        }
      }
    },
  }
}
