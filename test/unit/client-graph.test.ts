/**
 * Direct unit tests for the browser half's pure commit-graph layout, a port of
 * Code OSS's Source Control Graph.
 *
 * These import `src/client/git/graph.ts` directly — no React, no DOM, no plugin
 * context. Hand-written cases pin the visible behavior (swimlanes, path
 * commands, node shapes, colors, badges); an equivalence test compares the
 * port with a literal transcription of Code OSS's algorithm on random
 * histories. The port's only visible color deviation is its restyled palette;
 * every path command is compared literally.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ParsedRef } from '../../src/client/git/format.ts'
import { parseRefs } from '../../src/client/git/format.ts'
import type { GraphCommit, GraphRow } from '../../src/client/git/graph.ts'
import {
  badgeIcon,
  bindReferenceTargets,
  computeGraph,
  graphLayer,
  graphPlaceholderPaths,
  graphPlaceholderWidth,
  graphRowGeometry,
  HIGHLIGHT_STROKE_WIDTH,
  LANE_COLORS,
  ROW_OVERHANG,
  refBadges,
  referenceColors,
  SWIMLANE_HEIGHT,
  SWIMLANE_WIDTH,
  sortRefs,
} from '../../src/client/git/graph.ts'
import type { GraphReferences } from '../../src/client/types/domain.ts'
import type { OracleItem } from '../support/code-oss-scm-history.ts'
import {
  placeholderHighlightIndex,
  renderGraph,
  renderGraphPlaceholder,
  toViewModels,
} from '../support/code-oss-scm-history.ts'

/**
 * Build one history commit record.
 * @param oid - commit identifier.
 * @param parents - parent identifiers.
 * @param refs - decoration string.
 * @returns commit.
 */
function commit(oid: string, parents: string[] = [], refs = ''): GraphCommit {
  return { oid, parents, refs: parseRefs(refs) }
}

/**
 * Index laid-out rows by their commit id.
 * @param rows - computed rows.
 * @returns rows by oid.
 */
function byOid(rows: readonly GraphRow[]): Record<string, GraphRow> {
  return Object.fromEntries(rows.map((row) => [row.oid, row]))
}

/**
 * Path data of one row.
 * @param row - laid-out row.
 * @returns `[d, color]` pairs.
 */
function paths(row: GraphRow | undefined): [string, string][] {
  assert.ok(row)
  return graphRowGeometry(row).paths.map((path) => [path.d, path.color])
}

/**
 * Lane ids of a swimlane list.
 * @param lanes - swimlanes.
 * @returns ids and colors.
 */
function lanes(lanes: GraphRow['input']): string[] {
  return lanes.map((lane) => `${lane.id}:${lane.color}`)
}

const REFERENCES: GraphReferences = {
  current: { id: 'refs/heads/main', name: 'main', revision: 'head' },
  remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'up' },
  base: { id: 'refs/remotes/origin/master', name: 'origin/master', revision: 'base' },
}

describe('Code OSS constants', () => {
  test('uses the Source Control Graph row height, lane pitch and palette', () => {
    assert.equal(SWIMLANE_HEIGHT, 22)
    assert.equal(SWIMLANE_WIDTH, 11)
    assert.deepEqual([...LANE_COLORS], ['lane1', 'lane2', 'lane3', 'lane4', 'lane5'])
  })
})

