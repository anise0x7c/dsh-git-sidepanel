/**
 * Shared asynchronous guards for the panel hooks.
 *
 * Every read that answers later than the state it belongs to needs the same
 * three questions answered: is the panel still mounted, is this answer still
 * the newest request of its scope, and does it still belong to the repository
 * the panel shows. This module binds the pure scopes of `panel/async-guard.ts`
 * to one panel render, so a feature hook never spells out a `mounted` check, a
 * request counter or a repository generation of its own.
 */

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import type {
  IdentityGeneration,
  KeyedTokenScope,
  RepositoryIdentity,
  TokenScope,
} from '../async-guard.ts'
import {
  advanceGeneration,
  createKeyedTokenScope,
  createTokenScope,
  initialGeneration,
} from '../async-guard.ts'
import type { PanelRefs } from '../menu.ts'

/** Newest-request guard of one read scope. */
export interface RequestGuard {
  /** Whether the panel is still mounted. */
  readonly mounted: () => boolean
  /** Token of the newest request, without starting one. */
  readonly current: () => number
  /** Start a new request; every earlier in-flight answer becomes stale. */
  readonly begin: () => number
  /** Whether one token is still the newest request of a mounted panel. */
  readonly isCurrent: (token: number) => boolean
  /** Drop every in-flight answer without starting a new request. */
  readonly invalidate: () => void
}

/** Newest-request guard with one independent scope per key. */
export interface KeyedRequestGuard {
  /** Whether the panel is still mounted. */
  readonly mounted: () => boolean
  /** Start a new request for one key; earlier answers of that key go stale. */
  readonly begin: (key: string) => number
  /** Whether one token is still the newest request of its key. */
  readonly isCurrent: (key: string, token: number) => boolean
  /** Drop one key's in-flight answer without starting a new request. */
  readonly invalidate: (key: string) => void
}

/** Monotonic generation of one repository identity. */
export interface RepositoryGeneration {
  /** Generation number of the current identity; it only ever increases. */
  readonly token: number
  /** Generation number of the newest render, read from an async continuation. */
  readonly current: () => number
  /** Whether one token still names the current repository and caller. */
  readonly isCurrent: (token: number) => boolean
}

/**
 * Guard one read scope: the newest request wins, and nothing writes after the
 * panel unmounts.
 * @param refs - shared panel refs.
 * @returns the scope's mounted check and request tokens.
 */
export function useRequestGuard(refs: PanelRefs): RequestGuard {
  const scope = useRef<TokenScope>(createTokenScope()).current
  const mounted = useCallback((): boolean => refs.mounted.current, [refs])
  const current = useCallback((): number => scope.current(), [scope])
  const begin = useCallback((): number => scope.begin(), [scope])
  const isCurrent = useCallback(
    (candidate: number): boolean => refs.mounted.current && scope.isCurrent(candidate),
    [refs, scope],
  )
  const invalidate = useCallback((): void => {
    scope.invalidate()
  }, [scope])
  return useMemo(
    () => ({ mounted, current, begin, isCurrent, invalidate }),
    [mounted, current, begin, isCurrent, invalidate],
  )
}

/**
 * Guard one read scope per key, so reading or closing one entry never disturbs
 * another entry's in-flight answer.
 * @param refs - shared panel refs.
 * @returns the keyed mounted check and request tokens.
 */
export function useKeyedRequestGuard(refs: PanelRefs): KeyedRequestGuard {
  const scope = useRef<KeyedTokenScope>(createKeyedTokenScope()).current
  const mounted = useCallback((): boolean => refs.mounted.current, [refs])
  const begin = useCallback((key: string): number => scope.begin(key), [scope])
  const isCurrent = useCallback(
    (key: string, candidate: number): boolean =>
      refs.mounted.current && scope.isCurrent(key, candidate),
    [refs, scope],
  )
  const invalidate = useCallback(
    (key: string): void => {
      scope.invalidate(key)
    },
    [scope],
  )
  return useMemo(
    () => ({ mounted, begin, isCurrent, invalidate }),
    [mounted, begin, isCurrent, invalidate],
  )
}

/**
 * Number every repository identity the panel shows, so a read started for an
 * earlier repository or caller can never fill the current one.
 * @param identity - repository root and caller of this render.
 * @returns the current generation token and its freshness check.
 */
export function useRepositoryGeneration(identity: RepositoryIdentity): RepositoryGeneration {
  const committed = useRef<IdentityGeneration>(initialGeneration(identity))
  // Derive the next generation for this render without mutating the guard: a
  // render React discards must not advance the committed generation or make a
  // read from the still-visible repository look stale. The layout effect
  // commits the candidate only when the render does.
  const next = advanceGeneration(committed.current, identity)
  useLayoutEffect(() => {
    committed.current = next
  }, [next])
  const token = next.token
  const current = useCallback((): number => committed.current.token, [])
  const isCurrent = useCallback(
    (candidate: number): boolean => committed.current.token === candidate,
    [],
  )
  return useMemo(() => ({ token, current, isCurrent }), [token, current, isCurrent])
}
