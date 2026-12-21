/**
 * The Source Control menu's five lazy lists.
 *
 * Opening the menu, or moving to another repository while it is open, starts
 * one read round for local and remote branches, tags, stashes and remotes. The
 * round is tagged with the repository generation and the newest request, so a
 * late answer can never fill a newer repository's lists, and one failed read
 * leaves the other submenus usable.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { RepositoryCall, RepositoryStatus } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import {
  EMPTY_SCM_MENU_DATA,
  type ScmListsEvent,
  type ScmMenuData,
  scmListsReducer,
} from '../scm-lists.ts'
import { useRepositoryGeneration, useRequestGuard } from './guards.ts'

/** Inputs of {@link useScmLists}. */
export interface UseScmListsOptions {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Stable selected repository key. */
  readonly repositoryKey: string | null
  /** Whether the toolbar menu is open. Opening is the lazy-read trigger. */
  readonly open: boolean
}

/** The menu's lists and the read round behind them. */
export interface ScmListsState {
  /** Lazy lists, loading flags and failures per submenu. */
  readonly lists: ScmMenuData
  /** Re-read every list; failed submenus offer this through their note. */
  readonly reload: () => void
}

/**
 * Own the Source Control menu's lazy lists.
 * @param options - hook inputs.
 * @returns the lists and their re-read.
 */
export function useScmLists(options: UseScmListsOptions): ScmListsState {
  const { call, refs, repo, repositoryKey, open } = options
  const [lists, setLists] = useState<ScmMenuData>(EMPTY_SCM_MENU_DATA)
  const generation = useRepositoryGeneration({
    root: repo === null ? null : repo.root,
    call,
    repoId: repositoryKey,
  })
  const guard = useRequestGuard(refs)
  const abortRound = useRef<AbortController | null>(null)

  const dispatch = useCallback((event: ScmListsEvent): void => {
    setLists((current) => scmListsReducer(current, event))
  }, [])

  const reload = useCallback((): void => {
    const token = guard.begin()
    const identityToken = generation.current()
    abortRound.current?.abort()
    const controller = new AbortController()
    abortRound.current = controller
    const alive = (): boolean =>
      !controller.signal.aborted && guard.isCurrent(token) && generation.isCurrent(identityToken)
    dispatch({ type: 'start' })

    // One `branches` read fills both reference lists, and one failure covers
    // both: the submenu shows them as one family.
    const readBranches = async (): Promise<void> => {
      try {
        const value = await call('branches', undefined, { signal: controller.signal })
        if (!alive()) return
        dispatch({
          type: 'loaded',
          key: 'branches',
          items: Array.isArray(value?.branches) ? value.branches : [],
        })
        dispatch({
          type: 'loaded',
          key: 'remoteBranches',
          items: Array.isArray(value?.remoteBranches) ? value.remoteBranches : [],
        })
      } catch (error) {
        if (!alive() || isCancelledFailure(error)) return
        const failure = toFailure(error)
        dispatch({ type: 'failed', key: 'branches', failure })
        dispatch({ type: 'failed', key: 'remoteBranches', failure })
      }
    }

    const readTags = async (): Promise<void> => {
      try {
        const value = await call('tags', undefined, { signal: controller.signal })
        if (!alive()) return
        dispatch({
          type: 'loaded',
          key: 'tags',
          items: Array.isArray(value?.tags) ? value.tags : [],
        })
      } catch (error) {
        if (!alive() || isCancelledFailure(error)) return
        dispatch({ type: 'failed', key: 'tags', failure: toFailure(error) })
      }
    }

    const readStashes = async (): Promise<void> => {
      try {
        const value = await call('stashes', undefined, { signal: controller.signal })
        if (!alive()) return
        dispatch({
          type: 'loaded',
          key: 'stashes',
          items: Array.isArray(value?.stashes) ? value.stashes : [],
        })
      } catch (error) {
        if (!alive() || isCancelledFailure(error)) return
        dispatch({ type: 'failed', key: 'stashes', failure: toFailure(error) })
      }
    }

    const readRemotes = async (): Promise<void> => {
      try {
        const value = await call('remotes', undefined, { signal: controller.signal })
        if (!alive()) return
        dispatch({
          type: 'loaded',
          key: 'remotes',
          items: Array.isArray(value?.remotes) ? value.remotes : [],
        })
      } catch (error) {
        if (!alive() || isCancelledFailure(error)) return
        dispatch({ type: 'failed', key: 'remotes', failure: toFailure(error) })
      }
    }

    // The test harness answers unknown operations with `{ ok: true }`, so a
    // missing array reads as an empty list instead of throwing.
    void readBranches()
    void readTags()
    void readStashes()
    void readRemotes()
  }, [call, dispatch, generation, guard])

  // Opening the menu, or moving to another repository while it is open, starts
  // a fresh read round. The generation token in the deps catches A -> B -> A.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the open edge and the repository identity may start reads.
  useEffect(() => {
    if (!open) return undefined
    reload()
    return () => {
      abortRound.current?.abort()
      abortRound.current = null
    }
  }, [open, generation.token])

  return { lists, reload }
}