describe('computeGraph swimlanes', () => {
  test('returns no rows for no commits', () => {
    assert.deepEqual(computeGraph([]), [])
  })

  test('keeps a linear history on the first lane with one vertical line', () => {
    const rows = computeGraph([commit('c3', ['c2']), commit('c2', ['c1']), commit('c1')])
    assert.deepEqual(
      rows.map((row) => row.lane),
      [0, 0, 0],
    )
    assert.deepEqual(
      rows.map((row) => row.color),
      ['lane1', 'lane1', 'lane1'],
    )
    assert.deepEqual(paths(rows[0]), [['M 11 11 V 22', 'lane1']])
    assert.deepEqual(paths(rows[1]), [
      ['M 11 0 V 11', 'lane1'],
      ['M 11 11 V 22', 'lane1'],
    ])
    assert.deepEqual(paths(rows[2]), [['M 11 0 V 11', 'lane1']])
    assert.deepEqual(
      rows.map((row) => graphRowGeometry(row).width),
      [22, 22, 22],
      'one lane plus one position',
    )
  })

  test('fans a merge out to the right and joins its fork point with a quarter turn', () => {
    const rows = computeGraph([
      commit('d', ['c', 'b']),
      commit('c', ['a']),
      commit('b', ['a']),
      commit('a'),
    ])
    const row = byOid(rows)
    assert.deepEqual(lanes(row.d?.output ?? []), ['c:lane1', 'b:lane2'])
    assert.deepEqual(paths(row.d), [
      ['M 11 11 A 11 11 0 0 1 22 22 M 11 11 H 11', 'lane2'],
      ['M 11 11 V 22', 'lane1'],
    ])
    assert.deepEqual(paths(row.c), [
      ['M 22 0 V 22', 'lane2'],
      ['M 11 0 V 11', 'lane1'],
      ['M 11 11 V 22', 'lane1'],
    ])
    assert.equal(row.b?.lane, 1)
    assert.equal(row.b?.color, 'lane2')
    assert.deepEqual(lanes(row.b?.output ?? []), ['a:lane1', 'a:lane2'])
    assert.equal(row.a?.lane, 0, 'the node takes the leftmost lane heading for it')
    assert.deepEqual(
      paths(row.a),
      [
        ['M 22 0 A 11 11 0 0 1 11 11 H 11', 'lane2'],
        ['M 11 0 V 11', 'lane1'],
      ],
      'the second line keeps its own color until it reaches the node',
    )
    assert.equal(row.a?.color, 'lane1')
  })

  test('starts an unexpected branch tip on a new lane to the right', () => {
    const rows = computeGraph([commit('x', ['r']), commit('y', ['r']), commit('r')])
    const row = byOid(rows)
    assert.equal(row.y?.lane, 1)
    assert.equal(row.y?.color, 'lane2')
    assert.deepEqual(paths(row.y), [
      ['M 11 0 V 22', 'lane1'],
      ['M 22 11 V 22', 'lane2'],
    ])
    assert.deepEqual(paths(row.r), [
      ['M 22 0 A 11 11 0 0 1 11 11 H 11', 'lane2'],
      ['M 11 0 V 11', 'lane1'],
    ])
  })

  test('opens a new lane at the right end for a merge parent that is already expected', () => {
    const rows = computeGraph([
      commit('tip', ['main', 'side']),
      commit('main', ['shared']),
      commit('side', ['merge']),
      commit('merge', ['first', 'shared']),
      commit('first', ['base']),
      commit('shared', ['base']),
      commit('base'),
    ])
    const row = byOid(rows)
    assert.deepEqual(lanes(row.merge?.input ?? []), ['shared:lane1', 'merge:lane2'])
    assert.deepEqual(
      lanes(row.merge?.output ?? []),
      ['shared:lane1', 'first:lane2', 'shared:lane3'],
      'the merge parent gets its own lane although lane 0 already heads for it',
    )
    assert.deepEqual(paths(row.merge), [
      ['M 11 0 V 22', 'lane1'],
      ['M 22 11 A 11 11 0 0 1 33 22 M 22 11 H 22', 'lane3'],
      ['M 22 0 V 11', 'lane2'],
      ['M 22 11 V 22', 'lane2'],
    ])
    assert.equal(row.shared?.lane, 0)
    assert.deepEqual(paths(row.shared), [
      ['M 22 0 V 22', 'lane2'],
      ['M 33 0 A 11 11 0 0 1 22 11 H 11', 'lane3'],
      ['M 11 0 V 11', 'lane1'],
      ['M 11 11 V 22', 'lane1'],
    ])
  })

  test('shifts the lanes right of an ended lane one position left', () => {
    const rows = computeGraph([
      commit('x1', ['p']),
      commit('x2', ['p']),
      commit('y', ['q']),
      commit('p', ['o']),
      commit('q', ['o']),
      commit('o'),
    ])
    const row = byOid(rows)
    assert.deepEqual(lanes(row.p?.input ?? []), ['p:lane1', 'p:lane2', 'q:lane3'])
    assert.deepEqual(lanes(row.p?.output ?? []), ['o:lane1', 'q:lane3'])
    assert.deepEqual(paths(row.p), [
      ['M 22 0 A 11 11 0 0 1 11 11 H 11', 'lane2'],
      ['M 33 0 V 6 A 5 5 0 0 1 28 11 H 27 A 5 5 0 0 0 22 16 V 22', 'lane3'],
      ['M 11 0 V 11', 'lane1'],
      ['M 11 11 V 22', 'lane1'],
    ])
    assert.equal(graphRowGeometry(row.p as GraphRow).width, 44, 'three input lanes plus one')
    assert.equal(graphRowGeometry(row.q as GraphRow).width, 33)
  })

  test('keeps other lanes running past a root commit', () => {
    const rows = computeGraph([
      commit('a', ['b']),
      commit('orphan-tip', ['orphan-root']),
      commit('orphan-root'),
      commit('b'),
    ])
    const row = byOid(rows)
    assert.deepEqual(lanes(row['orphan-root']?.output ?? []), ['b:lane1'])
    assert.deepEqual(paths(row['orphan-root']), [
      ['M 11 0 V 22', 'lane1'],
      ['M 22 0 V 11', 'lane2'],
    ])
    assert.equal(row['orphan-root']?.color, 'lane2', 'a root node takes its incoming color')
    assert.equal(row.b?.lane, 0)
  })

  test('continues a line toward a parent outside the window', () => {
    const rows = computeGraph([commit('newest', ['older']), commit('older', ['outside'])])
    assert.deepEqual(paths(rows[1]), [
      ['M 11 0 V 11', 'lane1'],
      ['M 11 11 V 22', 'lane1'],
    ])
    assert.deepEqual(lanes(rows[1]?.output ?? []), ['outside:lane1'])
  })

  test('tolerates a missing or malformed parent list', () => {
    const rows = computeGraph([
      { oid: 'no-parents' },
      { oid: 'empty-parents', parents: [] },
      { oid: 'bad-parents', parents: [''] },
    ])
    assert.deepEqual(
      rows.map((row) => row.parents.length),
      [0, 0, 0],
    )
    assert.deepEqual(paths(rows[0]), [])
    assert.equal(rows[0]?.color, 'ref', 'a lone root takes the reference color like Code OSS')
  })
})

