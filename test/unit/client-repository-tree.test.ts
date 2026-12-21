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
import {
  repositoryParentId,
  selectedRepositoryAncestors,
} from '../../src/client/panel/repository-tree-state.ts'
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
    kind: 'repository',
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

  test('marks parent rows and hides only the collapsed repository subtree', () => {
    const entries = [
      entry('root', '', true),
      entry('core', 'libs/core'),
      entry('deep', 'libs/core/sub'),
      entry('lib', 'vendor/lib'),
    ]
    const collapsed = new Set(['core'])
    const rows = buildRepositoryTree(entries, { collapsed })
    assert.deepEqual(
      rows.map(
        ({ entry: row, depth, hasChildren, collapsed: hidden }) =>
          `${row.repoId}:${depth}:${hasChildren}:${hidden}`,
      ),
      ['root:0:true:false', 'core:1:true:true', 'lib:1:false:false'],
    )
    assert.deepEqual([...collapsed], ['core'], 'the collapse set is not mutated')
  })

  test('a collapsed top-level repository hides its whole subtree', () => {
    const entries = [
      entry('root', '', true),
      entry('core', 'libs/core'),
      entry('deep', 'libs/core/sub'),
    ]
    assert.deepEqual(shapeWith(entries, new Set(['root'])), ['root:0'])
    assert.deepEqual(shapeWith(entries, new Set(['root', 'core'])), ['root:0'])
  })

  test('leaf repositories stay expanded even when named by the collapse set', () => {
    const rows = buildRepositoryTree([entry('leaf', 'leaf')], {
      collapsed: new Set(['leaf']),
    })
    assert.deepEqual(
      rows.map(
        ({ entry: row, hasChildren, collapsed }) => `${row.repoId}:${hasChildren}:${collapsed}`,
      ),
      ['leaf:false:false'],
    )
  })
})

/**
 * Project tree rows to `repoId:depth` with a collapse set applied.
 * @param entries - discovered repositories.
 * @param collapsed - repository identities whose descendants are hidden.
 * @returns one short string per rendered row.
 */
function shapeWith(entries: readonly RepositoryEntry[], collapsed: ReadonlySet<string>): string[] {
  return buildRepositoryTree(entries, { collapsed }).map(
    ({ entry, depth }) => `${entry.repoId}:${depth}`,
  )
}

describe('repository tree display state', () => {
  const entries = [
    entry('root', '', true),
    entry('core', 'libs/core'),
    entry('deep', 'libs/core/sub'),
    entry('lib', 'vendor/lib'),
  ]

  test('the selected repository keeps all of its ancestors expanded', () => {
    assert.deepEqual([...selectedRepositoryAncestors(entries, 'deep')], ['root', 'core'])
    assert.deepEqual([...selectedRepositoryAncestors(entries, 'root')], [])
    assert.deepEqual([...selectedRepositoryAncestors(entries, 'missing')], [])
    assert.deepEqual([...selectedRepositoryAncestors(entries, null)], [])
  })

  test('parent lookup finds the nearest visible ancestor within the rendered rows', () => {
    const rows = buildRepositoryTree(entries)
    assert.equal(
      rows.map((row, index) => `${row.entry.repoId}:${repositoryParentId(rows, index)}`).join(','),
      'root:null,core:root,deep:core,lib:root',
    )
    const collapsed = buildRepositoryTree(entries, { collapsed: new Set(['core']) })
    assert.deepEqual(
      collapsed.map((row, index) => `${row.entry.repoId}:${repositoryParentId(collapsed, index)}`),
      ['root:null', 'core:root', 'lib:root'],
    )
  })
})
