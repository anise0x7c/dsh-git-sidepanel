/**
 * Busy-lock write lifecycle and result transitions.
 */

import { transitionSurfaces } from '../surfaces.ts'
import type { NotifyEffect, PanelEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { type CoreTransition, targetRepository } from './helpers.ts'
import { canStartWrite } from './selectors.ts'
import type {
  ActiveOperation,
  ActiveWrite,
  NoticeSpec,
  PanelState,
  WriteCommand,
  WriteScope,
  WriteSlice,
} from './state.ts'

/** Scope of one active write plan. */
export function planScope(plan: ActiveWrite): WriteScope {
  return {
    repoKey: plan.repoKey,
    repoId: plan.repoId,
    epoch: plan.epoch,
    operationId: plan.operationId,
  }
}

/** Whether one event names the currently running write plan. */
export function matchesActiveWrite(
  state: PanelState,
  operationId: number,
  epoch: number,
): ActiveWrite | null {
  const busy = state.changes.busy
  if (
    busy === null ||
    busy.id !== operationId ||
    busy.epoch !== epoch ||
    state.repository.epoch !== epoch
  ) {
    return null
  }
  const plan = state.write.active
  if (
    plan === null ||
    plan.operationId !== operationId ||
    plan.epoch !== epoch ||
    !isRepositoryScopeCurrent(state, plan.repoKey, plan.epoch)
  ) {
    return null
  }
  return plan
}

/**
 * Whether one repository scope still names an active or selected repository
 * in the current repository generation.
 * @param state - current panel state.
 * @param repoKey - canonical root the work targets.
 * @param epoch - repository generation the work started in.
 * @returns true while the target may still receive the work.
 */
export function isRepositoryScopeCurrent(
  state: PanelState,
  repoKey: string | null,
  epoch: number,
): boolean {
  if (state.repository.epoch !== epoch) return false
  if (repoKey === null) return state.repository.key === null
  if (state.repository.key === repoKey) return true
  return (
    state.discovery.selectedKeys.includes(repoKey) &&
    state.discovery.repositories.some((entry) => entry.root === repoKey)
  )
}

/** Build the notification effect for one localized notice descriptor. */
export function noticeEffect(notice: NoticeSpec, success = true): NotifyEffect {
  return {
    type: 'notify',
    notice: notice.key,
    ...(notice.params === undefined ? {} : { params: notice.params }),
    success,
  }
}

/** Read the short commit id from one commit result, or the empty fallback. */
export function commitHash(result: unknown): string {
  if (result === null || typeof result !== 'object' || !('commit' in result)) return ''
  const commit = (result as { readonly commit?: unknown }).commit
  return typeof commit === 'string' ? commit : ''
}

/** Read the created repository identity from an init result, or null. */
export function initResultRepoId(result: unknown): string | null {
  if (result === null || typeof result !== 'object' || !('repoId' in result)) return null
  const repoId = (result as { readonly repoId?: unknown }).repoId
  return typeof repoId === 'string' ? repoId : null
}

/** Values accepted by {@link beginWrite}. */
export interface BeginWriteOptions {
  /** Canonical root of the target repository; defaults to the active one. */
  readonly repoKey?: string
  readonly notice?: NoticeSpec | null
  readonly graph?: boolean
  readonly refreshOnFailure?: boolean
  readonly branchRefresh?: 'reset' | 'reload' | null
  readonly referencePromptId?: symbol | null
  readonly remotePromptId?: symbol | null
  readonly scmPromptId?: symbol | null
}

/**
 * Atomically acquire the busy lock and return the write effect it owns.
 * @param state - current panel state.
 * @param name - operation name shown while it runs.
 * @param command - abstract Host write the runtime executes.
 * @param options - success notice and refresh policy for this write.
 * @returns next state and the write effect.
 */
export function beginWrite(
  state: PanelState,
  name: string,
  command: WriteCommand,
  options: BeginWriteOptions = {},
): TransitionResult {
  if (!canStartWrite(state)) return { state, effects: [] }
  let repoKey = state.repository.key
  let repoId = state.repository.repoId
  if (options.repoKey !== undefined) {
    const target = targetRepository(state, options.repoKey)
    if (target === null) return { state, effects: [] }
    repoKey = target.key
    repoId = target.repoId
  }
  const operationId = state.changes.lastOperationId + 1
  const epoch = state.repository.epoch
  const busy: ActiveOperation = { id: operationId, name, epoch }
  const plan: ActiveWrite = {
    operationId,
    repoKey,
    repoId,
    epoch,
    command,
    notice: options.notice ?? null,
    graph: options.graph === true,
    refreshOnFailure: options.refreshOnFailure === true,
    referencePromptId: options.referencePromptId ?? null,
    remotePromptId: options.remotePromptId ?? null,
    scmPromptId: options.scmPromptId ?? null,
    branchRefresh: options.branchRefresh ?? null,
  }
  const scope = planScope(plan)
  return {
    state: {
      ...state,
      changes: {
        ...state.changes,
        busy,
        lastOperationId: operationId,
        actionFailure: null,
      },
      write: { active: plan },
    },
    effects: [{ type: 'write-command', scope, command }],
  }
}

/**
 * Close the reference prompt a completed write targets and consume its id.
 * A newer or already closed prompt is left alone.
 */
export function completeReferencePrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.referencePromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'reference' && prompt.value.id === plan.referencePromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'reference',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.referencePromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, referencePromptId: null } } }
  }
  return next
}

