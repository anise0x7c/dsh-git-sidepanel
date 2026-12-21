/**
 * Live repository updates: keep the panel in step with changes made outside
 * DSH without re-reading Git on a timer.
 *
 * The Host watches the repository and exposes two monotonic counters. This
 * hook subscribes the panel when it mounts (and again when its repository
 * changes), asks for the counters on a short interval while the tab is visible,
 * and turns a counter move into the smallest refresh that keeps the panel
 * accurate: a working-tree/index move refreshes the status only, while a
 * `HEAD`/reference move also re-reads the graph references. When the Host
 * cannot watch, the hook reports `watching: false` and the periodic status
 * check in `useRepoStatus` stays in charge as the fallback.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isCancelledFailure } from '../../data/caller.ts'
import type { RepositoryCall, SessionCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'
import { type SignalBaseline, type SignalHandlers, useWatchPoll } from './useWatchPoll.ts'

/** Inputs of {@link useLiveUpdates}. */
export interface UseLiveUpdatesOptions {
  /** Repository-scoped RPC caller for the watch counters. */
  readonly call: RepositoryCall
  /** Session-addressed caller for releasing the panel subscription. */
  readonly sessionCall: SessionCall
  /** Per-panel identity the Host keys the subscription by. */
  readonly panelId: string
  /** Whether the tab is visible. */
  readonly visible: boolean
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
  /** Current Host-assigned identity for the subscription release, or null. */
  readonly targetRepoId: string | null
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Refresh after the working tree or index changed. */
  readonly onWorktreeChange: () => void | Promise<void>
  /** Refresh after `HEAD` or a reference changed. */
  readonly onReferencesChange: () => void | Promise<void>
}

/** Live-update state. */
export interface LiveUpdatesState {
  /** Whether the Host is watching the panel's repository. */
  readonly watching: boolean
}

/**
 * Release this panel's Host subscription when the panel truly unmounts.
 * Repository switches replace the subscription through the new watch call;
 * releasing from a dependency cleanup would race it with a stale target.
 * @param sessionCall - Session-addressed RPC caller.
 * @param panelId - per-panel identity used by the Host subscription.
 * @param refs - shared panel refs.
 * @param target - latest repository identity this panel subscribed to.
 */
function useReleaseSubscription(
  sessionCall: SessionCall,
  panelId: string,
  refs: PanelRefs,
  target: { readonly current: string | null },
): void {
  useEffect(
    () => () => {
      refs.watching.current = false
      const repoId = target.current
      if (repoId === null) return
      void sessionCall('unwatch', { panel: panelId, repoId }).catch((error: unknown) => {
        if (!isCancelledFailure(error)) {
          console.warn(
            '[git-sidepanel] the repository watcher subscription could not be released',
            error,
          )
        }
      })
    },
    [sessionCall, panelId, refs, target],
  )
}

/**
 * Subscribe, poll and classify repository change signals.
 * @param options - hook inputs.
 * @returns whether the Host is watching the repository.
 */
export function useLiveUpdates(options: UseLiveUpdatesOptions): LiveUpdatesState {
  const {
    call,
    sessionCall,
    panelId,
    visible,
    repositoryKey,
    targetRepoId,
    refs,
    onWorktreeChange,
    onReferencesChange,
  } = options
  const [watching, setWatching] = useState(false)
  const baseline = useRef<SignalBaseline | null>(null)
  // The latest repository this panel subscribed to, kept for the unmount
  // release without making the subscription effect clean up on a switch.
  const target = useRef<string | null>(null)
  // One warning per fallback episode: the poll keeps retrying, so a Host that
  // cannot watch must not print a line every five seconds.
  const fallbackWarned = useRef(false)
  // The command bus pattern: the interval keeps one stable identity and reads
  // the handlers of the newest render through this ref.
  const handlers = useRef<SignalHandlers>({ onWorktreeChange, onReferencesChange })
  useEffect(() => {
    handlers.current = { onWorktreeChange, onReferencesChange }
  })
  // The periodic status check reads this to stand down while the Host watches.
  useLayoutEffect(() => {
    refs.watching.current = watching
  }, [refs, watching])
  useLayoutEffect(() => {
    if (targetRepoId !== null) target.current = targetRepoId
  }, [targetRepoId])
  const { mounted } = useRequestGuard(refs)

  useEffect(() => {
    if (repositoryKey === null || targetRepoId === null) {
      baseline.current = null
      refs.watching.current = false
      setWatching(false)
      return undefined
    }
    const controller = new AbortController()
    const subscribe = async (): Promise<void> => {
      try {
        const state = await call('watch', { panel: panelId }, { signal: controller.signal })
        if (controller.signal.aborted || !mounted()) return
        baseline.current = { worktree: state.worktree, references: state.references }
        refs.watching.current = state.watching === true
        setWatching(state.watching === true)
        if (state.watching === true) fallbackWarned.current = false
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error)) return
        // An older Host or a failed subscription: keep the periodic fallback.
        if (!fallbackWarned.current) {
          fallbackWarned.current = true
          console.warn(
            '[git-sidepanel] live updates are unavailable; falling back to polling',
            error,
          )
        }
        if (mounted()) {
          baseline.current = null
          refs.watching.current = false
          setWatching(false)
        }
      }
    }
    void subscribe()
    return () => {
      controller.abort()
    }
  }, [call, panelId, refs, repositoryKey, targetRepoId, mounted])

  useWatchPoll({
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
  })
  useReleaseSubscription(sessionCall, panelId, refs, target)

  return { watching }
}
