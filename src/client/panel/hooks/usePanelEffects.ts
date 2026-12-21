/**
 * Panel-level visual effects: Escape dismissal for the covering card, the
 * failure Toast reporting and the minimum progress-indicator visibility.
 */

import type { RefObject } from 'react'
import { PROGRESS_MIN_VISIBLE_MS } from '../../constants.ts'
import { useCardEscape } from './useCardEscape.ts'
import { useMinimumVisible } from './useMinimumVisible.ts'
import type { UsePanelFeedbackOptions } from './usePanelFeedback.ts'
import { usePanelFeedback } from './usePanelFeedback.ts'
import type { PanelSurfaceState } from './usePanelSurfaces.ts'

/** Inputs of {@link usePanelEffects}. */
export interface UsePanelEffectsOptions {
  /** Whether the panel's tab is visible. */
  readonly visible: boolean
  /** Panel root element. */
  readonly root: RefObject<HTMLDivElement | null>
  /** Covering card currently shown, or null. */
  readonly card: PanelSurfaceState['card']
  /** Whether a menu or prompt owns Escape. */
  readonly obstructed: boolean
  /** Close the open card. */
  readonly onCloseCard: () => void
  /** Failure-toast inputs owned by the repository and action hooks. */
  readonly feedback: UsePanelFeedbackOptions
  /** Whether loading or a running action should keep the progress bar up. */
  readonly progressActive: boolean
}

/**
 * Bind the panel's card-exit, failure-toast and progress-visibility effects.
 * @param options - visibility, card and feedback inputs.
 * @returns whether the progress indicator is currently visible.
 */
export function usePanelEffects(options: UsePanelEffectsOptions): boolean {
  const { visible, root, card, obstructed, onCloseCard, feedback, progressActive } = options
  useCardEscape({
    visible,
    root,
    cardOpen: card !== null,
    obstructed,
    close: onCloseCard,
  })
  usePanelFeedback(feedback)
  return useMinimumVisible(progressActive, PROGRESS_MIN_VISIBLE_MS)
}