describe('computeGraph colors', () => {
  test('rotates five colors per new lane and wraps on the sixth', () => {
    const parents = Array.from({ length: 6 }, (_, index) => `p${index}`)
    const rows = computeGraph([
      commit('octopus', parents),
      ...parents.map((oid) => commit(oid, [`${oid}-outside`])),
    ])
    assert.deepEqual(
      rows[0]?.output.map((lane) => lane.color),
      ['lane1', 'lane2', 'lane3', 'lane4', 'lane5', 'lane1'],
    )
  })

  test('colors the checked-out, upstream and base lines with fixed colors', () => {
    const rows = computeGraph(
      [
        commit('head', ['up'], 'HEAD -> refs/heads/main'),
        commit('up', ['base'], 'refs/remotes/origin/main'),
        commit('base', ['old'], 'refs/remotes/origin/master, refs/heads/master'),
        commit('old'),
      ],
      REFERENCES,
    )
    const row = byOid(rows)
    assert.equal(row.head?.kind, 'HEAD')
    assert.equal(row.head?.color, 'ref')
    assert.deepEqual(lanes(row.head?.output ?? []), ['up:ref'])
    assert.equal(row.up?.color, 'remote')
    assert.equal(row.base?.color, 'base')
    assert.deepEqual(
      row.base?.refs.map((ref) => `${ref.name}:${ref.color}`),
      ['origin/master:base', 'master:base'],
      'the base reference comes first and the local branch takes the node color',
    )
    assert.equal(row.old?.color, 'base', 'a first parent continues its child color')
    assert.equal(row.old?.kind, 'node')
  })

  test('a merge parent carrying a special reference takes its color', () => {
    const rows = computeGraph(
      [
        commit('merge', ['first', 'up']),
        commit('first', ['root']),
        commit('up', ['root'], 'refs/remotes/origin/main'),
        commit('root'),
      ],
      REFERENCES,
    )
    assert.deepEqual(lanes(rows[0]?.output ?? []), ['first:lane1', 'up:remote'])
  })

  test('maps only the special references when a current reference exists', () => {
    assert.deepEqual(
      [...referenceColors(REFERENCES)],
      [
        ['refs/heads/main', 'ref'],
        ['refs/remotes/origin/main', 'remote'],
        ['refs/remotes/origin/master', 'base'],
      ],
    )
    assert.deepEqual([...referenceColors({ ...REFERENCES, current: null })], [])
    assert.deepEqual([...referenceColors(null)], [])
  })
})

