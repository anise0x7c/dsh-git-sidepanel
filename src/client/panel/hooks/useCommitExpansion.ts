/**
 * Inline commit expansion in the graph (Code OSS's expanded history item): which
 * commits list their changed files below their rows, the file list read for
 * each one, its loading/failure flags, and the toggle/retry transitions.
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import { sortChangeEntries } from '../../git/list.ts'
import type { CommitFileRow, Failure, RepositoryCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useKeyedRequestGuard } from './guards.ts'

/** The read state of one expanded commit's file list. */
export interface CommitExpansion {
  /** Whether the file list is being read. */
  readonly loading: boolean
  /** Failed read, or null. */
  readonly failure: Failure | null
  /** Changed files sorted by path, empty until the read answers. */
  readonly files: readonly CommitFileRow[]
  /** Whether the Host capped the file list. */
  readonly truncated: boolean
}

/** Inputs of {@link useCommitExpansion}. */
export interface UseCommitExpansionOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Stable selected repository key; a late answer from another is dropped. */
  readonly repositoryKey: string | null
}

/** Expanded commits and their transitions. */
export interface CommitExpansionState {
  /** Expanded commits by full id, in expansion order. */
  readonly expanded: ReadonlyMap<string, CommitExpansion>
  /** Expand a collapsed commit and read its files, or collapse an expanded one. */
  readonly toggleCommit: (commit: { readonly oid: string } | null | undefined) => void
  /** Read an expanded commit's file list again. */
  readonly retryCommit: (commit: { readonly oid: string } | null | undefined) => void
  /** Drop every expanded commit and its in-flight read. */
  readonly reset: () => void
}

/** State of a commit whose read has just started. */
const LOADING: CommitExpansion = { loading: true, failure: null, files: [], truncated: false }

/**
 * Track the expanded commits and read each one's file list on demand. Every
 * commit has its own request token, so collapsing a commit or reading it again
 * discards a slow answer for the earlier request without touching the others.
 * @param options - hook inputs.
 * @returns expanded commits and toggle/retry handlers.
 */
export function useCommitExpansion(options: UseCommitExpansionOptions): CommitExpansionState {
  const { call, refs, repositoryKey } = options
  const repositoryKeyRef = useRef(repositoryKey)
  const [expanded, setExpanded] = useState<ReadonlyMap<string, CommitExpansion>>(() => new Map())
  const guard = useKeyedRequestGuard(refs)
  const abortLoads = useRef(new Map<string, AbortController>())

  useLayoutEffect(() => {
    if (repositoryKeyRef.current !== repositoryKey) {
      for (const controller of abortLoads.current.values()) controller.abort()
      abortLoads.current.clear()
    }
    repositoryKeyRef.current = repositoryKey
    return () => {
      for (const controller of abortLoads.current.values()) controller.abort()
      abortLoads.current.clear()
    }
  }, [repositoryKey])

  /**
   * Replace one commit's entry, or remove it with null.
   * @param oid - commit id.
   * @param next - replacement entry.
   */
  const put = useCallback((oid: string, next: CommitExpansion | null): void => {
    setExpanded((current) => {
      const copy = new Map(current)
      if (next === null) copy.delete(oid)
      else copy.set(oid, next)
      return copy
    })
  }, [])

  const load = useCallback(
    async (oid: string): Promise<void> => {
      const originRepositoryKey = repositoryKeyRef.current
      const token = guard.begin(oid)
      abortLoads.current.get(oid)?.abort()
      const controller = new AbortController()
      abortLoads.current.set(oid, controller)
      const current = (): boolean =>
        !controller.signal.aborted &&
        guard.isCurrent(oid, token) &&
        repositoryKeyRef.current === originRepositoryKey
      put(oid, LOADING)
      try {
        const value = await call('commit-details', { oid }, { signal: controller.signal })
        if (!current()) return
        const files = sortChangeEntries(Array.isArray(value.files) ? value.files : []).map(
          (file): CommitFileRow => ({ ...file, kind: 'commit' }),
        )
        put(oid, { loading: false, failure: null, files, truncated: value.truncated === true })
      } catch (error) {
        if (!current() || isCancelledFailure(error)) return
        put(oid, { loading: false, failure: toFailure(error), files: [], truncated: false })
      } finally {
        if (abortLoads.current.get(oid) === controller) abortLoads.current.delete(oid)
      }
    },
    [call, guard, put],
  )

  const toggleCommit = useCallback(
    (commit: { readonly oid: string } | null | undefined): void => {
      if (commit === null || commit === undefined || typeof commit.oid !== 'string') return
      const oid = commit.oid
      if (expanded.has(oid)) {
        guard.invalidate(oid)
        abortLoads.current.get(oid)?.abort()
        abortLoads.current.delete(oid)
        put(oid, null)
        return
      }
      void load(oid)
    },
    [expanded, load, put, guard],
  )

  const retryCommit = useCallback(
    (commit: { readonly oid: string } | null | undefined): void => {
      if (commit === null || commit === undefined || !expanded.has(commit.oid)) return
      void load(commit.oid)
    },
    [expanded, load],
  )

  const reset = useCallback((): void => {
    for (const oid of expanded.keys()) guard.invalidate(oid)
    for (const controller of abortLoads.current.values()) controller.abort()
    abortLoads.current.clear()
    setExpanded(new Map())
  }, [expanded, guard])

  return { expanded, toggleCommit, retryCommit, reset }
}