/**
 * Close the remote form a completed write targets and consume its id. A newer
 * or already closed form is left alone so its own focus contract survives.
 */
export function completeRemotePrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.remotePromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'remote' && prompt.id === plan.remotePromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'remote',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.remotePromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, remotePromptId: null } } }
  }
  return next
}

/**
 * Close the Source Control form a completed write targets and consume its id.
 * A newer or already closed form is left alone so its own focus contract survives.
 */
export function completeScmPrompt(state: PanelState, plan: ActiveWrite): PanelState {
  if (plan.scmPromptId === null) return state
  let next = state
  const prompt = next.surfaces.prompt
  if (prompt?.kind === 'scm' && prompt.id === plan.scmPromptId) {
    const surfaces = transitionSurfaces(next.surfaces, {
      type: 'close-prompt',
      kind: 'scm',
    })
    next = { ...next, surfaces }
  }
  const active = next.write.active
  if (
    active !== null &&
    active.operationId === plan.operationId &&
    active.epoch === plan.epoch &&
    active.scmPromptId !== null
  ) {
    next = { ...next, write: { active: { ...active, scmPromptId: null } } }
  }
  return next
}

type WriteEvent = Extract<
  PanelEvent,
  {
    type:
      | 'changes/operation-start'
      | 'changes/write-failed'
      | 'changes/operation-finished'
      | 'changes/write-succeeded'
      | 'changes/write-followup-succeeded'
      | 'changes/write-followup-failed'
  }
>

/**
 * Apply one write lifecycle or result event.
 */
