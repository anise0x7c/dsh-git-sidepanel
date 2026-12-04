/**
 * Git output state: whether the card is open, the lines read so far, the
 * cursor for the next read, and the polling that appends entries written while
 * the card stays open.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { MAX_OUTPUT_LINES, OUTPUT_POLL_INTERVAL_MS } from '../../constants.ts'
import { toFailure } from '../../data/caller.ts'
import type { Failure, OutputChannel, OutputEntry, RpcCall } from '../../types/domain.ts'
import type { PanelRefs } from '../menu.ts'

/** Inputs of {@link useOutputLog}. */
export interface UseOutputLogOptions {
  /** Panel RPC caller. */
  readonly call: RpcCall
  /** Shared panel refs. */
  readonly refs: PanelRefs
  /** Whether the tab is visible; polling stops while it is hidden. */
  readonly visible: boolean
  /** Channel this hook reads and clears. */
  readonly channel: OutputChannel
}

/** Git output card state and its controls. */
export interface OutputLogState {
  /** Whether the output card is showing. */
  readonly open: boolean
  /** Entries read from the Host, oldest first. */
  readonly lines: readonly OutputEntry[]
  /** Whether a read is running. */
  readonly loading: boolean
  /** Failed read or clear. */
  readonly failure: Failure | null
  /** Whether the Host dropped entries the card had not read. */
  readonly truncated: boolean
  /** Open the output card. */
  readonly show: () => void
  /** Close the output card. */
  readonly close: () => void
  /** Ask for entries newer than the current cursor. */
  readonly refresh: () => void
  /** Remove the Session's entries and empty the card. */
  readonly clear: () => void
}

/**
 * Read the Session's Git output on demand and poll while the card is open.
 * Lines survive closing the card; reopening catches up from the last cursor.
 * @param options - hook inputs.
 * @returns output card state and handlers.
 */
export function useOutputLog(options: UseOutputLogOptions): OutputLogState {
  const { call, refs, visible, channel } = options
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState<OutputEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [truncated, setTruncated] = useState(false)
  const cursor = useRef(0)
  const inFlight = useRef(false)
  const clearing = useRef(false)
  const generation = useRef(0)
  const hasLines = useRef(false)
  hasLines.current = lines.length > 0

  const load = useCallback(
    async (announce: boolean): Promise<void> => {
      if (!refs.mounted.current || inFlight.current || clearing.current) return
      inFlight.current = true
      const current = generation.current
      // Only the opening read and an explicit Refresh announce themselves. A
      // background poll must not replace the empty note with the loading note
      // once a second.
      if (announce && !hasLines.current) setLoading(true)
      try {
        const value = await call('output', { since: cursor.current, channel })
        if (!refs.mounted.current || generation.current !== current) return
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
        if (!refs.mounted.current || generation.current !== current) return
        setFailure(toFailure(error))
      } finally {
        inFlight.current = false
        if (refs.mounted.current && generation.current === current) setLoading(false)
      }
    },
    [call, refs, channel],
  )

  useEffect(() => {
    if (!open || !visible) return undefined
    void load(true)
    const timer = setInterval(() => {
      void load(false)
    }, OUTPUT_POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [open, visible, load])

  const show = useCallback((): void => {
    setOpen(true)
  }, [])

  const close = useCallback((): void => {
    setOpen(false)
  }, [])

  const refresh = useCallback((): void => {
    void load(true)
  }, [load])

  const clear = useCallback(async (): Promise<void> => {
    if (clearing.current) return
    clearing.current = true
    generation.current += 1
    try {
      await call('clear-output', { channel })
      if (!refs.mounted.current) return
      cursor.current = 0
      setLines([])
      setTruncated(false)
      setFailure(null)
    } catch (error) {
      if (!refs.mounted.current) return
      setFailure(toFailure(error))
    } finally {
      clearing.current = false
      if (refs.mounted.current) setLoading(false)
    }
  }, [call, refs, channel])

  return {
    open,
    lines,
    loading,
    failure,
    truncated,
    show,
    close,
    refresh,
    clear: () => {
      void clear()
    },
  }
}
