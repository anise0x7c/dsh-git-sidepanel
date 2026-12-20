/**
 * The commit-message draft, kept per repository identity for the panel
 * lifetime. Switching away stashes the current text and switching back
 * restores it; leaving the panel drops every draft.
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Inputs of {@link useCommitDraft}. */
export interface UseCommitDraftOptions {
  /** Selected repository identity, or null outside a repository. */
  readonly repoId: string | null
  /** Called after the active identity changes and the draft was restored. */
  readonly onRepositoryChanged: () => void
}

/** Current draft text and its setter. */
export interface CommitDraftState {
  /** Draft text for the selected repository. */
  readonly message: string
  /** Latest draft text for async continuations. */
  readonly messageRef: MutableRefObject<string>
  /** Replace or update the draft text. */
  readonly setMessage: Dispatch<SetStateAction<string>>
}

/**
 * Keep one commit-message draft per repository for this panel's lifetime.
 * @param options - repository identity and the switch callback.
 * @returns current draft text, its ref and its setter.
 */
export function useCommitDraft(options: UseCommitDraftOptions): CommitDraftState {
  const { repoId, onRepositoryChanged } = options
  const [message, setMessageState] = useState('')
  const messageRef = useRef('')
  const drafts = useRef(new Map<string, string>())
  const owner = useRef<string | null>(repoId)
  const changed = useRef(onRepositoryChanged)
  useLayoutEffect(() => {
    changed.current = onRepositoryChanged
  }, [onRepositoryChanged])
  const setMessage = useCallback<Dispatch<SetStateAction<string>>>((next) => {
    const value = typeof next === 'function' ? next(messageRef.current) : next
    messageRef.current = value
    setMessageState(value)
  }, [])

  useEffect(() => {
    const previous = owner.current
    if (previous === repoId) return
    if (previous !== null) drafts.current.set(previous, messageRef.current)
    const next = repoId === null ? '' : (drafts.current.get(repoId) ?? '')
    owner.current = repoId
    changed.current()
    messageRef.current = next
    setMessageState(next)
  }, [repoId])

  return { message, messageRef, setMessage }
}
