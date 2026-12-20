/**
 * Bounded status reads: an oversized untracked listing falls back to Git's
 * collapsed directory view, states that fact on the wire, keeps directory
 * actions safe, and fails with an explicit bounded error when even the
 * collapsed read is too large.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { discardPaths, stagePaths } from '../src/host/git/changes.ts'
import { parseStatus, readStatus } from '../src/host/git/status.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

async function fixture(name: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, `${name}-`))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Status Degradation Test')
  await git(directory, 'config', 'user.email', 'degradation@example.test')
  return directory
}

async function commitAll(repo: string, message = 'base'): Promise<void> {
  await git(repo, 'add', '-A')
  await git(repo, 'commit', '-q', '-m', message)
}

async function untrackedFiles(repo: string, directory: string, count = 40): Promise<void> {
  await mkdir(join(repo, directory, 'nested'), { recursive: true })
  for (let index = 0; index < count; index += 1) {
    await writeFile(
      join(repo, directory, `file-${String(index).padStart(2, '0')}.txt`),
      'untracked\n',
    )
  }
  await writeFile(join(repo, directory, 'nested', 'deep.txt'), 'deep\n')
}

/**
 * Bound that lets Git's collapsed listing through while the full listing is
 * rejected, computed from the real fixture output.
 */
async function fallbackBound(repo: string): Promise<number> {
  const full = await git(
    repo,
    'status',
    '--porcelain=v2',
    '--branch',
    '-z',
    '--untracked-files=all',
  )
  const collapsed = await git(
    repo,
    'status',
    '--porcelain=v2',
    '--branch',
    '-z',
    '--untracked-files=normal',
  )
  const fullBytes = Buffer.byteLength(full)
  const collapsedBytes = Buffer.byteLength(collapsed)
  assert.ok(fullBytes > collapsedBytes + 10, 'the fixture must overflow the full listing')
  return collapsedBytes + 10
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-status-limit-'))
})

after(async () => {
  assert.equal(dirname(tmpRoot), tmpdir())
  assert.ok(basename(tmpRoot).startsWith('dsh-git-sidepanel-status-limit-'))
  await rm(tmpRoot, { recursive: true, force: true })
})

test('parseStatus marks collapsed untracked directories without a trailing slash path', () => {
  const parsed = parseStatus('# branch.head main\0? folder/\0? plain.txt\0')
  assert.deepEqual(parsed.files, [
    {
      kind: 'untracked',
      x: '?',
      y: '?',
      path: 'folder',
      conflict: false,
      untracked: true,
      untrackedDirectory: true,
    },
    {
      kind: 'untracked',
      x: '?',
      y: '?',
      path: 'plain.txt',
      conflict: false,
      untracked: true,
    },
  ])
})