export function transitionWrite(
  state: PanelState,
  event: WriteEvent,
  core: CoreTransition,
): TransitionResult {
  switch (event.type) {
    case 'changes/operation-start': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const id = state.changes.lastOperationId + 1
      const busy: ActiveOperation = { id, name: event.name, epoch: state.repository.epoch }
      return {
        state: {
          ...state,
          changes: {
            ...state.changes,
            busy,
            lastOperationId: id,
            actionFailure: null,
          },
        },
        effects: [],
      }
    }
    case 'changes/write-failed': {
      const busy = state.changes.busy
      if (
        busy === null ||
        busy.id !== event.operationId ||
        busy.epoch !== event.epoch ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const failed: PanelState = {
        ...state,
        changes: { ...state.changes, actionFailure: event.failure },
      }
      const plan = state.write.active
      if (plan === null || plan.operationId !== event.operationId || plan.epoch !== event.epoch) {
        return { state: failed, effects: [] }
      }
      const scope = planScope(plan)
      const effects: PanelEffect[] = []
      if (plan.command.kind === 'remove-remote') {
        effects.push({ type: 'refresh-remotes-after-write', scope })
      }
      if (plan.refreshOnFailure) effects.push({ type: 'refresh-status-after-write', scope })
      effects.push({ type: 'finish-write', scope })
      return { state: failed, effects }
    }
    case 'changes/operation-finished': {
      const busy = state.changes.busy
      if (
        busy === null ||
        busy.id !== event.operationId ||
        busy.epoch !== event.epoch ||
        state.repository.epoch !== event.epoch
      ) {
        return { state, effects: [] }
      }
      const active = state.write.active
      const write: WriteSlice =
        active !== null && active.operationId === event.operationId && active.epoch === event.epoch
          ? { active: null }
          : state.write
      const cleared: PanelState = {
        ...state,
        changes: { ...state.changes, busy: null },
        write,
      }
      const pending = state.discovery.pendingSelection
      if (pending === null) return { state: cleared, effects: [] }
      const withPendingCleared: PanelState = {
        ...cleared,
        discovery: { ...cleared.discovery, pendingSelection: null },
      }
      return core(withPendingCleared, {
        type: 'repository/changed',
        key: pending.key,
        repoId: pending.repoId,
      })
    }
    case 'changes/write-succeeded': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null) return { state, effects: [] }
      const scope = planScope(plan)
      if (plan.command.kind === 'commit') {
        const mode = plan.command.mode
        let next = state
        const key = plan.repoKey
        if (key !== null && (next.changes.drafts[key] ?? '') !== '') {
          next = {
            ...next,
            changes: {
              ...next.changes,
              drafts: { ...next.changes.drafts, [key]: '' },
            },
          }
        }
        const effects: PanelEffect[] = []
        if (next.suggestion.active !== null && next.suggestion.active.repoKey === plan.repoKey) {
          const requestId = next.suggestion.active.requestId
          next = { ...next, suggestion: { ...next.suggestion, active: null } }
          effects.push({ type: 'abort-suggestion', requestId })
        }
        effects.push({
          type: 'notify',
          notice: 'commit.done',
          params: { hash: commitHash(event.result) },
          success: true,
        })
        if (mode === 'commit-push' || mode === 'commit-sync') {
          effects.push({
            type: 'write-followup',
            scope,
            command: mode === 'commit-push' ? 'push' : 'sync',
          })
        } else {
          effects.push({ type: 'refresh-status-after-write', scope })
          if (plan.graph && plan.repoKey === next.repository.key) {
            effects.push({ type: 'refresh-history-after-write', scope })
          }
          effects.push({ type: 'finish-write', scope })
        }
        return { state: next, effects }
      }
      let next = completeReferencePrompt(state, plan)
      next = completeRemotePrompt(next, plan)
      next = completeScmPrompt(next, plan)
      const effects: PanelEffect[] = []
      if (plan.notice !== null) effects.push(noticeEffect(plan.notice))
      if (plan.command.kind === 'clone') {
        effects.push({ type: 'reload-repositories-after-write', scope, prefer: null })
      } else if (plan.command.kind === 'init') {
        effects.push({
          type: 'reload-repositories-after-write',
          scope,
          prefer: initResultRepoId(event.result),
        })
      }
      if (plan.command.kind === 'add-remote' || plan.command.kind === 'remove-remote') {
        effects.push({ type: 'refresh-remotes-after-write', scope })
      }
      if (plan.branchRefresh !== null) {
        effects.push({
          type: 'refresh-branches-after-write',
          scope,
          mode: plan.branchRefresh,
        })
      }
      effects.push({ type: 'refresh-status-after-write', scope })
      if (plan.graph && plan.repoKey === next.repository.key) {
        effects.push({ type: 'refresh-history-after-write', scope })
      }
      effects.push({ type: 'finish-write', scope })
      return { state: next, effects }
    }
    case 'changes/write-followup-succeeded': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null || plan.command.kind !== 'commit') return { state, effects: [] }
      const mode = plan.command.mode
      if (mode !== 'commit-push' && mode !== 'commit-sync') return { state, effects: [] }
      const scope = planScope(plan)
      const effects: PanelEffect[] = [
        noticeEffect({
          key: mode === 'commit-push' ? 'remote.pushDone' : 'remote.syncDone',
        }),
        { type: 'refresh-status-after-write', scope },
      ]
      if (plan.graph && plan.repoKey === state.repository.key) {
        effects.push({ type: 'refresh-history-after-write', scope })
      }
      effects.push({ type: 'finish-write', scope })
      return { state, effects }
    }
    case 'changes/write-followup-failed': {
      const plan = matchesActiveWrite(state, event.operationId, event.epoch)
      if (plan === null || plan.command.kind !== 'commit') return { state, effects: [] }
      const mode = plan.command.mode
      if (mode !== 'commit-push' && mode !== 'commit-sync') return { state, effects: [] }
      const scope = planScope(plan)
      const effects: PanelEffect[] = [{ type: 'refresh-status-after-write', scope }]
      if (plan.graph && plan.repoKey === state.repository.key) {
        effects.push({ type: 'refresh-history-after-write', scope })
      }
      effects.push({ type: 'finish-write', scope })
      return {
        state: {
          ...state,
          changes: { ...state.changes, actionFailure: event.failure },
        },
        effects,
      }
    }
  }
}