describe('bindReferenceTargets', () => {
  test('moves the checked-out badge to the commit it currently points at', () => {
    const commits = [commit('a', [], 'HEAD -> refs/heads/main'), commit('b')]
    const bound = bindReferenceTargets(commits, {
      current: { id: 'refs/heads/main', name: 'main', revision: 'b' },
      remote: null,
      base: null,
    })
    assert.deepEqual(bound[0]?.refs, [])
    assert.deepEqual(bound[1]?.refs, [{ id: 'refs/heads/main', name: 'main', kind: 'head' }])
  })

  test('moves upstream and base badges with the icon of each ref family', () => {
    const commits = [
      commit('a', [], 'refs/remotes/origin/main'),
      commit('b', [], 'refs/remotes/origin/master'),
    ]
    const bound = bindReferenceTargets(commits, {
      current: null,
      remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'b' },
      base: { id: 'refs/remotes/origin/master', name: 'origin/master', revision: 'b' },
    })
    assert.deepEqual(bound[0]?.refs, [])
    assert.deepEqual(
      bound[1]?.refs?.map((ref) => `${ref.name}:${ref.kind}`),
      ['origin/main:remote', 'origin/master:remote'],
    )
  })

  test('keeps a local upstream a branch badge', () => {
    const commits = [commit('a')]
    const bound = bindReferenceTargets(commits, {
      current: null,
      remote: { id: 'refs/heads/trunk', name: 'trunk', revision: 'a' },
      base: null,
    })
    assert.deepEqual(bound[0]?.refs, [{ id: 'refs/heads/trunk', name: 'trunk', kind: 'branch' }])
  })

  test('demotes the previous checked-out badge when HEAD detaches', () => {
    const commits = [commit('a', [], 'HEAD -> refs/heads/main')]
    const bound = bindReferenceTargets(commits, {
      current: { id: 'a', name: 'a', revision: 'a' },
      remote: null,
      base: null,
    })
    assert.deepEqual(
      bound[0]?.refs?.map((ref) => ref.kind),
      ['branch'],
    )
  })

  test('drops a special badge whose target is outside the loaded commits', () => {
    const commits = [commit('a', [], 'HEAD -> refs/heads/main')]
    const bound = bindReferenceTargets(commits, {
      current: { id: 'refs/heads/main', name: 'main', revision: 'b' },
      remote: null,
      base: null,
    })
    assert.deepEqual(bound[0]?.refs, [])
  })

  test('leaves the loaded refs untouched without references', () => {
    const commits = [commit('a', [], 'HEAD -> refs/heads/main')]
    assert.deepEqual(bindReferenceTargets(commits, null), commits)
    assert.deepEqual(bindReferenceTargets(commits, undefined), commits)
  })
})

describe('reference badges', () => {
  test('shows the checked-out branch by name and its upstream as an icon', () => {
    const [row] = computeGraph(
      [commit('head', ['x'], 'HEAD -> refs/heads/main, refs/remotes/origin/main')],
      REFERENCES,
    )
    assert.ok(row)
    assert.deepEqual(
      refBadges(row.refs).map((badge) => [badge.icon, badge.name, badge.color, badge.count]),
      [
        ['target', 'main', 'ref', 1],
        ['cloud', null, 'remote', 1],
      ],
    )
  })

  test('colors ordinary references with their node and groups them by icon', () => {
    const [row] = computeGraph([
      commit(
        'tip',
        ['x'],
        'refs/heads/dev, refs/remotes/origin/dev, refs/remotes/fork/dev, tag: refs/tags/v2, tag: refs/tags/v1',
      ),
    ])
    assert.ok(row)
    assert.deepEqual(
      refBadges(row.refs).map((badge) => [badge.icon, badge.name, badge.color, badge.count]),
      [
        ['branch', 'dev', 'lane1', 1],
        ['cloud', null, 'lane1', 2],
        ['tag', null, 'lane1', 2],
      ],
    )
  })

  test('groups remaining references by color before icon', () => {
    const [row] = computeGraph(
      [
        commit(
          'base',
          ['x'],
          'refs/heads/feature, refs/remotes/origin/main, refs/remotes/origin/master, refs/heads/master',
        ),
      ],
      REFERENCES,
    )
    assert.ok(row)
    assert.deepEqual(
      refBadges(row.refs).map((badge) => [badge.icon, badge.name, badge.color, badge.count]),
      [
        ['cloud', 'origin/main', 'remote', 1],
        ['cloud', null, 'base', 1],
        ['branch', null, 'remote', 2],
      ],
    )
  })

  test('gives a remote-tracking base reference the cloud icon', () => {
    const [row] = computeGraph(
      bindReferenceTargets(
        [
          commit(
            'head',
            ['parent'],
            'HEAD -> refs/heads/dev/1.1-full-operations, refs/remotes/origin/main, refs/heads/main, tag: refs/tags/v1.0.3',
          ),
          commit('parent'),
        ],
        {
          current: {
            id: 'refs/heads/dev/1.1-full-operations',
            name: 'dev/1.1-full-operations',
            revision: 'head',
          },
          remote: null,
          base: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'head' },
        },
      ),
      {
        current: {
          id: 'refs/heads/dev/1.1-full-operations',
          name: 'dev/1.1-full-operations',
          revision: 'head',
        },
        remote: null,
        base: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'head' },
      },
    )
    assert.ok(row)
    assert.deepEqual(
      refBadges(row.refs).map((badge) => [badge.icon, badge.name, badge.color]),
      [
        ['target', 'dev/1.1-full-operations', 'ref'],
        ['cloud', null, 'base'],
        ['branch', null, 'ref'],
        ['tag', null, 'ref'],
      ],
      'the base reference keeps its remote-branch icon, like Code OSS',
    )
  })

  test('sorts references by family and name and maps families to icons', () => {
    const refs: ParsedRef[] = parseRefs(
      'tag: refs/tags/v1, refs/remotes/origin/b, refs/heads/z, refs/heads/a',
    )
    assert.deepEqual(
      sortRefs(refs).map((ref) => ref.name),
      ['a', 'z', 'origin/b', 'v1'],
    )
    assert.deepEqual((['head', 'branch', 'remote', 'tag'] as const).map(badgeIcon), [
      'target',
      'branch',
      'cloud',
      'tag',
    ])
  })

  test('has no badge for a commit without references', () => {
    assert.deepEqual(refBadges([]), [])
  })
})

