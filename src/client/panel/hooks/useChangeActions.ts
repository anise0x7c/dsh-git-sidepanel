/**
 * Change actions bound to the panel store and write runtime: stage, unstage,
 * ignore, commit modes and confirmation acceptance all dispatch pure model
 * intents. The model decides guards, confirmation mapping, draft/suggestion
 * invalidation and follow-up effects; the runtime executes the resulting
 * write effects and owns the busy lock.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback } from 'react'
import type { ChangeEntry, ConflictResolution, Failure, OkResult } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import { selectActionFailure, selectBusyName } from '../panel-model.ts'
import type { PanelRuntime } from '../panel-runtime.ts'
import type { PanelStore } from '../panel-store.ts'
import { useCommitSuggestion } from './useCommitSuggestion.ts'
import { usePanelSelector } from './usePanelStore.ts'

export { SUGGEST_TIMEOUT_MS } from './useCommitSuggestion.ts'

/** Inputs of {@link useChangeActions}. */
export interface UseChangeActionsOptions {
  /** Panel store holding busy, failure and draft state. */
  readonly store: PanelStore
  /** Panel runtime owning the write service and busy lock. */
  readonly runtime: PanelRuntime
  /** Locale binder for model-bound copy carried by intent events. */
  readonly t: LocaleBinder
}

/** Commit-message suggestion controls exposed by the action state. */
export interface CommitSuggestionControls {
  /** Whether the model is writing the current commit message. */
  readonly suggesting: boolean
  /** Ask the session's model for a commit message and fill the box. */
  readonly suggest: (repoKey?: string) => void
  /** Stop a running generation without changing the draft. */
  readonly stop: (repoKey?: string) => void
}

/** Action state and handlers. */
export interface ChangeActionsState {
  /** Failed action. */
  readonly actionFailure: Failure | null
  /** Clear the failed action. */
  readonly setActionFailure: Dispatch<SetStateAction<Failure | null>>
  /** Active action name, or null. */
  readonly busy: string | null
  /** Commit message. */
  readonly message: string
  /** Update the commit message. */
  readonly setMessage: Dispatch<SetStateAction<string>>
  /** Update one selected repository's commit message. */
  readonly setMessageFor: (repoKey: string, next: SetStateAction<string>) => void
  /** Stage entries. */
  readonly stage: (
    entries: readonly ChangeEntry[],
    repoKey?: string,
  ) => Promise<OkResult | undefined>
  /** Unstage entries. */
  readonly unstage: (
    entries: readonly ChangeEntry[],
    repoKey?: string,
  ) => Promise<OkResult | undefined>
  /** Resolve one conflict path explicitly in one repository. */
  readonly resolveConflict: (
    path: string,
    resolution: ConflictResolution,
    repoKey?: string,
  ) => Promise<OkResult | undefined>
  /** Add one working-change path to the repository-root ignore file. */
  readonly ignore: (
    path: string,
    untracked?: boolean,
    repoKey?: string,
  ) => Promise<OkResult | undefined>
  /** Model-assisted commit-message suggestion controls. */
  readonly suggestion: CommitSuggestionControls
  /** Commit the typed message in the requested mode; ignored while busy or with an empty draft. */
  readonly requestCommit: (mode?: CommitMode, repoKey?: string) => void
  /** Run the open confirmation. */
  readonly confirmAction: () => void
}

/**
 * Bind the change actions to the panel store and write runtime.
 * @param options - store, runtime and locale binder.
 * @returns action state and handlers.
 */
export function useChangeActions(options: UseChangeActionsOptions): ChangeActionsState {
  const { store, runtime, t } = options
  const busy = usePanelSelector(store, selectBusyName)
  const actionFailure = usePanelSelector(store, selectActionFailure)
  const setActionFailure = useCallback<Dispatch<SetStateAction<Failure | null>>>(
    (next) => {
      const current = store.getState().changes.actionFailure
      const value = typeof next === 'function' ? next(current) : next
      store.dispatch({ type: 'changes/failure-set', failure: value })
    },
    [store],
  )
  const suggestion = useCommitSuggestion({ store, runtime })
  const { message, setMessage, suggesting } = suggestion

  const setMessageFor = useCallback(
    (repoKey: string, next: SetStateAction<string>): void => {
      const current = store.getState().changes.drafts[repoKey] ?? ''
      const value = typeof next === 'function' ? next(current) : next
      store.dispatch({ type: 'changes/message-set', text: value, repoKey })
    },
    [store],
  )

  const stage = useCallback(
    (entries: readonly ChangeEntry[], repoKey?: string): Promise<OkResult | undefined> =>
      runtime.writes.request({
        type: 'changes/stage-requested',
        entries,
        ...(repoKey === undefined ? {} : { repoKey }),
      }) as Promise<OkResult | undefined>,
    [runtime],
  )
  const unstage = useCallback(
    (entries: readonly ChangeEntry[], repoKey?: string): Promise<OkResult | undefined> =>
      runtime.writes.request({
        type: 'changes/unstage-requested',
        entries,
        ...(repoKey === undefined ? {} : { repoKey }),
      }) as Promise<OkResult | undefined>,
    [runtime],
  )
  const resolveConflict = useCallback(
    (
      path: string,
      resolution: ConflictResolution,
      repoKey?: string,
    ): Promise<OkResult | undefined> =>
      runtime.writes.request({
        type: 'changes/resolve-conflict-requested',
        path,
        resolution,
        ...(repoKey === undefined ? {} : { repoKey }),
      }) as Promise<OkResult | undefined>,
    [runtime],
  )
  const ignore = useCallback(
    (path: string, untracked = false, repoKey?: string): Promise<OkResult | undefined> =>
      runtime.writes.request({
        type: 'changes/ignore-requested',
        path,
        ...(untracked ? { untracked: true } : {}),
        ...(repoKey === undefined ? {} : { repoKey }),
      }) as Promise<OkResult | undefined>,
    [runtime],
  )
  const requestCommit = useCallback(
    (mode: CommitMode = 'commit', repoKey?: string): void => {
      void runtime.writes.request({
        type: 'changes/commit-requested',
        mode,
        nothingMessage: t('commit.nothing'),
        ...(repoKey === undefined ? {} : { repoKey }),
      })
    },
    [runtime, t],
  )
  const suggestFor = useCallback(
    (repoKey?: string): void => {
      void runtime.writes.request({
        type: 'changes/suggestion-requested',
        ...(repoKey === undefined ? {} : { repoKey }),
      })
    },
    [runtime],
  )
  const stopFor = useCallback(
    (repoKey?: string): void => {
      void runtime.writes.request({
        type: 'changes/suggestion-invalidated',
        ...(repoKey === undefined ? {} : { repoKey }),
      })
    },
    [runtime],
  )
  const confirmAction = useCallback((): void => {
    void runtime.writes.request({ type: 'changes/confirm-accepted' })
  }, [runtime])

  return {
    actionFailure,
    setActionFailure,
    busy,
    message,
    setMessage,
    setMessageFor,
    stage,
    unstage,
    resolveConflict,
    ignore,
    suggestion: {
      suggesting,
      suggest: suggestFor,
      stop: stopFor,
    },
    requestCommit,
    confirmAction,
  }
}
