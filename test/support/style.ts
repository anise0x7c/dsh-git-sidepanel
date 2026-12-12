/**
 * Test helpers for the scoped stylesheet.
 *
 * The DOM keeps the historical `dshgg-<name>` alias, but the injected CSS only
 * matches the scoped selector (`dshgg-<name>_<hash>`). Structural assertions
 * are written against the alias, so this helper removes the deterministic
 * scope suffix from a runtime sheet before matching.
 */

/** Six hexadecimal characters appended by `scripts/css-modules.ts`. */
const SCOPE_SUFFIX = /\.dshgg-([A-Za-z0-9-]+)_[0-9a-f]{6}/g

/**
 * Replace every scoped class selector with its stable alias.
 * @param css - injected stylesheet text.
 * @returns the same sheet with `dshgg-name_hash` classes folded to `dshgg-name`.
 */
export function normalizeScopedStyles(css: string): string {
  return css.replace(SCOPE_SUFFIX, '.dshgg-$1')
}
