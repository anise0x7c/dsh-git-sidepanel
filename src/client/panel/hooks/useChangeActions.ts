/**
 * Change actions: the single-busy-lock wrapper, stage/unstage/discard/commit,
 * the commit message, host Toast feedback, action failures, and the confirmation
 * dialog that guards discards, "commit everything", undoing the last commit,
 * dropping stashes and deleting a tag or a remote branch.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useRef, useState } from 'react'
import { makeFailure, toFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type { ChangeEntry, CommitResult, Failure, OkResult, RpcCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { CommitMode } from '../commit-mode.ts'
import { commitAmends, commitSignsOff, commitStagesAll } from '../commit-mode.ts'
import type { ConfirmState } from '../confirm.ts'
import type { PanelRefs } from '../menu.ts'

/** Upper bound of one generation request; the Host gives up after 60 s. */
export const SUGGEST_TIMEOUT_MS = 75_000

/**
 * Bound one generation request, so a response that never lands cannot hold the
 * control busy forever.
 * @param operation - Host request.
 * @returns the request value, or a `model-timeout` failure once it expires.
 */
async function withSuggestTimeout<Value>(operation: Promise<Value>): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(makeFailure('model-timeout', 'The AI did not answer in time.')),
      SUGGEST_TIMEOUT_MS,
    )
  })
  try {
    return await Promise.race([operation, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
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
  readonly call: RpcCall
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
  const { call, t, refs, files, stagedFiles, loadStatus, loadGraph, notify, setConfirm } = options
  const [actionFailure, setActionFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessageState] = useState('')
  // Every message write goes through this ref first, so a generation that
  // resolves between two renders still compares against the latest text.
  const messageRef = useRef('')
  const setMessage = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    const value = typeof next === 'function' ? next(messageRef.current) : next
    messageRef.current = value
    setMessageState(value)
  }, [])
  const [suggesting, setSuggesting] = useState(false)
  const suggestingRef = useRef(false)
  // A successful commit bumps this counter, invalidating a generation that was
  // already in flight; its late answer must not refill the emptied box.
  const suggestEpochRef = useRef(0)
  refs.busy.current = busy

  const perform = useCallback<Perform>(
    async (name, operation, actionOptions = {}) => {
      if (refs.busy.current !== null) return undefined
      refs.busy.current = name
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
        if (refs.mounted.current) setBusy(null)
      }
    },
    [refs, loadStatus, loadGraph, notify],
  )

  const stage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('stage', () => call('stage', { paths: entries.map((entry) => entry.path) }))
  const unstage = (entries: readonly ChangeEntry[]): Promise<OkResult | undefined> =>
    perform('unstage', () => call('unstage', { paths: entries.map((entry) => entry.path) }))
  const ignore = (path: string, untracked = false): Promise<OkResult | undefined> =>
    perform('ignore', () => call('ignore', { path }), {
      notice: t(untracked ? 'menu.ignored' : 'menu.ignoredTracked', { path }),
    })

  // Generation is a read: it takes no Git busy lock, so the user can keep
  // typing, staging or committing while the model answers. Only the control
  // that started it reports progress, a typed message the user changed in the
  // meantime wins over the answer, and a failure uses the same Toast surface as
  // a failed Git action.
  const suggest = (): void => {
    if (suggestingRef.current || refs.busy.current !== null || files.length === 0) return
    suggestingRef.current = true
    setSuggesting(true)
    setActionFailure(null)
    const typed = messageRef.current
    const epoch = suggestEpochRef.current
    void (async () => {
      try {
        const result = await withSuggestTimeout(call('generate-commit-message'))
        if (!refs.mounted.current) return
        if (suggestEpochRef.current !== epoch || messageRef.current !== typed) return
        if (result.message === '') return
        setMessage(result.message)
        notify(t('commit.suggestDone'), true, {
          label: t('commit.suggestUndo'),
          // Undo only restores the pre-generation draft while the box still
          // holds the answer; text the user typed afterwards wins.
          run: () => setMessage((current) => (current === result.message ? typed : current)),
        })
      } catch (error) {
        if (refs.mounted.current) setActionFailure(toFailure(error))
      } finally {
        suggestingRef.current = false
        if (refs.mounted.current) setSuggesting(false)
      }
    })()
  }

  // One commit write followed by the optional remote step. The remote call runs
  // inside `after`, so a failed push never rethrows: the commit already
  // happened and `perform` must still refresh the status and the graph.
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
    // Only the plain and combined modes guess that the user meant everything;
    // the staged variants let the Host report an empty index, and the All
    // variants stage without asking.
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
    // The prompt registry mirrors the open confirmation in `refs.confirm`
    // before React renders, so a click queued behind another write must not
    // clear a newer prompt or start a second write.
    if (refs.busy.current !== null) return
    const current = refs.confirm.current
    if (current === null) return
    setConfirm(null)
    if (current.kind === 'commitAll') {
      runCommit(current.mode, true)
      return
    }
    if (current.kind === 'discard') {
      void perform('discard', () =>
        call('discard', { path: current.entry.path, untracked: current.entry.untracked === true }),
      )
      return
    }
    if (current.kind === 'discardAll') {
      const entries = current.entries
      void perform('discard', async () => {
        for (const entry of entries)
          await call('discard', { path: entry.path, untracked: entry.untracked === true })
      })
      return
    }
    if (current.kind === 'undoCommit') {
      void perform('undo-commit', () => call('undo-commit'), {
        notice: t('commit.undoDone'),
        graph: true,
      })
      return
    }
    if (current.kind === 'dropStash') {
      void perform('stash-drop', () => call('stash-drop', { ref: current.ref }), {
        notice: t('stash.dropped', { ref: current.ref }),
      })
      return
    }
    if (current.kind === 'dropAllStashes') {
      void perform('stash-drop-all', () => call('stash-drop-all'), {
        notice: t('stash.droppedAll'),
      })
      return
    }
    if (current.kind === 'deleteTag') {
      void perform('delete-tag', () => call('delete-tag', { tag: current.tag }), {
        notice: t('scm.deletedTag', { name: current.tag }),
        graph: true,
      })
      return
    }
    if (current.kind === 'deleteRemoteBranch') {
      void perform(
        'delete-remote-branch',
        () => call('delete-remote-branch', { remote: current.remote, branch: current.branch }),
        {
          notice: t('scm.deletedRemoteBranch', {
            remote: current.remote,
            branch: current.branch,
          }),
          graph: true,
        },
      )
    }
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
