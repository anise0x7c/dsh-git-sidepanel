/**
 * Output-channel read, clear and polling transitions.
 */

import { MAX_OUTPUT_LINES } from '../../constants.ts'
import type { OutputChannel } from '../../types/domain.ts'
import type { PanelEffect, ReadOutputEffect, TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import type { OutputChannelState, OutputSlice, PanelState } from './state.ts'

/** Read one output channel's slice. */
export function outputChannelState(
  output: OutputSlice,
  channel: OutputChannel,
): OutputChannelState {
  if (channel === 'git') return output.git
  if (channel === 'commit') return output.commit
  return output.plugin
}

/** Replace one output channel's slice, keeping the other channels' identity. */
export function replaceOutputChannel(
  output: OutputSlice,
  channel: OutputChannel,
  state: OutputChannelState,
): OutputSlice {
  if (channel === 'git') return { ...output, git: state }
  if (channel === 'commit') return { ...output, commit: state }
  return { ...output, plugin: state }
}

/**
 * Begin one output read if the channel is neither clearing nor already reading.
 * @param output - current output slice.
 * @param channel - channel to read.
 * @param announce - whether an empty channel shows its loading notice.
 * @returns next output slice and the read effect, or null when deduplicated.
 */
export function beginOutputRead(
  output: OutputSlice,
  channel: OutputChannel,
  announce: boolean,
): { readonly output: OutputSlice; readonly effect: ReadOutputEffect | null } {
  const slice = outputChannelState(output, channel)
  if (slice.clearing || slice.inFlight) return { output, effect: null }
  const requestId = slice.requestId + 1
  const loading = slice.loading || (announce && !slice.hasLines)
  const next = replaceOutputChannel(output, channel, {
    ...slice,
    requestId,
    inFlight: true,
    loading,
  })
  return {
    output: next,
    effect: { type: 'read-output', channel, requestId, cursor: slice.cursor },
  }
}

/**
 * Cancel one output channel's active read when its card stops polling it.
 * @param output - current output slice.
 * @param channel - channel leaving the active/visible position.
 * @param effects - effects to append the cancel request to.
 * @returns next output slice.
 */
export function cancelOutputReadOnLeave(
  output: OutputSlice,
  channel: OutputChannel,
  effects: PanelEffect[],
): OutputSlice {
  const slice = outputChannelState(output, channel)
  if (!slice.inFlight && !slice.clearing) return output
  effects.push({ type: 'cancel-output-read', channel })
  if (!slice.inFlight) return output
  return replaceOutputChannel(output, channel, {
    ...slice,
    requestId: slice.requestId + 1,
    inFlight: false,
    loading: slice.clearing ? slice.loading : false,
  })
}

/**
 * Start or stop output polling when the card, channel or visibility changes.
 * @param result - core transition result.
 * @returns the result with output poll effects and state reconciled.
 */
export function reconcileOutputPolling(result: TransitionResult): TransitionResult {
  const after = result.state
  const target =
    after.surfaces.card?.kind === 'output' && after.output.visible ? after.surfaces.channel : null
  const currentPoll = after.output.pollChannel
  if (target === currentPoll) return result
  let output = after.output
  const effects: PanelEffect[] = [...result.effects]
  if (currentPoll !== null) {
    output = cancelOutputReadOnLeave(output, currentPoll, effects)
    effects.push({ type: 'stop-output-poll', channel: currentPoll, pollId: output.pollId })
    output = { ...output, pollChannel: null }
  }
  if (target !== null) {
    const pollId = output.pollId + 1
    output = { ...output, pollChannel: target, pollId }
    effects.push({ type: 'start-output-poll', channel: target, pollId })
    const begun = beginOutputRead(output, target, true)
    output = begun.output
    if (begun.effect !== null) effects.push(begun.effect)
  }
  return { state: { ...after, output }, effects }
}

type OutputEvent = Extract<PanelEvent, { type: `output/${string}` }>

/**
 * Apply one output-channel event.
 */
export function transitionOutput(state: PanelState, event: OutputEvent): TransitionResult {
  switch (event.type) {
    case 'output/visibility-set': {
      if (state.output.visible === event.visible) return { state, effects: [] }
      return {
        state: { ...state, output: { ...state.output, visible: event.visible } },
        effects: [],
      }
    }
    case 'output/refresh-requested': {
      const begun = beginOutputRead(state.output, event.channel, true)
      if (begun.effect === null) return { state, effects: [] }
      return {
        state: { ...state, output: begun.output },
        effects: [begun.effect],
      }
    }
    case 'output/poll-tick': {
      if (state.output.pollChannel !== event.channel || state.output.pollId !== event.pollId) {
        return { state, effects: [] }
      }
      const begun = beginOutputRead(state.output, event.channel, false)
      if (begun.effect === null) return { state, effects: [] }
      return {
        state: { ...state, output: begun.output },
        effects: [begun.effect],
      }
    }
    case 'output/loaded': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const incoming = Array.isArray(event.entries) ? event.entries : []
      let lines = slice.lines
      let hasLines = slice.hasLines
      if (incoming.length > 0) {
        const seen = new Set(slice.lines.map((entry) => entry.seq))
        const appended = incoming.filter((entry) => !seen.has(entry.seq))
        lines = [...slice.lines, ...appended].slice(-MAX_OUTPUT_LINES)
        hasLines = lines.length > 0
      }
      const next: OutputChannelState = {
        ...slice,
        lines,
        loading: false,
        failure: null,
        truncated: slice.truncated || event.truncated === true,
        cursor: typeof event.cursor === 'number' ? event.cursor : slice.cursor,
        inFlight: false,
        hasLines,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/load-failed': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const next: OutputChannelState = {
        ...slice,
        loading: false,
        failure: event.failure,
        inFlight: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/load-cancelled': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.requestId !== event.requestId || !slice.inFlight) {
        return { state, effects: [] }
      }
      const next: OutputChannelState = { ...slice, loading: false, inFlight: false }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/clear-requested': {
      const slice = outputChannelState(state.output, event.channel)
      if (slice.clearing) return { state, effects: [] }
      const clearId = slice.clearId + 1
      const next: OutputChannelState = {
        ...slice,
        clearId,
        clearing: true,
        requestId: slice.requestId + 1,
        inFlight: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [{ type: 'clear-output', channel: event.channel, clearId }],
      }
    }
    case 'output/cleared': {
      const slice = outputChannelState(state.output, event.channel)
      if (!slice.clearing || slice.clearId !== event.clearId) return { state, effects: [] }
      const next: OutputChannelState = {
        ...slice,
        lines: [],
        loading: false,
        failure: null,
        truncated: false,
        cursor: 0,
        inFlight: false,
        clearing: false,
        hasLines: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
    case 'output/clear-failed': {
      const slice = outputChannelState(state.output, event.channel)
      if (!slice.clearing || slice.clearId !== event.clearId) return { state, effects: [] }
      const next: OutputChannelState = {
        ...slice,
        loading: false,
        failure: event.failure,
        inFlight: false,
        clearing: false,
      }
      return {
        state: { ...state, output: replaceOutputChannel(state.output, event.channel, next) },
        effects: [],
      }
    }
  }
}
