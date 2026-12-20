/**
 * Presence for one animated surface. A surface that closes is still mounted
 * while its exit animation runs, so the caller keeps rendering the content it
 * rendered last; the surface unmounts when the animation is over. The panel
 * owns what the content is and whether it is open; this hook only keeps that
 * content alive long enough to play the exit.
 */

import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** The animation a mounted surface plays. */
export type MotionPhase = 'enter' | 'leave'

/** Content to render plus the mount state and motion phase of one surface. */
export interface SurfacePresence {
  /** Content to render now: the live node, or the last shown content while leaving. */
  readonly node: React.ReactNode
  /** Whether the surface stays mounted, including during its exit. */
  readonly mounted: boolean
  /** Animation to play: an open surface always enters. */
  readonly phase: MotionPhase
}

/**
 * Keep a surface mounted until its exit animation ends.
 *
 * The first non-null node is snapshotted as it commits, so closing a surface
 * keeps rendering exactly the content the panel showed last even after the
 * panel has discarded the state behind it. The effect owns the exit timer, so
 * reopening the surface in the meantime clears it and the surface never
 * disappears under the new content.
 * @param node - content while the surface is open, or null while it is closed.
 * @param exitMs - exit animation duration; the surface unmounts after it.
 * @returns content to render, mount state and motion phase.
 */
export function useSurfacePresence(node: React.ReactNode, exitMs: number): SurfacePresence {
  const open = node !== null && node !== undefined
  const [mountedState, setMountedState] = useState(open)
  const snapshot = useRef<React.ReactNode>(null)
  // The effect decides from the state the render just committed, which the
  // effect itself may not have observed yet.
  const mountedRef = useRef(mountedState)
  useLayoutEffect(() => {
    mountedRef.current = mountedState
  }, [mountedState])

  // The snapshot is written from a layout effect rather than during render: the
  // content of the last committed open surface, not a node that never painted,
  // is what the exit shows.
  useLayoutEffect(() => {
    if (open) snapshot.current = node
  }, [node, open])

  useEffect(() => {
    if (open) {
      setMountedState(true)
      return undefined
    }
    if (!mountedRef.current) return undefined
    const timer = setTimeout(() => setMountedState(false), exitMs)
    return () => clearTimeout(timer)
  }, [open, exitMs])

  const mounted = open || mountedState
  const phase: MotionPhase = open || !mountedState ? 'enter' : 'leave'
  return {
    node: mounted ? (open ? node : snapshot.current) : null,
    mounted,
    phase,
  }
}
