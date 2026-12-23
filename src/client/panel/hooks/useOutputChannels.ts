/**
 * The three output channels of the Git output card.
 *
 * Each channel's state lives independently in the panel model; the card's
 * visibility and active-channel polling are driven by the model and read
 * runtime. This hook composes the three channel selectors and returns the
 * channel the card currently shows.
 */

import type { OutputChannel } from '../../types/domain.ts'
import type { PanelStore } from '../panel-store.ts'
import { type OutputLogState, useOutputLog } from './useOutputLog.ts'

/** Inputs of {@link useOutputChannels}. */
export interface UseOutputChannelsOptions {
  /** Panel store holding the output channels and surfaces. */
  readonly store: PanelStore
  /** Whether the tab is visible; the panel runtime reports it to the model. */
  readonly visible: boolean
  /** Whether the output card is showing at all. */
  readonly active: boolean
  /** Channel the card currently shows. */
  readonly channel: OutputChannel
}

/** Every channel's cache and the one the card shows. */
export interface OutputChannelsState {
  /** The Git channel. */
  readonly git: OutputLogState
  /** The AI commit channel. */
  readonly commit: OutputLogState
  /** The plugin channel. */
  readonly plugin: OutputLogState
  /** State of the channel the card shows. */
  readonly current: OutputLogState
}

/**
 * Select all three output channels.
 * @param options - store, visibility, card presence and current channel.
 * @returns every channel and the one the card shows.
 */
export function useOutputChannels(options: UseOutputChannelsOptions): OutputChannelsState {
  const { store, channel } = options
  const git = useOutputLog({ store, channel: 'git' })
  const commit = useOutputLog({ store, channel: 'commit' })
  const plugin = useOutputLog({ store, channel: 'plugin' })
  const current = { git, commit, plugin }[channel]
  return { git, commit, plugin, current }
}
