/**
 * Commit-message drafting and model-assisted suggestion for the selected
 * repository. The draft is kept per stable repository key; a suggestion request
 * is tagged with its repository epoch and draft so a stale answer never
 * overwrites text the user typed after starting it.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { Notify } from '../../toast/notify.ts'
import type { ChangeEntry, Failure, RepositoryCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'
import { useCommitDraft } from './useCommitDraft.ts'

/** Upper bound of one generation request; the Host gives up after 60 s. */
export const SUGGEST_TIMEOUT_MS = 75_000

/** Inputs of {@link useCommitSuggestion}. */
export interface UseCommitSuggestionOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Stable selected repository key, keying the commit-message draft. */
  readonly repositoryKey: string | null
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Locale binder. */
  readonly t: LocaleBinder
  /** All changed files from the status. */
  readonly files: readonly ChangeEntry[]
  /** Host Toast callback, a no-op when the service is unavailable. */
  readonly notify: Notify
  /** Record a failed suggestion through the panel's action failure state. */
  readonly setActionFailure: Dispatch<SetStateAction<Failure | null>>
}

/** Commit-message draft text and its model-assisted suggestion controls. */
export interface CommitSuggestionState {
  /** Commit message draft. */
  readonly message: string
  /** Update the commit message draft. */
  readonly setMessage: Dispatch<SetStateAction<string>>
  /** Whether the model is writing the current commit message. */
  readonly suggesting: boolean
  /** Ask the session's model for a commit message and fill the box. */
  readonly suggest: () => void
  /** Invalidate any in-flight suggestion answer, as a commit does. */
  readonly invalidateSuggestion: () => void
}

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

/**
 * Own the commit-message draft and the model-assisted suggestion request.
 * @param options - caller, identity, shared refs, locale and Toast delivery.
 * @returns the draft, its setters and the suggestion state.
 */
export function useCommitSuggestion(options: UseCommitSuggestionOptions): CommitSuggestionState {
  const { call, repositoryKey, refs, t, files, notify, setActionFailure } = options
  const { mounted } = useRequestGuard(refs)
  const [suggesting, setSuggesting] = useState(false)
  const suggestingRef = useRef(false)
  const repositoryKeyRef = useRef(repositoryKey)
  const suggestAbort = useRef<AbortController | null>(null)
  const suggestEpochRef = useRef(0)
  useLayoutEffect(() => {
    repositoryKeyRef.current = repositoryKey
  }, [repositoryKey])
  useEffect(() => () => abortSuggestion(suggestAbort), [])
  const { message, messageRef, setMessage } = useCommitDraft({
    repositoryKey,
    onRepositoryChanged: () => {
      abortSuggestion(suggestAbort)
      suggestEpochRef.current += 1
      suggestingRef.current = false
      setSuggesting(false)
    },
  })

  const suggest = (): void => {
    if (suggestingRef.current || refs.busy.current !== null || files.length === 0) return
    suggestingRef.current = true
    setSuggesting(true)
    setActionFailure(null)
    const typed = messageRef.current
    const epoch = suggestEpochRef.current
    const originRepositoryKey = repositoryKeyRef.current
    void (async () => {
      const controller = new AbortController()
      suggestAbort.current?.abort()
      suggestAbort.current = controller
      try {
        const result = await call('generate-commit-message', undefined, {
          timeout: SUGGEST_TIMEOUT_MS,
          signal: controller.signal,
        })
        if (!mounted()) return
        if (
          suggestEpochRef.current !== epoch ||
          repositoryKeyRef.current !== originRepositoryKey ||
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
        if (mounted() && failure !== null) setActionFailure(failure)
      } finally {
        if (suggestAbort.current === controller) suggestAbort.current = null
        if (suggestEpochRef.current === epoch) {
          suggestingRef.current = false
          if (mounted()) setSuggesting(false)
        }
      }
    })()
  }

  return {
    message,
    setMessage,
    suggesting,
    suggest,
    invalidateSuggestion: () => {
      suggestEpochRef.current += 1
    },
  }
}
