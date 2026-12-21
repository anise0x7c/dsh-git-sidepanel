/**
 * Real Git output parsed by the Host's working-tree and commit diff readers.
 *
 * These fixtures cover header-like diff content, consecutive hunks, and
 * missing trailing newlines in actual `git diff` and `git diff-tree` output.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { readCommitDiff, readDiff } from '../src/host/git/diff.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

/**
 * Run Git in one fixture directory.
 * @param cwd - fixture directory.
 * @param args - Git arguments.
 * @returns standard output.
 */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/**
 * Create an isolated repository with a deterministic identity.
 * @param prefix - temporary directory prefix.
 * @returns repository root.
 */
async function createFixture(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Diff Test')
  await git(directory, 'config', 'user.email', 'diff@example.test')
  return directory
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-diff-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-diff-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('working-tree and commit diffs parse real Git output faithfully', async () => {
  const repo = await createFixture('header-like-')
  const rangesBefore = `${Array.from({ length: 12 }, (_, index) => `line ${index + 1}`).join('\n')}\n`
  const rangesAfter = rangesBefore
    .replace('line 1\n', 'line one\n')
    .replace('line 12\n', 'line twelve\n')
  await writeFile(join(repo, 'query.sql'), 'select 1;\n-- foo\nselect 2;\n')
  await writeFile(join(repo, 'ranges.txt'), rangesBefore)
  await writeFile(join(repo, 'tail.txt'), 'first\nlast')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-qm', 'initial')
  const rootOid = (await git(repo, 'rev-parse', 'HEAD')).trim()

  await writeFile(join(repo, 'query.sql'), 'select 1;\n++ bar\nselect 2;\n')
  await writeFile(join(repo, 'ranges.txt'), rangesAfter)
  await writeFile(join(repo, 'tail.txt'), 'first\nnext')

  const queryDiff = await readDiff(repo, 'query.sql', false, false)
  assert.equal(queryDiff.truncated, false)
  assert.equal(queryDiff.oldPath, 'query.sql')
  assert.equal(queryDiff.newPath, 'query.sql')
  assert.equal(queryDiff.additions, 1)
  assert.equal(queryDiff.deletions, 1)
  const queryHunk = queryDiff.hunks[0]
  assert.ok(queryHunk, 'the query diff has no hunk')
  assert.deepEqual(queryHunk.lines, [
    { t: ' ', text: 'select 1;' },
    { t: '-', text: '-- foo' },
    { t: '+', text: '++ bar' },
    { t: ' ', text: 'select 2;' },
  ])

  const rangesDiff = await readDiff(repo, 'ranges.txt', false, false)
  assert.equal(rangesDiff.hunks.length, 2)
  assert.equal(rangesDiff.additions, 2)
  assert.equal(rangesDiff.deletions, 2)

  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-qm', 'change content')
  const oid = (await git(repo, 'rev-parse', 'HEAD')).trim()

  const commitQuery = await readCommitDiff(repo, 'query.sql', oid)
  assert.equal(commitQuery.commit, oid)
  assert.equal(commitQuery.additions, 1)
  assert.equal(commitQuery.deletions, 1)
  assert.deepEqual(commitQuery.hunks[0]?.lines, queryHunk.lines)

  const commitRanges = await readCommitDiff(repo, 'ranges.txt', oid)
  assert.equal(commitRanges.hunks.length, 2)
  assert.equal(commitRanges.additions, 2)
  assert.equal(commitRanges.deletions, 2)

  const commitTail = await readCommitDiff(repo, 'tail.txt', oid)
  assert.equal(commitTail.additions, 1)
  assert.equal(commitTail.deletions, 1)
  assert.deepEqual(commitTail.hunks[0]?.lines, [
    { t: ' ', text: 'first' },
    { t: '-', text: 'last' },
    { t: '+', text: 'next' },
  ])

  const rootQuery = await readCommitDiff(repo, 'query.sql', rootOid)
  assert.equal(rootQuery.additions, 3)
  assert.equal(rootQuery.deletions, 0)
  assert.ok(rootQuery.hunks[0]?.lines.some((line) => line.t === '+' && line.text === '-- foo'))
})

test('working-tree diffs refuse invalid rename sources and linked paths', async () => {
  const repo = await createFixture('rename-safety-')
  await writeFile(join(repo, 'kept.txt'), 'base\n')
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-qm', 'initial')
  await git(repo, 'mv', 'kept.txt', 'moved.txt')
  const outside = await mkdtemp(join(tmpRoot, 'outside-'))
  await symlink(outside, join(repo, 'linked'), 'dir')

  const cases: ReadonlyArray<readonly [unknown, string]> = [
    ['../outside.txt', 'path-outside-repository'],
    ['/etc/passwd', 'bad-request'],
    ['--cached', 'bad-request'],
    ['bad\0path', 'bad-request'],
    [42, 'bad-request'],
    ['linked/old.txt', 'path-outside-repository'],
  ]
  for (const [origPath, expected] of cases) {
    await assert.rejects(
      readDiff(repo, 'moved.txt', true, false, origPath as string),
      (error: unknown) => {
        const failure = error as { readonly code?: unknown }
        assert.equal(failure.code, expected, `origPath ${String(origPath)}`)
        return true
      },
    )
  }
  await assert.rejects(readDiff(repo, 'linked/file.txt', false, false), (error: unknown) => {
    const failure = error as { readonly code?: unknown }
    assert.equal(failure.code, 'path-outside-repository')
    return true
  })
})
