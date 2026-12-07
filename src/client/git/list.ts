/**
 * Pure ordering for the browser half's flat change lists.
 *
 * The three change groups and a commit's changed files are single-layer lists,
 * so the only structural decision left is their display order: by
 * repository-relative path by default, or by file name or status letter when
 * the workspace menu selects it. `format.ts` owns the row fields the list
 * carries.
 */

import type { ChangeSort } from '../types/domain.ts'
import { baseName } from './format.ts'

/** Row fields the display order reads. */
export interface ChangeSortRow {
  /** Repository-relative path. */
  readonly path: string
  /** Display letter of the group the row belongs to; the status order compares it. */
  readonly letter?: string
}

/** Collation shared by every order: numeric runs as numbers, case-insensitive. */
const COLLATOR: Intl.CollatorOptions = { numeric: true, sensitivity: 'base' }

/**
 * Compare two display strings with the list's shared collation.
 * @param left - first text.
 * @param right - second text.
 * @returns locale comparison result.
 */
function compareText(left: string, right: string): number {
  return left.localeCompare(right, undefined, COLLATOR)
}

/**
 * Compare two rows in one of the panel's display orders.
 *
 * The path order compares repository-relative paths with numeric runs as
 * numbers, case-insensitively, so `a2.js` precedes `a10.js`. The name order
 * compares the file name first and the full path only as a tie-break; the
 * status order compares the display letter first and the full path as a
 * tie-break. Equal rows keep their input order.
 * @param left - first row.
 * @param right - second row.
 * @param sort - display order; defaults to the path order.
 * @returns negative, zero or positive comparison result.
 */
export function compareChangeEntries(
  left: ChangeSortRow,
  right: ChangeSortRow,
  sort: ChangeSort = 'path',
): number {
  if (sort === 'name') {
    const byName = compareText(baseName(left.path), baseName(right.path))
    if (byName !== 0) return byName
    return compareText(left.path, right.path)
  }
  if (sort === 'status') {
    const byLetter = compareText(left.letter ?? '', right.letter ?? '')
    if (byLetter !== 0) return byLetter
    return compareText(left.path, right.path)
  }
  return compareText(left.path, right.path)
}

/**
 * Sort rows into the panel's single-layer display order.
 *
 * Paths compare case-insensitively with numeric runs compared as numbers, so
 * `a2.js` precedes `a10.js`; equal rows keep their input order. The input
 * array is not mutated.
 * @param entries - rows carrying a repository-relative path.
 * @param sort - display order; defaults to the path order.
 * @returns a new array in display order.
 */
export function sortChangeEntries<Entry extends ChangeSortRow>(
  entries: readonly Entry[],
  sort: ChangeSort = 'path',
): Entry[] {
  return [...entries].sort((left, right) => compareChangeEntries(left, right, sort))
}
