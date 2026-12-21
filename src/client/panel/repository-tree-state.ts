/**
 * Pure display-state helpers for the Repositories partition's tree rows:
 * selected ancestors that stay expanded, and parent lookup for keyboard
 * navigation.
 */

import { buildRepositoryTree, type RepositoryTreeRow } from '../git/repository-tree.ts'
import type { RepositoryEntry } from '../types/domain.ts'

/**
 * Find the ancestors of the selected repository in the full repository tree.
 * @param repositories - discovered repositories.
 * @param selectedRepoId - selected repository identity, or null.
 * @returns identities of the selected repository's ancestors.
 */
export function selectedRepositoryAncestors(
  repositories: readonly RepositoryEntry[],
  selectedRepoId: string | null,
): ReadonlySet<string> {
  const ancestors = new Set<string>()
  if (selectedRepoId === null) return ancestors
  const stack: Array<{ readonly repoId: string; readonly depth: number }> = []
  for (const row of buildRepositoryTree(repositories)) {
    while (stack.length > 0 && (stack.at(-1)?.depth ?? -1) >= row.depth) stack.pop()
    if (row.entry.repoId === selectedRepoId) {
      for (const ancestor of stack) ancestors.add(ancestor.repoId)
      break
    }
    stack.push({ repoId: row.entry.repoId, depth: row.depth })
  }
  return ancestors
}

/**
 * Find the nearest visible ancestor of one rendered tree row.
 * @param rows - rendered rows in depth-first order.
 * @param index - row index.
 * @returns the parent repository identity, or null for a top-level row.
 */
export function repositoryParentId(
  rows: readonly RepositoryTreeRow[],
  index: number,
): string | null {
  const depth = rows[index]?.depth ?? 0
  for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
    const row = rows[candidate]
    if (row !== undefined && row.depth < depth) return row.entry.repoId
  }
  return null
}
