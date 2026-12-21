/**
 * Change actions: the single-busy-lock wrapper, stage/unstage/discard/commit,
 * the commit message, host Toast feedback, action failures, and the confirmation
 * dialog that guards discards, "commit everything", undoing the last commit,
 * dropping stashes and deleting a tag or a remote branch.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useState } from 'react'
import { makeFailure, toFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type {
  ChangeEntry,
  CommitResult,
  Failure,
  OkResult,
  RepositoryCall,
} from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { fileActionEntries, runConfirmedAction } from '../change-confirm.ts'
import type { CommitMode } from '../commit-mode.ts'
import { commitAmends, commitSignsOff, commitStagesAll } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'
import { useCommitSuggestion } from './useCommitSuggestion.ts'

export { SUGGEST_TIMEOUT_MS } from './useCommitSuggestion.ts'

/** Options of one busy-locked action. */
export interface PerformOptions<Result> {
  /** Success Toast shown after the action resolves. */
  readonly notice?: string
  /** Also refresh the commit graph. */
  readonly graph?: boolean
  /** Refresh the status silently after a failure, so partial writes stay visible. */
  readonly refreshOnFailure?: boolean
  /** Extra work after the action resolves, before the status refresh. */
  readonly after?: (result: Result) => void | Promise<void>
}

/**
 * Run one Host write while holding the panel's single busy lock.
 * @param name - operation name shown while the action runs.
 * @param operation - Host write.
 * @param options - toast, graph refresh and follow-up work.
 * @returns the operation value, or undefined when it failed or was locked.
 */
export type Perform = <Result>(
  name: string,
  operation: () => Promise<Result>,
  options?: PerformOptions<Result>,
) => Promise<Result | undefined>

/** Inputs of {@link useChangeActions}. */
export interface UseChangeActionsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Stable selected repository key, keying the commit-message draft. */
  readonly repositoryKey: string | null
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** All changed files from the status. */
  readonly files: readonly ChangeEntry[]
  /** Staged files from the status. */
  readonly stagedFiles: readonly ChangeEntry[]
  /** Silent status refresh. */
  readonly loadStatus: (options?: { readonly silent?: boolean }) => Promise<void>
  /** Graph refresh. */
  readonly loadGraph: () => Promise<void>
  /** Host Toast callback, a no-op when the service is unavailable. */
  readonly notify: Notify
  /** Set or clear the panel's confirmation prompt, which owns `refs.confirm`. */
  readonly setConfirm: (confirm: ConfirmState | null) => void
}

/** Commit-message suggestion controls exposed by the action state. */
export interface CommitSuggestionControls {
  /** Whether the model is writing the current commit message. */
  readonly suggesting: boolean
  /** Ask the session's model for a commit message and fill the box. */
  readonly suggest: () => void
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
  /** Busy-locked action wrapper. */
  readonly perform: Perform
  /** Stage entries. */
  readonly stage: (entries: readonly ChangeEntry[]) => Promise<OkResult | undefined>
  /** Unstage entries. */
  readonly unstage: (entries: readonly ChangeEntry[]) => Promise<OkResult | undefined>
  /** Add one working-change path to the repository-root ignore file. */
  readonly ignore: (path: string, untracked?: boolean) => Promise<OkResult | undefined>
  /** Model-assisted commit-message suggestion controls. */
  readonly suggestion: CommitSuggestionControls
  /** Commit the typed message in the requested mode; defaults to a plain commit. */
  readonly requestCommit: (mode?: CommitMode) => void
  /** Run the open confirmation. */
  readonly confirmAction: () => void
}

/**
 * Own the panel's mutating actions. Every action runs through `perform` so only
 * one Host write is in flight, the status is refreshed silently afterwards, and
 * failures are reported through the native Toast.
 * @param options - hook inputs.
 * @returns action state and handlers.
 */
