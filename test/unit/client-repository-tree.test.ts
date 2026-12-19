/**
 * Direct unit tests for the Repositories display tree builder.
 *
 * These import `src/client/git/repository-tree.ts` directly without React, a
 * plugin context or a DOM. They cover containment by whole path segments,
 * nearest-parent nesting, top-level order, Session-root ancestors and the
 * depth each row receives.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { buildRepositoryTree } from '../../src/client/git/repository-tree.ts'
import type { RepositoryEntry } from '../../src/client/types/domain.ts'

/**
 * Build one discovered repository entry for a Session-relative path.
 * @param repoId - Host identity.
 * @param relativePath - path relative to the Session directory.
 * @param containsSession - whether this repository contains the Session directory.
 * @returns the repository entry.
 */
function entry(repoId: string, relativePath: string, containsSession = false): RepositoryEntry {
  return {
    repoId,
    name: repoId,
    root: `/session/${relativePath}`,
    relativePath,
    containsSession,
  }
}

/**
 * Project tree rows to a compact `repoId:depth` shape.
 * @param entries - discovered repositories.
 * @returns one short string per rendered row.
 */
function shape(entries: readonly RepositoryEntry[]): string[] {
  return buildRepositoryTree(entries).map(({ entry, depth }) => `${entry.repoId}:${depth}`)
}

describe('buildRepositoryTree', () => {
  test('nests descendants under their nearest enclosing repository', () => {
    const entries = [
      entry('root', '', true),
      entry('core', 'libs/core'),
      entry('deep', 'libs/core/sub'),
      entry('lib', 'vendor/lib'),
    ]
    assert.deepEqual(shape(entries), ['root:0', 'core:1', 'deep:2', 'lib:1'])
  })

  test('uses path-segment boundaries so similar names stay siblings', () => {
    const entries = [
      entry('plain', 'alpha'),
      entry('similar', 'alphabet'),
      entry('nested', 'alpha/sub'),
    ]
    assert.deepEqual(shape(entries), ['plain:0', 'nested:1', 'similar:0'])
  })

  test('keeps top-level repositories in input order when no repository contains the Session', () => {
    const entries = [entry('zeta', 'zeta'), entry('alpha', 'alpha'), entry('beta', 'beta')]
    assert.deepEqual(shape(entries), ['zeta:0', 'alpha:0', 'beta:0'])
  })

  test('treats the repository containing the Session directory as the ancestor of descendants', () => {
    const entries = [
      entry('container', '..', true),
      entry('core', 'libs/core'),
      entry('lib', 'vendor/lib'),
    ]
    assert.deepEqual(shape(entries), ['container:0', 'core:1', 'lib:1'])
  })

  test('does not mutate the input and returns each original entry', () => {
    const entries = [entry('root', '', true), entry('child', 'child')]
    const rows = buildRepositoryTree(entries)
    assert.equal(rows[0]?.entry, entries[0])
    assert.equal(rows[1]?.entry, entries[1])
    assert.deepEqual(entries, [entry('root', '', true), entry('child', 'child')])
  })
})