describe('graphRowGeometry nodes', () => {
  test('draws a filled dot with a gap that closes on hover', () => {
    const [row] = computeGraph([commit('a', ['b'])])
    assert.ok(row)
    const node = graphRowGeometry(row).node
    assert.deepEqual(
      { shape: node.shape, cx: node.cx, cy: node.cy, gap: node.gap, hoverGap: node.hoverGap },
      { shape: 'node', cx: 11, cy: 11, gap: 6, hoverGap: 5 },
    )
    assert.deepEqual(node.circles, [
      { paint: 'fill', r: 4, hoverR: 5, strokeWidth: 0, hoverStrokeWidth: 0 },
    ])
  })

  test('draws a merge as a ring around a dot', () => {
    const [row] = computeGraph([commit('m', ['a', 'b'])])
    assert.ok(row)
    const node = graphRowGeometry(row).node
    assert.equal(node.shape, 'merge')
    assert.equal(node.gap, 7)
    assert.deepEqual(
      node.circles.map((circle) => [circle.paint, circle.r, circle.strokeWidth]),
      [
        ['ring', 4.5, 1],
        ['fill', 2, 0],
      ],
    )
  })

  test('draws the checked-out commit as a hollow ring, even when it merges', () => {
    const [row] = computeGraph([commit('head', ['a', 'b'], 'HEAD -> refs/heads/main')], {
      ...REFERENCES,
      current: { id: 'refs/heads/main', name: 'main', revision: 'head' },
    })
    assert.ok(row)
    const node = graphRowGeometry(row).node
    assert.equal(node.shape, 'head')
    assert.equal(node.gap, 8)
    assert.equal(node.hoverGap, 7)
    assert.deepEqual(
      node.circles.map((circle) => [circle.paint, circle.r, circle.strokeWidth]),
      [['ring', 5, 2]],
    )
  })

  test('places a node on its lane centre', () => {
    const rows = computeGraph([commit('x', ['r']), commit('y', ['r']), commit('r')])
    assert.equal(graphRowGeometry(rows[1] as GraphRow).node.cx, 22)
  })
})

describe('graphRowGeometry overhang', () => {
  test('reaches one pixel above the row', () => {
    const [row] = computeGraph([commit('a', ['b'])])
    assert.ok(row)
    const geometry = graphRowGeometry(row)
    assert.equal(ROW_OVERHANG, 1, 'one pixel covers the shared device pixel at any zoom')
    assert.equal(geometry.height, SWIMLANE_HEIGHT)
    assert.equal(geometry.overhang, ROW_OVERHANG)
    assert.deepEqual(
      graphRowGeometry(row, 44).bridge.map((path) => path.d),
      [],
      'a row with no incoming lane has nothing to carry',
    )
  })

  test('moves every y with the row offset', () => {
    const rows = computeGraph([commit('a', ['b'])])
    const geometry = graphRowGeometry(rows[0] as GraphRow, 22)
    assert.deepEqual(
      geometry.paths.map((path) => path.d),
      ['M 11 33 V 44'],
    )
    assert.deepEqual({ cx: geometry.node.cx, cy: geometry.node.cy }, { cx: 11, cy: 33 })
  })

  test('starts the first row with nothing in the overhang', () => {
    const [row] = computeGraph([commit('a', ['b'])])
    assert.ok(row)
    assert.deepEqual(graphRowGeometry(row).bridge, [])
  })

  test('carries every incoming lane through the overhang in its own color', () => {
    const rows = computeGraph([
      commit('x1', ['p']),
      commit('x2', ['p']),
      commit('y', ['q']),
      commit('p', ['o']),
      commit('q', ['o']),
      commit('o'),
    ])
    const row = byOid(rows).q
    assert.ok(row)
    assert.deepEqual(
      graphRowGeometry(row).bridge,
      [
        { d: 'M 11 -1 V 0', color: 'lane1' },
        { d: 'M 22 -1 V 0', color: 'lane3' },
      ],
      'the shifted lane continues at its new position, not at the position above',
    )
  })

  test('puts one segment per incoming lane at the position it arrives in', () => {
    const rows = computeGraph([
      commit('a', ['d']),
      commit('b', ['d']),
      commit('c', ['e']),
      commit('d', ['f']),
    ])
    const row = byOid(rows).d
    assert.ok(row)
    assert.deepEqual(lanes(row.input), ['d:lane1', 'd:lane2', 'e:lane3'])
    assert.deepEqual(graphRowGeometry(row).bridge, [
      { d: 'M 11 -1 V 0', color: 'lane1' },
      { d: 'M 22 -1 V 0', color: 'lane2' },
      { d: 'M 33 -1 V 0', color: 'lane3' },
    ])
  })

  test('leaves the row paths themselves Code OSS-exact', () => {
    const rows = computeGraph([
      commit('tip', ['main', 'side']),
      commit('main', ['base']),
      commit('side', ['base']),
      commit('base'),
    ])
    const row = byOid(rows).base
    assert.ok(row)
    assert.deepEqual(
      graphRowGeometry(row).paths.map((path) => path.d),
      ['M 22 0 A 11 11 0 0 1 11 11 H 11', 'M 11 0 V 11'],
      'the overhang is drawn beside the ported geometry, not inside it',
    )
  })
})

