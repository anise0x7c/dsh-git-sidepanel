/**
 * Direct unit tests for the browser half's change display orders.
 *
 * These import `src/client/git/list.ts` and
 * `src/client/panel/change-groups.ts` directly — no React and no plugin
 * context. The path order is the panel's long-standing default, so it must stay
 * byte-for-byte identical; the name order compares the file name first and the
 * status order the display letter first, both falling back to the full path and
 * then to the input order.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { compareChangeEntries, sortChangeEntries } from '../../src/client/git/list.ts'
import { groupChangeEntries } from '../../src/client/panel/change-groups.ts'
import type { ChangeEntry } from '../../src/client/types/domain.ts'

/** Row carrying the fields an order reads, plus one extra to prove it survives. */
interface SortableRow {
  path: string
  letter?: string
  source: string
}

/**
 * Build a sortable row.
 * @param path - repository-relative path.
 * @param letter - display letter the status order compares.
 * @returns row carrying an extra field.
 */
function entry(path: string, letter?: string): SortableRow {
  return letter === undefined
    ? { path, source: `row:${path}` }
    : { path, letter, source: `row:${path}` }
}

/**
 * Build one changed-file row with the porcelain defaults.
 * @param overrides - row fields; `path` is required.
 * @returns changed-file row.
 */
function change(overrides: Partial<ChangeEntry> & { path: string }): ChangeEntry {
  return { kind: 'ordinary', x: '.', y: '.', conflict: false, untracked: false, ...overrides }
}

/**
 * Read the paths of sorted rows.
 * @param rows - rows.
 * @returns paths in display order.
 */
function paths(rows: readonly { path: string }[]): string[] {
  return rows.map((row) => row.path)
}

describe('sortChangeEntries', () => {
  test('the default order is the path order', () => {
    const input = [entry('src/b.js'), entry('README.md'), entry('src/a.js')]
    assert.deepEqual(paths(sortChangeEntries(input)), ['README.md', 'src/a.js', 'src/b.js'])
    assert.deepEqual(paths(sortChangeEntries(input, 'path')), paths(sortChangeEntries(input)))
  })

  test('the path order compares case-insensitively and numeric runs as numbers', () => {
    assert.deepEqual(
      paths(
        sortChangeEntries(
          [entry('a10.js'), entry('B.js'), entry('a2.js'), entry('a1.js'), entry('b.js')],
          'path',
        ),
      ),
      ['a1.js', 'a2.js', 'a10.js', 'B.js', 'b.js'],
    )
  })

  test('the name order compares the file name, then the full path', () => {
    assert.deepEqual(
      paths(
        sortChangeEntries(
          [
            entry('src/z/beta.js'),
            entry('README.md'),
            entry('src/alpha.js'),
            entry('docs/alpha.md'),
            entry('a10.js'),
            entry('a2.js'),
            entry('src/b/zeta.js'),
            entry('src/a/zeta.js'),
          ],
          'name',
        ),
      ),
      [
        'a2.js',
        'a10.js',
        'src/alpha.js',
        'docs/alpha.md',
        'src/z/beta.js',
        'README.md',
        'src/a/zeta.js',
        'src/b/zeta.js',
      ],
    )
  })

  test('the name order is not the path order', () => {
    const input = [entry('a/x.js'), entry('b/a.js')]
    assert.deepEqual(paths(sortChangeEntries(input, 'path')), ['a/x.js', 'b/a.js'])
    assert.deepEqual(paths(sortChangeEntries(input, 'name')), ['b/a.js', 'a/x.js'])
  })

  test('the status order compares the display letter, then the path', () => {
    assert.deepEqual(
      paths(
        sortChangeEntries(
          [entry('z.js', 'M'), entry('a.js', 'U'), entry('m.js', 'M'), entry('b.js', 'A')],
          'status',
        ),
      ),
      ['b.js', 'm.js', 'z.js', 'a.js'],
    )
  })

  test('a row without a display letter sorts before lettered rows of the same path', () => {
    assert.deepEqual(paths(sortChangeEntries([entry('a.js', 'M'), entry('a.js')], 'status')), [
      'a.js',
      'a.js',
    ])
    assert.equal(compareChangeEntries(entry('a.js'), entry('a.js', 'M'), 'status'), -1)
  })

  test('equal rows keep their input order in every order', () => {
    const first = entry('src/A.js')
    const second = entry('src/a.js')
    assert.deepEqual(sortChangeEntries([first, second], 'path'), [first, second])
    assert.deepEqual(sortChangeEntries([second, first], 'path'), [second, first])
    assert.deepEqual(sortChangeEntries([first, second], 'name'), [first, second])
    assert.deepEqual(sortChangeEntries([second, first], 'name'), [second, first])
    const left = entry('a.js', 'M')
    const right = entry('a.js', 'M')
    assert.deepEqual(sortChangeEntries([left, right], 'status'), [left, right])
  })

  test('keeps the original row records and does not mutate the input', () => {
    const first = entry('src/b.js')
    const second = entry('src/a.js')
    const input = [first, second]
    const sorted = sortChangeEntries(input, 'name')
    assert.equal(sorted[0], second)
    assert.equal(sorted[1], first)
    assert.deepEqual(paths(input), ['src/b.js', 'src/a.js'])
    assert.equal(sorted[0].source, 'row:src/a.js')
  })

  test('the exported comparator answers the same order as the sort', () => {
    const left = entry('src/a.js', 'M')
    const right = entry('src/b.js', 'A')
    for (const sort of ['path', 'name', 'status'] as const) {
      const compared = compareChangeEntries(left, right, sort)
      assert.equal(compared, -compareChangeEntries(right, left, sort), sort)
      assert.deepEqual(
        sortChangeEntries([right, left], sort),
        compared <= 0 ? [left, right] : [right, left],
        sort,
      )
    }
  })
})

describe('groupChangeEntries sort', () => {
  test('every group follows the selected order', () => {
    const groups = groupChangeEntries(
      [
        change({ path: 'z.js', x: 'A', y: '.' }),
        change({ path: 'a.js', x: 'M', y: '.' }),
        change({ path: 'm.js', x: 'M', y: 'D' }),
        change({ path: 'b.js', y: 'U' }),
        change({ path: 'a.js', x: '.', y: 'M' }),
      ],
      'name',
    )
    assert.deepEqual(paths(groups.stagedRows), ['a.js', 'm.js', 'z.js'])
    assert.deepEqual(paths(groups.changedRows), ['a.js', 'b.js', 'm.js'])
  })

  test('the status order uses each group display letter', () => {
    const groups = groupChangeEntries(
      [
        change({ path: 'z.js', x: 'M', y: '.' }),
        change({ path: 'a.js', x: 'A', y: '.' }),
        change({ path: 'untracked.js', kind: 'untracked', x: '?', y: '?', untracked: true }),
        change({ path: 'deleted.js', x: '.', y: 'D' }),
      ],
      'status',
    )
    assert.deepEqual(paths(groups.stagedRows), ['a.js', 'z.js'])
    assert.deepEqual(paths(groups.changedRows), ['deleted.js', 'untracked.js'])
  })

  test('the path order stays the default and leaves the input untouched', () => {
    const input = [change({ path: 'src/b.js', y: 'M' }), change({ path: 'src/a.js', y: 'M' })]
    assert.deepEqual(paths(groupChangeEntries(input).changedRows), ['src/a.js', 'src/b.js'])
    assert.deepEqual(paths(groupChangeEntries(input, 'path').changedRows), ['src/a.js', 'src/b.js'])
    assert.equal(Object.hasOwn(input[0] as object, 'letter'), false)
  })
})
