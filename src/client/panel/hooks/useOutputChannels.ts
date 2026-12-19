/**
 * The three output channels of the Git output card.
 *
 * Each channel keeps its own cursor, cached lines and polling, and only the
 * channel the card shows polls. The panel asks for the channels once and reads
 * the one it displays, so swapping tabs never discards another channel's lines.
 */

import type { OutputChannel, SessionCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { type OutputLogState, useOutputLog } from './useOutputLog.ts'

/** Inputs of {@link useOutputChannels}. */
export interface UseOutputChannelsOptions {
  /** Panel RPC caller. */
  readonly call: SessionCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Whether the tab is visible; polling stops while it is hidden. */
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
 * Own the three output channels.
 * @param options - hook inputs.
 * @returns every channel and the one the card shows.
 */
export function useOutputChannels(options: UseOutputChannelsOptions): OutputChannelsState {
  const { call, refs, visible, active, channel } = options
  const git = useOutputLog({
    call,
    refs,
    visible,
    channel: 'git',
    active: active && channel === 'git',
  })
  const commit = useOutputLog({
    call,
    refs,
    visible,
    channel: 'commit',
    active: active && channel === 'commit',
  })
  const plugin = useOutputLog({
    call,
    refs,
    visible,
    channel: 'plugin',
    active: active && channel === 'plugin',
  })
  const current = { git, commit, plugin }[channel]
  return { git, commit, plugin, current }
}
