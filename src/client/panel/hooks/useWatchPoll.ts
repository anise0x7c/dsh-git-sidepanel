/**
 * Poll the Host watch counters while visible.
 *
 * The runtime service owns the at-most-one in-flight poll (including its
 * resulting refresh) and the signal classification; this hook keeps only the
 * browser interval lifecycle and the tab visibility check.
 */

import { useEffect } from 'react'
import { LIVE_POLL_INTERVAL_MS, POLL_INTERVAL_MS } from '../../constants.ts'
import type { PanelReadRuntime } from '../panel-read-runtime.ts'

/** Inputs of {@link useWatchPoll}. */
export interface UseWatchPollOptions {
  /** Panel read runtime owning watch polling. */
  readonly runtime: PanelReadRuntime
  /** Per-panel identity used by the Host watch subscription. */
  readonly panelId: string
  /** Whether the tab is visible. */
  readonly visible: boolean
  /** Whether the Host is watching the selected repository. */
  readonly watching: boolean
  /** Stable selected repository key, or null when none is selected. */
  readonly repositoryKey: string | null
}

/**
 * Poll the Host watch counters while visible.
 * @param options - poll inputs.
 */
export function useWatchPoll(options: UseWatchPollOptions): void {
  const { runtime, panelId, visible, watching, repositoryKey } = options

  useEffect(() => {
    if (!visible || repositoryKey === null) return undefined
    const timer = setInterval(
      () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        void runtime.live.poll(panelId)
      },
      watching ? LIVE_POLL_INTERVAL_MS : POLL_INTERVAL_MS,
    )
    return () => {
      clearInterval(timer)
      runtime.live.cancelPoll()
    }
  }, [runtime, panelId, visible, watching, repositoryKey])
}
