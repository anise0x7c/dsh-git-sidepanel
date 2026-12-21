/**
 * Pure matching rules for the toolbar repository and branch picker.
 *
 * These helpers contain no React or DOM access so the picker's filter and
 * parent-path display can be checked without mounting the panel.
 */

/**
 * Whether one value contains the filter text, case-insensitively.
 * @param query - lowercased filter text; empty matches everything.
 * @param values - values to search.
 * @returns true when no filter is active or one value matches.
 */
export function matchesPickerFilter(query: string, ...values: readonly string[]): boolean {
  if (query === '') return true
  return values.some((value) => value.toLowerCase().includes(query))
}

/**
 * Return the parent directory of a repository's relative path, so a nested
 * repository shows where it sits without repeating its own name.
 * @param relativePath - path below the Session directory, or the empty string.
 * @returns the parent path, or null when the repository sits at the top level.
 */
export function pickerParentPath(relativePath: string): string | null {
  const cut = relativePath.lastIndexOf('/')
  return cut <= 0 ? null : relativePath.slice(0, cut)
}