describe('graphLayer', () => {
  test('puts every row of one color into a single path', () => {
    const rows = computeGraph([commit('c3', ['c2']), commit('c2', ['c1']), commit('c1')])
    const layer = graphLayer(rows)
    assert.deepEqual(layer.paths, [
      {
        // One element per color: the rasterizer unions its subpaths, so the rows
        // join without a seam and without a second antialiased edge.
        d: 'M 11 11 V 22 M 11 21 V 22 M 11 22 V 33 M 11 33 V 44 M 11 43 V 44 M 11 44 V 55',
        color: 'lane1',
      },
    ])
    assert.equal(layer.width, 22, 'the widest cell')
    assert.equal(layer.height, 66, 'three rows')
  })

  test('orders colors by first appearance and offsets each row', () => {
    const rows = computeGraph([
      commit('tip', ['main', 'side']),
      commit('main', ['base']),
      commit('side', ['base']),
      commit('base'),
    ])
    const layer = graphLayer(rows)
    assert.deepEqual(
      layer.paths.map((path) => path.color),
      ['lane2', 'lane1'],
      'the merge parent line is drawn before the first parent line on the top row',
    )
    assert.deepEqual(
      layer.paths.map((path) => path.d),
      [
        'M 11 11 A 11 11 0 0 1 22 22 M 11 11 H 11 M 22 21 V 22 M 22 22 V 44 M 22 43 V 44 M 22 44 V 55 M 22 55 V 66 M 22 65 V 66 M 22 66 A 11 11 0 0 1 11 77 H 11',
        'M 11 11 V 22 M 11 21 V 22 M 11 22 V 33 M 11 33 V 44 M 11 43 V 44 M 11 44 V 66 M 11 65 V 66 M 11 66 V 77',
      ],
      'the fork point lane runs to the bottom, the first parent lane to its node',
    )
    assert.equal(layer.width, 33)
    assert.equal(layer.height, 88)
  })

  test('reports one node gap per row in the layer coordinates', () => {
    const rows = computeGraph(
      [
        commit('head', ['a', 'b'], 'HEAD -> refs/heads/main'),
        commit('a', ['root']),
        commit('b', ['root']),
        commit('root'),
      ],
      {
        current: { id: 'refs/heads/main', name: 'main', revision: 'head' },
        remote: null,
        base: null,
      },
    )
    const layer = graphLayer(rows)
    assert.deepEqual(layer.gaps, [
      { row: 0, cx: 11, cy: 11, gap: 8, hoverGap: 7 },
      { row: 1, cx: 11, cy: 33, gap: 6, hoverGap: 5 },
      { row: 2, cx: 22, cy: 55, gap: 6, hoverGap: 5 },
      { row: 3, cx: 11, cy: 77, gap: 6, hoverGap: 5 },
    ])
  })

  test('has no paths and no gaps for no rows', () => {
    assert.deepEqual(graphLayer([]), { paths: [], gaps: [], width: 0, height: 0 })
  })

  test('runs an expanded commit lanes through its inserted rows', () => {
    const rows = computeGraph([
      commit('tip', ['main', 'side']),
      commit('main', ['base']),
      commit('side', ['base']),
      commit('base'),
    ])
    const plain = graphLayer(rows)
    const layer = graphLayer(rows, [2])
    assert.equal(layer.height, plain.height + 2 * SWIMLANE_HEIGHT)
    assert.deepEqual(
      layer.paths.map((path) => [path.color, path.width]),
      [
        ['lane2', undefined],
        ['lane1', HIGHLIGHT_STROKE_WIDTH],
        ['lane1', undefined],
      ],
      'the node lane gets its own wide element from the commit row down',
    )
    assert.equal(
      layer.paths[1]?.d,
      'M 11 11 V 22 M 11 22 V 44 M 11 44 V 66',
      'the node lane is wide in its own row and through both inserted rows',
    )
    assert.match(
      String(layer.paths[0]?.d),
      /^M 11 11 A 11 11 0 0 1 22 22 M 11 11 H 11 M 22 22 V 44 M 22 44 V 66 M 22 65 V 66 /,
      'the merge lane continues one pixel wide and the next row bridges into it',
    )
    assert.deepEqual(
      layer.gaps.map((gap) => gap.cy),
      [11, 77, 99, 121],
      'the nodes below move down by the inserted rows',
    )
  })

  test("widens the expanded commit row's lane below its node only", () => {
    const rows = computeGraph([commit('c3', ['c2']), commit('c2', ['c1']), commit('c1')])
    const row = rows[1]
    assert.ok(row)
    assert.deepEqual(graphRowGeometry(row, 22).paths, [
      { d: 'M 11 22 V 33', color: 'lane1' },
      { d: 'M 11 33 V 44', color: 'lane1' },
    ])
    assert.deepEqual(
      graphRowGeometry(row, 22, true).paths,
      [
        { d: 'M 11 22 V 33', color: 'lane1' },
        { d: 'M 11 33 V 44', color: 'lane1', width: HIGHLIGHT_STROKE_WIDTH },
      ],
      'the wide line starts at the node and runs into the listed rows; the segment arriving from the commit above stays one pixel wide',
    )
  })

  test('keeps every other line of an expanded row one pixel wide', () => {
    const rows = computeGraph([commit('tip', ['main', 'side']), commit('main'), commit('side')])
    const tip = rows[0]
    assert.ok(tip)
    assert.deepEqual(
      graphRowGeometry(tip, 0, true)
        .paths.filter((path) => path.width !== undefined)
        .map((path) => path.d),
      ['M 11 11 V 22'],
      'only the node lane widens; the merge curve stays one pixel',
    )
  })

  test('leaves every commit row geometry unchanged except for its offset', () => {
    const rows = computeGraph(randomHistory(7, 12))
    const inserted = rows.map((_, index) => (index % 3 === 0 ? index % 4 : 0))
    const layer = graphLayer(rows, inserted)
    let top = 0
    rows.forEach((row, index) => {
      const geometry = graphRowGeometry(row, top, (inserted[index] ?? 0) > 0)
      for (const path of geometry.bridge) {
        const element = layer.paths.find(
          (candidate) => candidate.color === path.color && candidate.width === undefined,
        )
        assert.ok(element?.d.includes(path.d), `row ${index} bridges ${path.d} one pixel wide`)
      }
      for (const path of geometry.paths) {
        const element = layer.paths.find(
          (candidate) => candidate.color === path.color && candidate.width === path.width,
        )
        assert.ok(element?.d.includes(path.d), `row ${index} keeps ${path.d}`)
      }
      top += SWIMLANE_HEIGHT * (1 + (inserted[index] ?? 0))
    })
    assert.equal(layer.height, top)
  })

  test('ignores missing or non-positive insert counts', () => {
    const rows = computeGraph([commit('c2', ['c1']), commit('c1')])
    assert.deepEqual(graphLayer(rows, [0, -1]), graphLayer(rows))
  })
})

