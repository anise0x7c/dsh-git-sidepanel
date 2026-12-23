/**
 * Pure mappings from changed-file rows to the literal wire entries stage,
 * unstage, discard and ignore act on. Confirmation acceptance and the write
 * runtime share these mappings; no React, state or request layer lives here.
 */
import type { ChangeEntry, DiscardEntry, FileActionEntry } from '../types/domain.ts'

/**
 * Map changed rows to file action targets, keeping each rename source.
 * @param entries - changed-file rows.
 * @returns stage/unstage wire entries.
 */
export function fileActionEntries(entries: readonly ChangeEntry[]): FileActionEntry[] {
  return entries.map((entry) => ({
    path: entry.path,
    ...(entry.origPath === undefined ? {} : { origPath: entry.origPath }),
  }))
}

/**
 * Map changed rows to discard targets, including untracked state and rename source.
 * @param entries - changed-file rows.
 * @returns discard wire entries.
 */
export function discardEntries(entries: readonly ChangeEntry[]): DiscardEntry[] {
  return entries.map((entry) => ({
    path: entry.path,
    ...(entry.origPath === undefined ? {} : { origPath: entry.origPath }),
    untracked: entry.untracked === true,
  }))
}
