/**
 * Pure request and repository guards.
 *
 * A read that answers later than the state it belongs to must be dropped, and
 * the reason is always the same: the panel unmounted, a newer request of the
 * same scope started, or the repository changed. Panel reads and writes keep
 * their bookkeeping in the read/write runtimes; the settings page still uses
 * these pure scopes, which stay directly testable without React, a DOM or a
 * build.
 */

import type { RepositoryCall } from '../types/domain.ts'

/** Monotonic request tokens of one read scope. */
export interface TokenScope {
  /** Newest token, without starting a new request. */
  readonly current: () => number
  /** Start a new request and return its token; earlier tokens go stale. */
  readonly begin: () => number
  /** Whether one token is still the newest of this scope. */
  readonly isCurrent: (token: number) => boolean
  /** Drop every in-flight answer without starting a new request. */
  readonly invalidate: () => void
}

/** Monotonic request tokens with one independent scope per key. */
export interface KeyedTokenScope {
  /** Start a new request for one key and return its token. */
  readonly begin: (key: string) => number
  /** Whether one token is still the newest request of its key. */
  readonly isCurrent: (key: string, token: number) => boolean
  /** Drop one key's in-flight answer without starting a new request. */
  readonly invalidate: (key: string) => void
}

/** Repository identity one read belongs to. */
export interface RepositoryIdentity {
  /** Repository root, or null outside a repository. */
  readonly root: string | null
  /** Session caller the read used. */
  readonly call: RepositoryCall
  /** Host-assigned repository identity, or null outside a repository. */
  readonly repoId?: string | null
}

/** One repository generation: the identity it was issued for and its number. */
export interface IdentityGeneration {
  /** Identity this token was issued for. */
  readonly identity: RepositoryIdentity
  /** Monotonic generation number; it only ever increases. */
  readonly token: number
}

/**
 * Create one request scope. Tokens start at zero and only increase, so a
 * dropped request can never become current again.
 * @returns the scope's token operations.
 */
export function createTokenScope(): TokenScope {
  let token = 0
  return {
    current: () => token,
    begin: () => {
      token += 1
      return token
    },
    isCurrent: (candidate) => token === candidate,
    invalidate: () => {
      token += 1
    },
  }
}

/**
 * Create one request scope per key, so reading or closing one entry never
 * disturbs another entry's in-flight answer.
 * @returns the keyed scope's token operations.
 */
export function createKeyedTokenScope(): KeyedTokenScope {
  const tokens = new Map<string, number>()
  const bump = (key: string): number => {
    const next = (tokens.get(key) ?? 0) + 1
    tokens.set(key, next)
    return next
  }
  return {
    begin: bump,
    isCurrent: (key, candidate) => tokens.get(key) === candidate,
    invalidate: (key) => {
      bump(key)
    },
  }
}

/**
 * Start the generation of one repository identity.
 * @param identity - repository root and caller of the first render.
 * @returns generation zero for that identity.
 */
export function initialGeneration(identity: RepositoryIdentity): IdentityGeneration {
  return { identity, token: 0 }
}

/**
 * Advance the generation when the repository or its caller changed. The token
 * increases on every change, including A -> B -> A, so a read started for an
 * earlier identity can never become current again.
 * @param generation - generation of the previous render.
 * @param identity - repository root and caller of this render.
 * @returns the same generation when nothing changed, otherwise the next one.
 */
export function advanceGeneration(
  generation: IdentityGeneration,
  identity: RepositoryIdentity,
): IdentityGeneration {
  if (
    generation.identity.root === identity.root &&
    generation.identity.call === identity.call &&
    (generation.identity.repoId ?? null) === (identity.repoId ?? null)
  ) {
    return generation
  }
  return { identity, token: generation.token + 1 }
}
