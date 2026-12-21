/**
 * Commit-details state for the commit the panel selected: the metadata and
 * file list read for it, the loading/failure flags, the folder tree state, and
 * the retry transition. The panel owns the selection; the hook reads the commit
 * it is handed and never exposes an answer that belongs to another selection.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type {
  ChangedFile,
  CommitDetailsCommit,
  CommitSummary,
  Failure,
  RepositoryCall,
} from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** The fields a graph row carries into the details header before the Host answers. */
export type CommitSummaryPreview = Pick<
  CommitSummary,
  'oid' | 'shortOid' | 'subject' | 'author' | 'authoredAt'
>

/** One open commit selection. */
export interface CommitSelection {
  /** Graph row the user activated. */
  readonly commit: CommitSummary
}

/** The commit metadata and files the Host answered for the selected commit. */
export interface LoadedCommitDetails {
  /** Commit metadata, or null when a malformed answer omitted it. */
  readonly commit: CommitDetailsCommit | null
  /** Changed files in Git's order. */
  readonly files: ChangedFile[]
  /** Whether the Host capped the file list. */
  readonly truncated: boolean
}

/** Every folder of a freshly opened details tree is expanded. */
const NO_COLLAPSED_FOLDERS: ReadonlySet<string> = new Set()

/** Inputs of {@link useCommitDetails}. */
export interface UseCommitDetailsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Stable selected repository key; a late answer from another is dropped. */
  readonly repositoryKey: string | null
  /**
   * The commit whose details the panel shows, or null while the change list
   * shows. The panel passes a new wrapper to open a commit again, even when the
   * oid is unchanged; keep the wrapper stable across unrelated renders.
   */
  readonly selection: CommitSelection | null
}

/** The details state derived for the current selection. */
export interface CommitDetailsState {
  /** Fetched details, or null while loading, before a selection, or on failure. */
  readonly details: LoadedCommitDetails | null
  /** Whether the read for the current selection is running. */
  readonly loading: boolean
  /** Failed details read for the current selection. */
  readonly failure: Failure | null
  /** Folder paths whose subtrees the open details tree hides. */
  readonly collapsedFolders: ReadonlySet<string>
  /** Retry the failed details read for the current selection. */
  readonly retryCommit: () => void
  /** Collapse or expand one folder of the open details tree. */
  readonly toggleFolder: (path: string) => void
}

/** The details answer stored for the selection that produced it. */
interface ScopedCommitDetails {
  /** Selection this answer belongs to; compared by identity. */
  readonly selection: CommitSelection
  /** Fetched details, or null while loading or after a failure. */
  readonly details: LoadedCommitDetails | null
  /** Whether the read for this selection is running. */
  readonly loading: boolean
  /** Failed read for this selection. */
  readonly failure: Failure | null
  /** Folder paths this selection's tree hides. */
  readonly collapsedFolders: ReadonlySet<string>
}

/**
 * Read one commit's details on demand and expose the selection's state.
 *
 * A new selection hides the previous answer from its first render: the exposed
 * fields are derived from the selection identity, so the panel never paints the
 * last commit's metadata, failure or loading flag over the new one. A slow
 * answer for a selection the user already left is dropped by its request token.
 * @param options - hook inputs.
 * @returns details, flags and handlers for the current selection.
 */
export function useCommitDetails(options: UseCommitDetailsOptions): CommitDetailsState {
  const { call, refs, repositoryKey, selection } = options
  const repositoryKeyRef = useRef(repositoryKey)
  useLayoutEffect(() => {
    repositoryKeyRef.current = repositoryKey
  }, [repositoryKey])
  const [snapshot, setSnapshot] = useState<ScopedCommitDetails | null>(null)
  const guard = useRequestGuard(refs)
  const abortLoad = useRef<AbortController | null>(null)

  const load = useCallback(
    async (target: CommitSelection, resetFolders: boolean): Promise<void> => {
      const originRepositoryKey = repositoryKeyRef.current
      const token = guard.begin()
      abortLoad.current?.abort()
      const controller = new AbortController()
      abortLoad.current = controller
      // The new selection's answer replaces whatever the panel showed before;
      // a retry keeps the folder tree the user already collapsed.
      setSnapshot((current) => ({
        selection: target,
        details: null,
        loading: true,
        failure: null,
        collapsedFolders:
          resetFolders || current === null || current.selection !== target
            ? NO_COLLAPSED_FOLDERS
            : current.collapsedFolders,
      }))
      try {
        const value = await call(
          'commit-details',
          { oid: target.commit.oid },
          { signal: controller.signal },
        )
        if (
          controller.signal.aborted ||
          !guard.isCurrent(token) ||
          repositoryKeyRef.current !== originRepositoryKey
        )
          return
        setSnapshot((current) =>
          current !== null && current.selection === target
            ? {
                ...current,
                details: {
                  commit: value.commit ?? null,
                  files: Array.isArray(value.files) ? value.files : [],
                  truncated: value.truncated === true,
                },
                loading: false,
              }
            : current,
        )
      } catch (error) {
        if (
          controller.signal.aborted ||
          isCancelledFailure(error) ||
          !guard.isCurrent(token) ||
          repositoryKeyRef.current !== originRepositoryKey
        )
          return
        setSnapshot((current) =>
          current !== null && current.selection === target
            ? { ...current, failure: toFailure(error), loading: false }
            : current,
        )
      } finally {
        if (abortLoad.current === controller) abortLoad.current = null
      }
    },
    [call, guard],
  )

  // Latest committed retry target. Stored retry actions (for example the one a
  // Toast keeps) compare against this snapshot instead of their own render.
  const latest = useRef({ selection, call, load })
  useLayoutEffect(() => {
    latest.current = { selection, call, load }
  }, [selection, call, load])

  useEffect(() => {
    if (selection === null) {
      // Drop the closed selection's answer, including one still in flight.
      guard.invalidate()
      abortLoad.current?.abort()
      abortLoad.current = null
      setSnapshot(null)
      return undefined
    }
    void load(selection, true)
    return () => {
      guard.invalidate()
      abortLoad.current?.abort()
      abortLoad.current = null
    }
  }, [selection, load, guard])

  const retryCommit = useCallback((): void => {
    if (selection === null) return
    // The panel may keep a Toast's retry action from a failure of an earlier
    // selection. That action must not reopen the old commit or supersede the
    // read of whatever is selected now, so it only runs while the selection
    // and caller it was created for are still the committed ones.
    const current = latest.current
    if (current.selection !== selection || current.call !== call || current.load !== load) return
    void load(selection, false)
  }, [call, load, selection])

  const toggleFolder = useCallback(
    (path: string): void => {
      setSnapshot((current) => {
        if (current === null || selection === null || current.selection !== selection) {
          return current
        }
        const next = new Set(current.collapsedFolders)
        if (next.has(path)) next.delete(path)
        else next.add(path)
        return { ...current, collapsedFolders: next }
      })
    },
    [selection],
  )

  // Only an answer stored for this exact selection is exposed; everything else
  // reads as the initial state even before the reading effect has run.
  const current =
    selection !== null && snapshot !== null && snapshot.selection === selection ? snapshot : null
  return {
    details: current === null ? null : current.details,
    // A selection without a stored answer is still being read: its effect
    // starts the read after the render that changed the selection.
    loading: selection !== null && (current === null || current.loading),
    failure: current === null ? null : current.failure,
    collapsedFolders: current === null ? NO_COLLAPSED_FOLDERS : current.collapsedFolders,
    retryCommit,
    toggleFolder,
  }
}
