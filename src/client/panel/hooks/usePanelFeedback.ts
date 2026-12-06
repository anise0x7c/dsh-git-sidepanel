/**
 * Panel feedback: the Toast notices and explicit-retry generations for the
 * failures the panel already renders. The owning panel keeps the failure state
 * itself; this hook only decides when a failure is reported, which retry the
 * notice offers, and when that same failure may be reported again.
 */

import { useRef, useState } from 'react'
import { errorText } from '../../git/format.ts'
import type { Notify } from '../../toast/notify.ts'
import type { Failure } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { useFailureToasts } from './useFailureToasts.ts'

/** Inputs of {@link usePanelFeedback}. */
export interface UsePanelFeedbackOptions {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Native Toast delivery. */
  readonly notify: Notify
  /** Whether a status answer has arrived at least once. */
  readonly hasStatus: boolean
  /** Failed status read. */
  readonly statusFailure: Failure | null
  /** Failed write action; it is reported but never retried from the notice. */
  readonly actionFailure: Failure | null
  /** Failed history read. */
  readonly historyFailure: Failure | null
  /** Failed commit-details read. */
  readonly detailsFailure: Failure | null
  /**
   * Clear the failed status and read it again. The caller owns the clearing
   * because the failure state lives in its status hook.
   */
  readonly retryStatus: () => void
  /** Read the history again. */
  readonly retryHistory: () => void
  /** Read the selected commit's details again. */
  readonly retryDetails: () => void
}

/**
 * Report the panel's failures as native Toast notices, once per failure, with
 * a retry action for the reads that can be repeated.
 *
 * The status notice is suppressed until the first status answer exists: a
 * failure during the initial load already owns the panel body, so it must not
 * stack a notification over the state that explains it. Every explicit retry
 * bumps its own generation, so a retry that fails with the same text reports
 * again even when the previous failure never cleared first. A write action
 * failure has no notice action: it must not be replayed implicitly.
 * @param options - failures, retry callbacks and Toast delivery.
 */
export function usePanelFeedback(options: UsePanelFeedbackOptions): void {
  const {
    t,
    notify,
    hasStatus,
    statusFailure,
    actionFailure,
    historyFailure,
    detailsFailure,
    retryStatus,
    retryHistory,
    retryDetails,
  } = options
  // One generation per retryable failure. An explicit retry bumps the entry's
  // generation so a retry that fails again reports a fresh notice even when
  // the previous failure never cleared first; repeated poll failures with the
  // same text stay suppressed.
  const retryGenerations = useRef<Record<string, number>>({})
  const [, setRetryTick] = useState(0)
  const retry = (key: string, run: () => void): void => {
    retryGenerations.current[key] = (retryGenerations.current[key] ?? 0) + 1
    setRetryTick((value) => value + 1)
    run()
  }
  useFailureToasts(
    [
      {
        key: 'status',
        // The first read renders its own state; a notice only follows a
        // refresh failure once the panel already shows a status.
        failure: hasStatus ? statusFailure : null,
        text: errorText(t, statusFailure),
        generation: retryGenerations.current.status ?? 0,
        action: {
          label: t('retry'),
          run: () => retry('status', retryStatus),
        },
      },
      { key: 'action', failure: actionFailure, text: errorText(t, actionFailure) },
      {
        key: 'history',
        failure: historyFailure,
        text: errorText(t, historyFailure),
        generation: retryGenerations.current.history ?? 0,
        action: {
          label: t('retry'),
          run: () => retry('history', retryHistory),
        },
      },
      {
        key: 'details',
        failure: detailsFailure,
        text: errorText(t, detailsFailure),
        generation: retryGenerations.current.details ?? 0,
        action: {
          label: t('retry'),
          run: () => retry('details', retryDetails),
        },
      },
    ],
    notify,
  )
}
