/**
 * Pure request token guards.
 *
 * A read that answers later than the state it belongs to must be dropped.
 * Panel reads and writes keep their bookkeeping in the read/write runtimes;
 * the settings form still uses these pure scopes, which stay directly testable
 * without React, a DOM or a build.
 */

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
