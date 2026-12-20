/**
 * Change actions: the single-busy-lock wrapper, stage/unstage/discard/commit,
 * the commit message, host Toast feedback, action failures, and the confirmation
 * dialog that guards discards, "commit everything", undoing the last commit,
 * dropping stashes and deleting a tag or a remote branch.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, makeFailure, toFailure } from '../../data/caller.ts'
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
import { useCommitDraft } from './useCommitDraft.ts'

/** Upper bound of one generation request; the Host gives up after 60 s. */
export const SUGGEST_TIMEOUT_MS = 75_000

/**
 * Convert one generation failure for the action Toast.
 * @param error - rejected generation request.
 * @returns the failure to report, or null for a cancelled request.
 */
function suggestFailure(error: unknown): Failure | null {
  if (isCancelledFailure(error)) return null
  const failure = toFailure(error)
  return failure.code === 'timeout' ? { ...failure, code: 'model-timeout' } : failure
}

/**
 * Cancel one in-flight suggestion request.
 * @param ref - controller ref owned by the hook.
 */
function abortSuggestion(ref: { current: AbortController | null }): void {
  ref.current?.abort()
  ref.current = null
}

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
  /** Selected repository identity, keying the commit-message draft. */
  readonly repoId: string | null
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

/** Action state and handlers. */
export interface ChangeActionsState {
  /** Failed action. */
  readonly actionFailure: Failure | null
  /** Clear the failed action. */
  readonly setActionFailure: Dispatch<SetStateAction<Failure | null>>
  /** Active action name, or null. */
  readonly busy: string | null
  /** Whether the model is writing the current commit message. */
  readonly suggesting: boolean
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
  /** Ask the session's model for a commit message and fill the box. */
  readonly suggest: () => void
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
  const { call, repoId, t, refs, files, stagedFiles, loadStatus, loadGraph, notify, setConfirm } =
    options
  const [actionFailure, setActionFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const suggestingRef = useRef(false)
  const repoIdRef = useRef(repoId)
  const suggestAbort = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    repoIdRef.current = repoId
  }, [repoId])
  useEffect(() => () => abortSuggestion(suggestAbort), [])
  const suggestEpochRef = useRef(0)
  const { message, messageRef, setMessage } = useCommitDraft({
    repoId,
    onRepositoryChanged: () => {
      abortSuggestion(suggestAbort)
      suggestEpochRef.current += 1
      suggestingRef.current = false
      setSuggesting(false)
    },
  })
  const perform = useCallback<Perform>(
    async (name, operation, actionOptions = {}) => {
      if (refs.busy.current !== null) return undefined
      refs.busy.current = name
      refs.setBusy(name)
      setBusy(name)
      setActionFailure(null)
      try {
        const result = await operation()
        if (!refs.mounted.current) return result
        if (actionOptions.notice !== undefined) {
          notify(actionOptions.notice, true)
        }
        if (actionOptions.after !== undefined) await actionOptions.after(result)
        await loadStatus({ silent: true })
        if (actionOptions.graph === true) await loadGraph()
        return result
      } catch (error) {
        if (refs.mounted.current) {
          setActionFailure(toFailure(error))
          if (actionOptions.refreshOnFailure === true) await loadStatus({ silent: true })
        }
        return undefined
      } finally {
        refs.busy.current = null
        refs.setBusy(null)
        if (refs.mounted.current) setBusy(null)
      }
    },
    [refs, loadStatus, loadGraph, notify],
  )

  const stage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('stage', () => call('stage', { entries: fileActionEntries(entries) }))
  const unstage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('unstage', () => call('unstage', { entries: fileActionEntries(entries) }))
  const ignore = (path: string, untracked = false): Promise<OkResult | undefined> =>
    perform('ignore', () => call('ignore', { path }), {
      notice: t(untracked ? 'menu.ignored' : 'menu.ignoredTracked', { path }),
    })

  const suggest = (): void => {
    if (suggestingRef.current || refs.busy.current !== null || files.length === 0) return
    suggestingRef.current = true
    setSuggesting(true)
    setActionFailure(null)
    const typed = messageRef.current
    const epoch = suggestEpochRef.current
    const originRepoId = repoIdRef.current
    void (async () => {
      const controller = new AbortController()
      suggestAbort.current?.abort()
      suggestAbort.current = controller
      try {
        const result = await call('generate-commit-message', undefined, {
          timeout: SUGGEST_TIMEOUT_MS,
          signal: controller.signal,
        })
        if (!refs.mounted.current) return
        if (
          suggestEpochRef.current !== epoch ||
          repoIdRef.current !== originRepoId ||
          messageRef.current !== typed
        )
          return
        if (result.message === '') return
        setMessage(result.message)
        notify(t('commit.suggestDone'), true, {
          label: t('commit.suggestUndo'),
          // Undo only restores the pre-generation draft while the box still
          // holds the answer; text the user typed afterwards wins.
          run: () => setMessage((current) => (current === result.message ? typed : current)),
        })
      } catch (error) {
        const failure = suggestFailure(error)
        if (refs.mounted.current && failure !== null) setActionFailure(failure)
      } finally {
        if (suggestAbort.current === controller) suggestAbort.current = null
        if (suggestEpochRef.current === epoch) {
          suggestingRef.current = false
          if (refs.mounted.current) setSuggesting(false)
        }
      }
    })()
  }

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
          suggestEpochRef.current += 1
          setMessage('')
          notify(t('commit.done', { hash: result.commit ?? '' }), true)
          if (mode === 'commit-push' || mode === 'commit-sync') {
            try {
              await call(mode === 'commit-push' ? 'push' : 'sync')
              notify(t(mode === 'commit-push' ? 'remote.pushDone' : 'remote.syncDone'), true)
            } catch (error) {
              if (refs.mounted.current) setActionFailure(toFailure(error))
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
    suggesting,
    message,
    setMessage,
    perform,
    stage,
    unstage,
    ignore,
    suggest,
    requestCommit,
    confirmAction,
  }
}
