/**
 * The `inert` attribute value for the React line the Host supplies.
 *
 * React 19 knows `inert` as a boolean attribute and treats an empty string as
 * false. React 18 does not know it at all: a boolean is dropped with a warning
 * and only a string reaches the DOM. A 0.2.2 Host seeds React 18.3 and a 0.2.3
 * Host seeds React 19.3, so one bundle has to satisfy both. A non-empty string
 * would be truthy in both, but React 19 warns about it, so the value follows
 * the major version instead.
 *
 * Delete this module once the 0.2.2 line is dropped and every Host seeds
 * React 19: pass `inert: true` in `GitPanel` and `Section`, drop the
 * `React.version` reads, and the string branch and its cast go with it.
 */

/**
 * The value React writes as `inert`.
 * @param reactVersion - React's reported version, such as `19.3.1`.
 * @returns `true` from React 19 on, and the empty string React 18 accepts.
 */
export function inertValue(reactVersion: string): boolean {
  // React 18's types describe no `inert`; its runtime only writes the string.
  return Number.parseInt(reactVersion, 10) >= 19 ? true : ('' as unknown as boolean)
}
