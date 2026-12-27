/**
 * Small pure unit checks for the Git parsing and commit-graph rules that are
 * easiest to get subtly wrong. Inputs are short synthetic command output; no
 * Git process, build, DOM or snapshot is involved.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRefs } from '../src/client/git/format.ts'
import type { GraphCommit } from '../src/client/git/graph.ts'
import { bindReferenceTargets, computeGraph } from '../src/client/git/graph.ts'
import type { GraphReferences } from '../src/client/types/domain.ts'
import { parseConflictFile, replaceConflictBlock } from '../src/host/git/conflict-blocks.ts'
import { parseUnifiedDiff } from '../src/host/git/diff.ts'
import { parseCommitMeta, parseHistory, parseNameStatus } from '../src/host/git/history.ts'
import { parseStatus } from '../src/host/git/status.ts'

const OID_A = 'a'.repeat(40)
const OID_B = 'b'.repeat(40)
const OID_C = 'c'.repeat(40)

test('parseStatus reads the branch summary and consumes multi-record entries', () => {
  const records = [
    `# branch.oid ${OID_A}`,
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +2 -1',
    `1 .M N... 100644 100644 100644 ${OID_A} ${OID_B} dir/file name.txt`,
    `2 R. N... 100644 100644 100644 ${OID_A} ${OID_B} R100 new name.txt`,
    'old name.txt',
    '? notes/',
    `u UU N... 100644 100644 100644 100644 ${OID_A} ${OID_B} ${OID_C} conflict.txt`,
  ]
  const { repo, files } = parseStatus(records.map((record) => `${record}\0`).join(''))
  assert.equal(repo.branch, 'main')
  assert.equal(repo.upstream, 'origin/main')
  assert.deepEqual([repo.ahead, repo.behind], [2, 1])
  assert.equal(repo.headOid, OID_A)
  assert.deepEqual(
    files.map((file) => [file.path, file.kind, file.x, file.y]),
    [
      ['dir/file name.txt', 'ordinary', '.', 'M'],
      ['new name.txt', 'renamed', 'R', '.'],
      ['notes', 'untracked', '?', '?'],
      ['conflict.txt', 'unmerged', 'U', 'U'],
    ],
  )
  assert.equal(files[1]?.origPath, 'old name.txt')
  assert.equal(files[2]?.untrackedDirectory, true)
  assert.equal(files[3]?.conflict, true)
})

test('parseHistory skips malformed lines and keeps tabs inside the subject', () => {
  const payload = [
    [
      OID_A,
      'aaaaaaa',
      'Ada',
      '1700000000',
      'HEAD -> refs/heads/main, tag: refs/tags/v1',
      `${OID_B} ${OID_C}`,
      'Fix\tthe graph',
    ].join('\t'),
    'not a commit record',
    [OID_B, 'bbbbbbb', 'Ada', '1700000001', '', OID_C, 'Parent of the root'].join('\t'),
    ['bad', 'bbbbbbb', 'Ada', '1700000002', '', '', 'short oid'].join('\t'),
    [OID_C, 'ccccccc', 'Ada', 'not-a-number', '', '', 'Initial commit'].join('\t'),
  ].join('\n')
  const commits = parseHistory(payload)
  assert.deepEqual(
    commits.map((commit) => commit.oid),
    [OID_A, OID_B, OID_C],
  )
  const [first, second, root] = commits
  assert.ok(first)
  assert.ok(second)
  assert.ok(root)
  assert.equal(first.subject, 'Fix\tthe graph')
  assert.deepEqual(first.parents, [OID_B, OID_C])
  assert.equal(first.refs, 'HEAD -> refs/heads/main, tag: refs/tags/v1')
  assert.deepEqual(second.parents, [OID_C])
  assert.deepEqual(root.parents, [])
  assert.equal(root.authoredAt, 0)
})

test('parseCommitMeta keeps the body and trims only its trailing newlines', () => {
  const input = [
    OID_A,
    'aaaaaaa',
    'Ada',
    '1700000000',
    'HEAD -> refs/heads/main',
    OID_B,
    'Subject',
    'Body one\n\nBody two\n\n',
  ].join('\0')
  assert.deepEqual(parseCommitMeta(input), {
    oid: OID_A,
    shortOid: 'aaaaaaa',
    author: 'Ada',
    authoredAt: 1700000000,
    refs: 'HEAD -> refs/heads/main',
    parents: [OID_B],
    subject: 'Subject',
    body: 'Body one\n\nBody two',
  })
  assert.equal(parseCommitMeta([OID_A, 'aaaaaaa', 'Ada', '1700000000', '', ''].join('\0')), null)
})

test('parseUnifiedDiff counts hunk lines, including header-like content', () => {
  const text = [
    'diff --git a/query.sql b/query.sql',
    '--- a/query.sql',
    '+++ b/query.sql',
    '@@ -1,3 +1,3 @@',
    ' select 1;',
    '--- not a header',
    '+++ also content',
    ' select 2;',
    '@@ -10 +10,2 @@',
    '-old',
    '+new',
    '+extra',
    '\\ No newline at end of file',
    'diff --git a/old.txt b/new.txt',
    'rename from old.txt',
    'rename to new.txt',
  ].join('\n')
  const parsed = parseUnifiedDiff(text)
  assert.equal(parsed.additions, 3)
  assert.equal(parsed.deletions, 2)
  assert.equal(parsed.oldPath, 'query.sql')
  assert.equal(parsed.newPath, 'query.sql')
  assert.equal(parsed.renameFrom, 'old.txt')
  assert.equal(parsed.renameTo, 'new.txt')
  assert.deepEqual(parsed.hunks[0]?.lines, [
    { t: ' ', text: 'select 1;' },
    { t: '-', text: '-- not a header' },
    { t: '+', text: '++ also content' },
    { t: ' ', text: 'select 2;' },
  ])
  assert.deepEqual(parsed.hunks[1], {
    header: '@@ -10 +10,2 @@',
    oldStart: 10,
    oldCount: 1,
    newStart: 10,
    newCount: 2,
    lines: [
      { t: '-', text: 'old' },
      { t: '+', text: 'new' },
      { t: '+', text: 'extra' },
    ],
  })
})

test('parseConflictFile classifies diff3 sides and replaces only one block', () => {
  const text = `${[
    'header',
    '<<<<<<< HEAD',
    'ours',
    '||||||| base',
    'common',
    '=======',
    'theirs',
    '>>>>>>> side',
    'tail',
  ].join('\r\n')}\r\n`
  const parsed = parseConflictFile(text)
  assert.equal(parsed.blocks.length, 1)
  const block = parsed.blocks[0]
  assert.ok(block)
  assert.equal(block.index, 0)
  assert.equal(block.startLine, 2)
  assert.equal(block.endLine, 8)
  assert.equal(block.marker, '<<<<<<< HEAD')
  assert.deepEqual(
    [...parsed.lineRoles.entries()].sort(([left], [right]) => left - right),
    [
      [2, { block: 0, role: 'marker', marker: 'open' }],
      [3, { block: 0, role: 'ours' }],
      [4, { block: 0, role: 'marker', marker: 'base' }],
      [5, { block: 0, role: 'base' }],
      [6, { block: 0, role: 'marker', marker: 'separator' }],
      [7, { block: 0, role: 'theirs' }],
      [8, { block: 0, role: 'marker', marker: 'close' }],
    ],
  )
  assert.equal(replaceConflictBlock(text, block, 'ours'), 'header\r\nours\r\ntail\r\n')
  assert.equal(replaceConflictBlock(text, block, 'theirs'), 'header\r\ntheirs\r\ntail\r\n')
  assert.equal(replaceConflictBlock(text, block, 'both'), 'header\r\nours\r\ntheirs\r\ntail\r\n')
})

test('parseConflictFile ignores unclosed markers and keeps later blocks', () => {
  const text = [
    '<<<<<<< broken',
    'no end',
    '<<<<<<< HEAD',
    'ours',
    '=======',
    'theirs',
    '>>>>>>> side',
  ].join('\n')
  const parsed = parseConflictFile(text)
  assert.equal(parsed.blocks.length, 1)
  assert.equal(parsed.blocks[0]?.startLine, 3)
  assert.equal(parsed.lineRoles.has(1), false)
})

test('parseNameStatus consumes original paths of renames and copies', () => {
  const payload = [
    'M',
    'src/a.ts',
    'R100',
    'old name.txt',
    'new name.txt',
    'C85',
    'src/from.ts',
    'src/to.ts',
    'D',
    'gone.txt',
    '',
  ].join('\0')
  assert.deepEqual(parseNameStatus(payload), [
    { path: 'src/a.ts', letter: 'M' },
    { path: 'new name.txt', origPath: 'old name.txt', letter: 'R' },
    { path: 'src/to.ts', origPath: 'src/from.ts', letter: 'C' },
    { path: 'gone.txt', letter: 'D' },
  ])
  assert.deepEqual(parseNameStatus('R100\0cut-off-original\0'), [])
})

test('computeGraph continues the first parent and keeps other lanes past a root', () => {
  const commit = (oid: string, parents: string[]): GraphCommit => ({ oid, parents })
  const rows = computeGraph(
    [
      commit('merge', ['left', 'right']),
      commit('left', ['root-left']),
      commit('right', ['root-right']),
      commit('root-left', []),
      commit('root-right', []),
    ],
    {
      current: { id: 'refs/heads/main', name: 'main', revision: 'merge' },
      remote: null,
      base: null,
    },
  )
  assert.deepEqual(
    rows.map((row) => row.oid),
    ['merge', 'left', 'right', 'root-left', 'root-right'],
  )
  const [merge, left, right, rootLeft, rootRight] = rows
  assert.ok(merge)
  assert.ok(left)
  assert.ok(right)
  assert.ok(rootLeft)
  assert.ok(rootRight)
  assert.equal(merge.kind, 'HEAD')
  assert.equal(merge.lane, 0)
  assert.deepEqual(
    merge.output.map((lane) => lane.id),
    ['left', 'right'],
  )
  assert.equal(left.lane, 0)
  assert.deepEqual(
    left.output.map((lane) => lane.id),
    ['root-left', 'right'],
  )
  assert.equal(right.lane, 1)
  assert.deepEqual(
    right.output.map((lane) => lane.id),
    ['root-left', 'root-right'],
  )
  assert.deepEqual(
    rootLeft.output.map((lane) => lane.id),
    ['root-right'],
  )
  assert.equal(rootLeft.lane, 0)
  assert.deepEqual(rootRight.output, [])
})

test('computeGraph keeps current, remote and base references on their commits', () => {
  const references: GraphReferences = {
    current: { id: 'refs/heads/main', name: 'main', revision: 'tip' },
    remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'base' },
    base: { id: 'refs/heads/dev', name: 'dev', revision: 'base' },
  }
  const commits: GraphCommit[] = [
    {
      oid: 'tip',
      parents: ['base'],
      refs: parseRefs('HEAD -> refs/heads/main'),
    },
    {
      oid: 'base',
      parents: [],
      refs: parseRefs('refs/heads/dev, refs/remotes/origin/main'),
    },
  ]
  const rows = computeGraph(commits, references)
  const tip = rows.find((row) => row.oid === 'tip')
  const base = rows.find((row) => row.oid === 'base')
  assert.ok(tip)
  assert.ok(base)
  assert.deepEqual(tip.refs.map((ref) => ref.id).sort(), ['refs/heads/main'])
  assert.deepEqual(base.refs.map((ref) => ref.id).sort(), [
    'refs/heads/dev',
    'refs/remotes/origin/main',
  ])
})

test('bindReferenceTargets moves special badges and demotes a detached checkout', () => {
  const commits: GraphCommit[] = [
    {
      oid: 'tip',
      parents: ['old'],
      refs: parseRefs('HEAD -> refs/heads/main, tag: refs/tags/keep'),
    },
    { oid: 'old', parents: [], refs: parseRefs('refs/remotes/origin/main') },
  ]
  const references: GraphReferences = {
    current: { id: 'refs/heads/main', name: 'main', revision: 'old' },
    remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'tip' },
    base: { id: 'refs/heads/dev', name: 'dev', revision: 'tip' },
  }
  const rebound = bindReferenceTargets(commits, references)
  const tip = rebound.find((commit) => commit.oid === 'tip')
  const old = rebound.find((commit) => commit.oid === 'old')
  assert.ok(tip)
  assert.ok(old)
  assert.deepEqual(
    tip.refs?.map((ref) => `${ref.id}:${ref.kind}`),
    ['refs/tags/keep:tag', 'refs/remotes/origin/main:remote', 'refs/heads/dev:branch'],
  )
  assert.deepEqual(
    old.refs?.map((ref) => `${ref.id}:${ref.kind}`),
    ['refs/heads/main:head'],
  )

  const detached: GraphReferences = {
    current: { id: 'old', name: 'old', revision: 'old' },
    remote: null,
    base: null,
  }
  const demoted = bindReferenceTargets(commits, detached)
  const mainRef = demoted
    .find((commit) => commit.oid === 'tip')
    ?.refs?.find((ref) => ref.id === 'refs/heads/main')
  assert.equal(mainRef?.kind, 'branch')
})