test('an oversized untracked listing falls back to collapsed directories with correct status fields', async () => {
  const repo = await fixture('collapsed')
  await writeFile(join(repo, 'tracked.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'tracked.txt'), 'base\nchanged\n')
  await untrackedFiles(repo, 'untracked')
  const bound = await fallbackBound(repo)

  const status = await readStatus(repo, repo, { maxOutputBytes: bound })
  assert.equal(status.untrackedCollapsed, true)
  assert.equal(status.repo.branch, 'main')
  assert.equal(status.repo.detached, false)
  assert.equal(status.repo.unborn, false)
  assert.equal(status.repo.root, repo)
  assert.equal(status.repo.cwd, repo)
  const tracked = status.files.find((file) => file.path === 'tracked.txt')
  assert.ok(tracked, 'the tracked change survives the fallback')
  assert.equal(tracked.kind, 'ordinary')
  assert.equal(tracked.x, '.')
  assert.equal(tracked.y, 'M')
  const collapsed = status.files.find((file) => file.path === 'untracked')
  assert.ok(collapsed, 'the collapsed directory is reported as one row')
  assert.equal(collapsed.kind, 'untracked')
  assert.equal(collapsed.untracked, true)
  assert.equal(collapsed.untrackedDirectory, true)
  assert.equal(
    status.files.some((file) => file.path.startsWith('untracked/')),
    false,
    'individual files below the collapsed directory are not listed',
  )

  const complete = await readStatus(repo, repo)
  assert.equal(complete.untrackedCollapsed, false)
  assert.ok(complete.files.some((file) => file.path === 'untracked/file-00.txt'))
  assert.equal(
    complete.files.some((file) => file.untrackedDirectory === true),
    false,
  )
})

test('a fallback that also exceeds the bound fails with the bounded output-limit failure', async () => {
  const repo = await fixture('still-too-large')
  await writeFile(join(repo, 'base.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'base.txt'), 'changed\n')

  let failure: unknown
  await assert.rejects(
    () => readStatus(repo, repo, { maxOutputBytes: 8 }),
    (error: unknown) => {
      failure = error
      return true
    },
  )
  assert.ok(failure instanceof GitGraphError)
  assert.equal(failure.code, 'git-output-limit')
  assert.equal(failure.status, 409)
  assert.match(failure.message, /produced more output than the Host can accept/)
  assert.ok(failure.message.length < 300, 'the error text stays bounded')
  assert.equal(failure.message.includes(repo), false, 'the error text carries no repository path')
})

test('staging a collapsed untracked directory stages its files', async () => {
  const repo = await fixture('stage-collapsed')
  await writeFile(join(repo, 'base.txt'), 'base\n')
  await commitAll(repo)
  await untrackedFiles(repo, 'batch')
  const bound = await fallbackBound(repo)
  const status = await readStatus(repo, repo, { maxOutputBytes: bound })
  const entry = status.files.find((file) => file.path === 'batch' && file.untrackedDirectory)
  assert.ok(entry, 'the collapsed directory row is missing')

  await stagePaths(repo, [{ path: entry.path }])
  const staged = await git(repo, 'diff', '--cached', '--name-only')
  assert.match(staged, /batch\/file-00\.txt/)
  assert.match(staged, /batch\/nested\/deep\.txt/)
  assert.match(staged, /batch\/file-39\.txt/)
})

test('discarding a collapsed untracked directory deletes untracked files and keeps ignored ones', async () => {
  const repo = await fixture('discard-collapsed')
  await writeFile(join(repo, '.gitignore'), 'batch/ignored.txt\n')
  await writeFile(join(repo, 'base.txt'), 'base\n')
  await commitAll(repo)
  await untrackedFiles(repo, 'batch')
  await writeFile(join(repo, 'batch', 'ignored.txt'), 'ignored\n')
  const bound = await fallbackBound(repo)
  const status = await readStatus(repo, repo, { maxOutputBytes: bound })
  const entry = status.files.find((file) => file.path === 'batch' && file.untrackedDirectory)
  assert.ok(entry, 'the collapsed directory row is missing')

  await discardPaths(repo, 'worktree', [{ path: entry.path, untracked: true }])
  await assert.rejects(lstat(join(repo, 'batch', 'file-00.txt')))
  await assert.rejects(lstat(join(repo, 'batch', 'nested')))
  assert.equal(await readFile(join(repo, 'batch', 'ignored.txt'), 'utf8'), 'ignored\n')
  const after = await readStatus(repo, repo, { maxOutputBytes: bound })
  assert.equal(
    after.files.some((file) => file.path === 'batch'),
    false,
    'a directory holding only ignored files is no longer reported as untracked',
  )
})

test('a collapsed directory entry cannot delete a directory that contains tracked files', async () => {
  const repo = await fixture('mixed-directory')
  await mkdir(join(repo, 'mixed'), { recursive: true })
  await writeFile(join(repo, 'mixed', 'tracked.txt'), 'base\n')
  await commitAll(repo)
  await writeFile(join(repo, 'mixed', 'new.txt'), 'new\n')

  await assert.rejects(
    () => discardPaths(repo, 'worktree', [{ path: 'mixed', untracked: true }]),
    (error: unknown) => {
      assert.ok(error instanceof GitGraphError)
      assert.equal(error.code, 'not-untracked')
      return true
    },
  )
  assert.equal(await readFile(join(repo, 'mixed', 'tracked.txt'), 'utf8'), 'base\n')
  assert.equal(await readFile(join(repo, 'mixed', 'new.txt'), 'utf8'), 'new\n')
})