export function useChangeActions(options: UseChangeActionsOptions): ChangeActionsState {
  const {
    call,
    repositoryKey,
    t,
    refs,
    files,
    stagedFiles,
    loadStatus,
    loadGraph,
    notify,
    setConfirm,
  } = options
  const [actionFailure, setActionFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const { mounted } = useRequestGuard(refs)
  const suggestion = useCommitSuggestion({
    call,
    repositoryKey,
    refs,
    t,
    files,
    notify,
    setActionFailure,
  })
  const { message, setMessage, suggesting, suggest, invalidateSuggestion } = suggestion
  const perform = useCallback<Perform>(
    async (name, operation, actionOptions = {}) => {
      if (refs.busy.current !== null) return undefined
      refs.busy.current = name
      refs.setBusy(name)
      setBusy(name)
      setActionFailure(null)
      try {
        const result = await operation()
        if (!mounted()) return result
        if (actionOptions.notice !== undefined) {
          notify(actionOptions.notice, true)
        }
        if (actionOptions.after !== undefined) await actionOptions.after(result)
        await loadStatus({ silent: true })
        if (actionOptions.graph === true) await loadGraph()
        return result
      } catch (error) {
        if (mounted()) {
          setActionFailure(toFailure(error))
          if (actionOptions.refreshOnFailure === true) await loadStatus({ silent: true })
        }
        return undefined
      } finally {
        refs.busy.current = null
        refs.setBusy(null)
        if (mounted()) setBusy(null)
      }
    },
    [refs, mounted, loadStatus, loadGraph, notify],
  )

  const stage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('stage', () => call('stage', { entries: fileActionEntries(entries) }))
  const unstage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('unstage', () => call('unstage', { entries: fileActionEntries(entries) }))
  const ignore = (path: string, untracked = false): Promise<OkResult | undefined> =>
    perform('ignore', () => call('ignore', { path }), {
      notice: t(untracked ? 'menu.ignored' : 'menu.ignoredTracked', { path }),
    })

  const runCommit = (mode: CommitMode, stageAll: boolean): void => {
    const amend = commitAmends(mode)
    const signoff = commitSignsOff(mode)
    void perform(
      mode,
      () =>
        call('commit', {
          message,
          ...(stageAll ? { stageAll: true } : {}),
          ...(amend ? { amend: true } : {}),
          ...(signoff ? { signoff: true } : {}),
        }),
      {
        graph: true,
        after: async (result: CommitResult) => {
          invalidateSuggestion()
          setMessage('')
          notify(t('commit.done', { hash: result.commit ?? '' }), true)
          if (mode === 'commit-push' || mode === 'commit-sync') {
            try {
              await call(mode === 'commit-push' ? 'push' : 'sync')
              notify(t(mode === 'commit-push' ? 'remote.pushDone' : 'remote.syncDone'), true)
            } catch (error) {
              if (mounted()) setActionFailure(toFailure(error))
            }
          }
        },
      },
    )
  }

  const requestCommit = (mode: CommitMode = 'commit'): void => {
    if (message.trim() === '' || refs.busy.current !== null) return
    const smart = mode === 'commit' || mode === 'commit-push' || mode === 'commit-sync'
    if (smart && stagedFiles.length === 0) {
      if (files.length === 0) {
        setActionFailure(makeFailure('nothing-staged', t('commit.nothing')))
        return
      }
      setConfirm({ kind: 'commitAll', mode })
      return
    }
    runCommit(mode, commitStagesAll(mode))
  }

  const confirmAction = (): void => {
    if (refs.busy.current !== null) return
    const current = refs.confirm.current
    if (current === null) return
    setConfirm(null)
    runConfirmedAction({ confirm: current, call, perform, t, runCommit })
  }

  return {
    actionFailure,
    setActionFailure,
    busy,
    message,
    setMessage,
    perform,
    stage,
    unstage,
    ignore,
    suggestion: { suggesting, suggest },
    requestCommit,
    confirmAction,
  }
}