describe('graphPlaceholderPaths', () => {
  test('draws one vertical line per outgoing lane and widens the node lane', () => {
    const [row] = computeGraph([commit('tip', ['main', 'side']), commit('main'), commit('side')])
    assert.ok(row)
    assert.deepEqual(graphPlaceholderPaths(row, 22), [
      { d: 'M 11 22 V 44', color: 'lane1', width: HIGHLIGHT_STROKE_WIDTH },
      { d: 'M 22 22 V 44', color: 'lane2' },
    ])
    assert.equal(graphPlaceholderWidth(row), 33)
  })

  test('draws nothing for a root commit without outgoing lanes', () => {
    const [row] = computeGraph([commit('root')])
    assert.ok(row)
    assert.deepEqual(graphPlaceholderPaths(row), [])
    assert.equal(graphPlaceholderWidth(row), SWIMLANE_WIDTH)
  })
})

/**
 * Deterministic pseudo-random generator (mulberry32).
 * @param seed - seed.
 * @returns generator in [0, 1).
 */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A random history in display order: every commit has one to three parents,
 * each older than the commit or outside the window, and some carry branch,
 * remote and tag references.
 * @param seed - seed.
 * @param size - number of commits.
 * @returns commits.
 */
function randomHistory(seed: number, size: number): GraphCommit[] {
  const next = random(seed)
  const ids = Array.from({ length: size }, (_, index) => `c${index}`)
  const names = ['main', 'dev', 'feature/x', 'release']
  return ids.map((oid, index) => {
    const parents = new Set<string>()
    const count = next() < 0.25 ? (next() < 0.2 ? 3 : 2) : 1
    while (parents.size < count) {
      const later = size - index - 1
      if (later === 0 || next() < 0.05) parents.add(`outside-${index}-${parents.size}`)
      else parents.add(ids[index + 1 + Math.floor(next() * Math.min(later, 8))] as string)
    }
    const decorations: string[] = []
    if (index === 0) decorations.push('HEAD -> refs/heads/main')
    if (next() < 0.15) decorations.push(`refs/heads/${names[Math.floor(next() * names.length)]}`)
    if (next() < 0.1) decorations.push('refs/remotes/origin/main')
    if (next() < 0.1) decorations.push('refs/remotes/origin/master')
    if (next() < 0.1) decorations.push(`tag: refs/tags/v${index}`)
    return commit(oid, [...parents], decorations.join(', '))
  })
}

