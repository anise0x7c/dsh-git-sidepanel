/**
 * Git output state for one channel: the lines read so far, the cursor for the
 * next read, and the polling that appends entries written while the channel's
 * card is showing. The panel owns whether the card is open; the hook only reads
 * when the panel says this channel is the active one.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MAX_OUTPUT_LINES, OUTPUT_POLL_INTERVAL_MS } from '../../constants.ts'
import { isCancelledFailure, toFailure } from '../../data/caller.ts'
import type { Failure, OutputChannel, OutputEntry, SessionCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'
import { useRequestGuard } from './guards.ts'

/** Inputs of {@link useOutputLog}. */
export interface UseOutputLogOptions {
  /** Panel RPC caller. */
  readonly call: SessionCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Whether the tab is visible; polling stops while it is hidden. */
  readonly visible: boolean
  /** Whether this channel's card is the one showing. */
  readonly active: boolean
  /** Channel this hook reads and clears. */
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
 * Read one channel's Git output on demand and poll while it stays active.
 *
 * Lines survive the card closing; becoming active again catches up from the last
 * cursor. Only the active and visible channel polls, so swapping channels closes
 * the previous channel's cursor without discarding its cached lines.
 * @param options - hook inputs.
 * @returns output cache and handlers.
 */
export function useOutputLog(options: UseOutputLogOptions): OutputLogState {
  const { call, refs, visible, active, channel } = options
  const [lines, setLines] = useState<OutputEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [truncated, setTruncated] = useState(false)
  const cursor = useRef(0)
  const inFlight = useRef(false)
  const clearing = useRef(false)
  const hasLines = useRef(false)
  const abortLoad = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    hasLines.current = lines.length > 0
  }, [lines])
  const guard = useRequestGuard(refs)

  const load = useCallback(
    async (announce: boolean): Promise<void> => {
      if (!guard.mounted() || inFlight.current || clearing.current) return
      inFlight.current = true
      const token = guard.current()
      abortLoad.current?.abort()
      const controller = new AbortController()
      abortLoad.current = controller
      // Only the opening read and an explicit Refresh announce themselves. A
      // background poll must not replace the empty note with the loading note
      // once a second.
      if (announce && !hasLines.current) setLoading(true)
      try {
        const value = await call(
          'output',
          { since: cursor.current, channel },
          { signal: controller.signal },
        )
        if (controller.signal.aborted || !guard.isCurrent(token)) return
        const incoming = Array.isArray(value.entries) ? value.entries : []
        if (incoming.length > 0) {
          setLines((previous) => {
            const seen = new Set(previous.map((entry) => entry.seq))
            const appended = incoming.filter((entry) => !seen.has(entry.seq))
            return [...previous, ...appended].slice(-MAX_OUTPUT_LINES)
          })
        }
        if (typeof value.cursor === 'number') cursor.current = value.cursor
        if (value.truncated === true) setTruncated(true)
        setFailure(null)
      } catch (error) {
        if (controller.signal.aborted || isCancelledFailure(error) || !guard.isCurrent(token))
          return
        setFailure(toFailure(error))
      } finally {
        if (abortLoad.current === controller) abortLoad.current = null
        inFlight.current = false
        if (guard.isCurrent(token)) setLoading(false)
      }
    },
    [call, guard, channel],
  )

  useEffect(() => {
    if (!active || !visible) return undefined
    void load(true)
    const timer = setInterval(() => {
      void load(false)
    }, OUTPUT_POLL_INTERVAL_MS)
    return () => {
      clearInterval(timer)
      abortLoad.current?.abort()
      abortLoad.current = null
    }
  }, [active, visible, load])

  const refresh = useCallback((): void => {
    void load(true)
  }, [load])

  const clear = useCallback(async (): Promise<void> => {
    if (clearing.current) return
    clearing.current = true
    guard.invalidate()
    try {
      await call('clear-output', { channel })
      if (!guard.mounted()) return
      cursor.current = 0
      setLines([])
      setTruncated(false)
      setFailure(null)
    } catch (error) {
      if (!guard.mounted()) return
      setFailure(toFailure(error))
    } finally {
      clearing.current = false
      if (guard.mounted()) setLoading(false)
    }
  }, [call, guard, channel])

  return {
    lines,
    loading,
    failure,
    truncated,
    refresh,
    clear: () => {
      void clear()
    },
  }
}
