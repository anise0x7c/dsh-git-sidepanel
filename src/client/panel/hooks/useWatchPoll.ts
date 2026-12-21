/**
 * Poll the Host watch counters while visible.
 *
 * At most one poll is in flight: a tick that arrives while the previous watch
 * call (or its resulting refresh) is still running is skipped instead of
 * stacking another request. Leaving the tab, switching repositories or
 * unmounting aborts the in-flight read and clears the interval.
 */

import type { Dispatch, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { LIVE_POLL_INTERVAL_MS, POLL_INTERVAL_MS } from '../../constants.ts'
import { isCancelledFailure } from '../../data/caller.ts'
import type { RepositoryCall, WatchState } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'

/** Counters the hook compares against, remembered between polls. */
export interface SignalBaseline {
  worktree: number
  references: number
}

/** Latest refresh callbacks read by the long-lived poll interval. */
export interface SignalHandlers {
  readonly onWorktreeChange: () => void | Promise<void>
  readonly onReferencesChange: () => void | Promise<void>
}

/** Inputs of {@link useWatchPoll}. */
export interface WatchPollOptions {
  readonly call: RepositoryCall
  readonly panelId: string
  readonly visible: boolean
  readonly repositoryKey: string | null
  readonly refs: PanelRefs
  readonly watching: boolean
  readonly baseline: { current: SignalBaseline | null }
  readonly fallbackWarned: { current: boolean }
  readonly handlers: { current: SignalHandlers }
  readonly setWatching: Dispatch<SetStateAction<boolean>>
  readonly mounted: () => boolean
}

/**
 * Poll the Host watch counters while visible.
 * @param options - poll inputs.
 */
export function useWatchPoll(options: WatchPollOptions): void {
  const {
    call,
    panelId,
    visible,
    repositoryKey,
    refs,
    watching,
    baseline,
    fallbackWarned,
    handlers,
    setWatching,
    mounted,
  } = options
  const pollInFlight = useRef(false)
  const setWatchingRef = useRef(setWatching)
  useLayoutEffect(() => {
    setWatchingRef.current = setWatching
  }, [setWatching])
  const updateWatching = useCallback((value: boolean): void => {
    setWatchingRef.current(value)
  }, [])

  useEffect(() => {
    if (!visible || repositoryKey === null) return undefined
    let active = true
    const controller = new AbortController()

    const poll = async (): Promise<void> => {
      if (!active || pollInFlight.current) return
      pollInFlight.current = true
      try {
        let state: WatchState
        try {
          state = await call('watch', { panel: panelId }, { signal: controller.signal })
        } catch (error) {
          if (!active || controller.signal.aborted || isCancelledFailure(error)) return
          if (!fallbackWarned.current) {
            fallbackWarned.current = true
            console.warn(
              '[git-sidepanel] live updates are unavailable; falling back to polling',
              error,
            )
          }
          if (active && mounted()) {
            baseline.current = null
            refs.watching.current = false
            updateWatching(false)
          }
          return
        }
        if (!active || controller.signal.aborted || !mounted()) return
        if (state.watching === true) fallbackWarned.current = false
        if (state.watching !== true) {
          baseline.current = null
          refs.watching.current = false
          updateWatching(false)
          return
        }
        if (!watching) {
          // The first watch after a fallback period: catch up once, then follow
          // the counters.
          baseline.current = { worktree: state.worktree, references: state.references }
          refs.watching.current = true
          updateWatching(true)
          await handlers.current.onReferencesChange()
          return
        }
        const previous = baseline.current
        if (previous === null) {
          baseline.current = { worktree: state.worktree, references: state.references }
          return
        }
        const worktreeMoved = state.worktree !== previous.worktree
        const referencesMoved = state.references !== previous.references
        if (!worktreeMoved && !referencesMoved) return
        if (refs.inFlight.current || refs.busy.current !== null || refs.confirm.current !== null) {
          // Leave the baseline alone so the next poll retries once the panel is
          // idle; a refresh would otherwise be skipped and the change lost.
          return
        }
        baseline.current = { worktree: state.worktree, references: state.references }
        if (referencesMoved) await handlers.current.onReferencesChange()
        else await handlers.current.onWorktreeChange()
      } finally {
        pollInFlight.current = false
      }
    }

    const timer = setInterval(
      () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        void poll()
      },
      watching ? LIVE_POLL_INTERVAL_MS : POLL_INTERVAL_MS,
    )
    return () => {
      active = false
      clearInterval(timer)
      controller.abort()
    }
  }, [
    visible,
    watching,
    call,
    panelId,
    refs,
    repositoryKey,
    baseline,
    fallbackWarned,
    handlers,
    updateWatching,
    mounted,
  ])
}