describe('equivalence with Code OSS', () => {
  test('matches Code OSS swimlanes, paths, node colors and badge colors on random histories', () => {
    const references: GraphReferences = {
      current: { id: 'refs/heads/main', name: 'main', revision: 'c0' },
      remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'x' },
      base: { id: 'refs/remotes/origin/master', name: 'origin/master', revision: 'y' },
    }
    for (let seed = 1; seed <= 200; seed += 1) {
      const history = randomHistory(seed, 40)
      const ours = computeGraph(history, references)
      const colorMap = new Map<string, string | undefined>([
        ['refs/heads/main', 'ref'],
        ['refs/remotes/origin/main', 'remote'],
        ['refs/remotes/origin/master', 'base'],
      ])
      for (const entry of history) {
        for (const ref of entry.refs ?? [])
          if (!colorMap.has(ref.id)) colorMap.set(ref.id, undefined)
      }
      const items: OracleItem[] = history.map((entry) => ({
        id: entry.oid,
        parentIds: [...(entry.parents ?? [])],
        references: sortRefs(entry.refs ?? []).map((ref) => ({ id: ref.id, name: ref.name })),
      }))
      const theirs = toViewModels(
        items,
        colorMap,
        references.current ?? undefined,
        references.remote ?? undefined,
        references.base ?? undefined,
      )
      assert.equal(ours.length, theirs.length)
      ours.forEach((row, index) => {
        const model = theirs[index]
        assert.ok(model)
        const where = `seed ${seed}, row ${index}`
        assert.equal(row.kind, model.kind, where)
        assert.deepEqual(row.input, model.inputSwimlanes, `${where} input`)
        assert.deepEqual(row.output, model.outputSwimlanes, `${where} output`)
        const rendered = renderGraph(model)
        const geometry = graphRowGeometry(row)
        assert.equal(row.lane, rendered.circleIndex, `${where} lane`)
        assert.equal(row.color, rendered.circleColor, `${where} color`)
        assert.equal(geometry.width, rendered.width, `${where} width`)
        assert.deepEqual(
          geometry.paths.map((path) => [path.d, path.color]),
          rendered.paths.map((path) => [path.d.trim(), path.color]),
          `${where} paths`,
        )
        assert.equal(geometry.overhang, ROW_OVERHANG, where)
        assert.equal(
          geometry.bridge.reduce((count, path) => count + path.d.split('M ').length - 1, 0),
          row.input.length,
          `${where} one overhang segment per incoming lane`,
        )
        const placeholder = renderGraphPlaceholder(
          model.outputSwimlanes,
          placeholderHighlightIndex(model),
        )
        assert.deepEqual(
          graphPlaceholderPaths(row).map((path) => [path.d, path.color, path.width ?? 1]),
          placeholder.paths.map((path) => [path.d, path.color, path.strokeWidth]),
          `${where} expanded-row lanes`,
        )
        assert.equal(graphPlaceholderWidth(row), placeholder.width, `${where} expanded-row width`)
        assert.deepEqual(
          row.refs.map((ref) => [ref.id, ref.color]),
          (model.historyItem.references ?? []).map((ref) => [ref.id, ref.color]),
          `${where} references`,
        )
      })
    }
  })
})
