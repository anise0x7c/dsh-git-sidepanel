/**
 * One output channel's binding: the panel model owns its lines, cursor, loading,
 * failure, clearing and request generation; the read runtime owns the request,
 * polling timer and abort controller. This hook only selects the channel state
 * and dispatches refresh and clear intents.
 */

import { useCallback } from 'react'
import type { Failure, OutputChannel, OutputEntry } from '../../types/domain.ts'
import { selectOutputCommit, selectOutputGit, selectOutputPlugin } from '../panel-model.ts'
import type { PanelStore } from '../panel-store.ts'
import { usePanelSelector } from './usePanelStore.ts'

/** Inputs of {@link useOutputLog}. */
export interface UseOutputLogOptions {
  /** Panel store holding the output channel slice. */
  readonly store: PanelStore
  /** Channel this binding reads and clears. */
  readonly channel: OutputChannel
}

/** One channel's output cache and its controls. */
export interface OutputLogState {
  /** Entries read from the Host, oldest first. */
  readonly lines: readonly OutputEntry[]
  /** Whether a read is running. */
  readonly loading: boolean
  /** Failed read or clear. */
  readonly failure: Failure | null
  /** Whether the Host dropped entries the card had not read. */
  readonly truncated: boolean
  /** Ask for entries newer than the current cursor. */
  readonly refresh: () => void
  /** Remove the Session's entries and empty the card. */
  readonly clear: () => void
}

/**
 * Select one output channel's state and bind its intents.
 * @param options - store and channel.
 * @returns output cache and handlers.
 */
export function useOutputLog(options: UseOutputLogOptions): OutputLogState {
  const { store, channel } = options
  const selector =
    channel === 'git'
      ? selectOutputGit
      : channel === 'commit'
        ? selectOutputCommit
        : selectOutputPlugin
  const slice = usePanelSelector(store, selector)

  const refresh = useCallback((): void => {
    store.dispatch({ type: 'output/refresh-requested', channel })
  }, [store, channel])

  const clear = useCallback((): void => {
    store.dispatch({ type: 'output/clear-requested', channel })
  }, [store, channel])

  return {
    lines: slice.lines,
    loading: slice.loading,
    failure: slice.failure,
    truncated: slice.truncated,
    refresh,
    clear,
  }
}
