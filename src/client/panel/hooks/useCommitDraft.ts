/**
 * The commit-message draft, kept per stable repository key for the panel
 * lifetime. Switching away stashes the current text and switching back
 * restores it; rediscovering the same canonical root after a plugin restart
 * keeps the draft, and leaving the panel drops every draft.
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Inputs of {@link useCommitDraft}. */
export interface UseCommitDraftOptions {
  /** Stable selected repository key, or null outside a repository. */
  readonly repositoryKey: string | null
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
  const { repositoryKey, onRepositoryChanged } = options
  const [message, setMessageState] = useState('')
  const messageRef = useRef('')
  const drafts = useRef(new Map<string, string>())
  const owner = useRef<string | null>(repositoryKey)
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
    if (previous === repositoryKey) return
    if (previous !== null) drafts.current.set(previous, messageRef.current)
    const next = repositoryKey === null ? '' : (drafts.current.get(repositoryKey) ?? '')
    owner.current = repositoryKey
    changed.current()
    messageRef.current = next
    setMessageState(next)
  }, [repositoryKey])

  return { message, messageRef, setMessage }
}
