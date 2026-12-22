/**
 * Real-DSH Host integration for working-tree rename diffs.
 *
 * The fixture is a real temporary Git repository with a staged rename, a
 * staged rename with content changes, and an unstaged rename whose new path
 * Git tracks as an intent-to-add entry. Every assertion goes through the real
 * guarded RPC route and reads the wire fields the browser receives.
 */
import assert from 'node:assert/strict'
import { mkdtemp, rename, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@playwright/test'
import type { DiffResult, StatusResult } from '../../src/shared/git.ts'
import {
  cleanupDshTest,
  containingRepository,
  discoverRepositories,
  openWorkspaceSession,
  waitForPlugin,
} from './support/checks.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

let dsh: DshTestInstance | undefined
const repos: GitRepo[] = []
const tempRoots: string[] = []
let sessionId = ''
let repoId = ''
let repoRoot = ''

function requireDsh(): DshTestInstance {
  assert.ok(dsh !== undefined, 'the real DSH instance is running')
  return dsh
}

async function callRepository<T>(op: string, params: Record<string, unknown> = {}): Promise<T> {
  return requireDsh().rpcValue<T>(op, { sessionId, repoId, ...params })
}

test.beforeAll(async () => {
  const current = await startDsh()
  dsh = current
  await waitForPlugin(current)
  const repo = await createGitRepo({ name: 'rename-diff' })
  repos.push(repo)
  repoRoot = repo.dir
  await repo.writeFile('src/new.txt', 'new content\n')
  await repo.writeFile(
    'src/moved-source.txt',
    'line one\nline two\nline three\nline four\nline five\n',
  )
  await repo.writeFile('worktree-old.txt', 'worktree content\n')
  await repo.writeFile(
    'worktree-modified-source.txt',
    'line one\nline two\nline three\nline four\nline five\n',
  )
  await repo.stage()
  await repo.commit('base files')

  await repo.git('mv', 'src/new.txt', 'src/renamed-new.txt')
  await repo.git('mv', 'src/moved-source.txt', 'src/moved-destination.txt')
  await repo.writeFile(
    'src/moved-destination.txt',
    'line one\nline two\nline three\nline four\nline five\nline six\n',
  )
  await repo.git('add', 'src/moved-destination.txt')
  await rename(join(repo.dir, 'worktree-old.txt'), join(repo.dir, 'worktree-moved.txt'))
  await repo.git('add', '-N', 'worktree-moved.txt')
  await rename(
    join(repo.dir, 'worktree-modified-source.txt'),
    join(repo.dir, 'worktree-modified-destination.txt'),
  )
  await repo.writeFile(
    'worktree-modified-destination.txt',
    'line one\nline two\nline three\nline four\nline five\nline six\n',
  )
  await repo.git('add', '-N', 'worktree-modified-destination.txt')

  const opened = await openWorkspaceSession(current, repo.dir)
  sessionId = opened.sessionId
  const discovered = await discoverRepositories(current, sessionId)
  repoId = containingRepository(discovered).repoId
})

test.afterAll(async () => {
  await cleanupDshTest(dsh, repos, tempRoots)
})

test('staged rename diffs report rename fields and content hunks', async () => {
  const status = await callRepository<StatusResult>('status')
  const pure = status.files.find((entry) => entry.path === 'src/renamed-new.txt')
  assert.ok(pure)
  assert.equal(pure.kind, 'renamed')
  assert.equal(pure.origPath, 'src/new.txt')
  const modified = status.files.find((entry) => entry.path === 'src/moved-destination.txt')
  assert.ok(modified)
  assert.equal(modified.kind, 'renamed')
  assert.equal(modified.origPath, 'src/moved-source.txt')

  const staged = await callRepository<DiffResult>('diff', {
    path: 'src/renamed-new.txt',
    staged: true,
    origPath: 'src/new.txt',
  })
  assert.equal('commit' in staged, false)
  if ('commit' in staged) assert.fail('a working-tree diff has no commit')
  assert.equal(staged.path, 'src/renamed-new.txt')
  assert.equal(staged.staged, true)
  assert.equal(staged.untracked, false)
  assert.equal(staged.renameFrom, 'src/new.txt')
  assert.equal(staged.renameTo, 'src/renamed-new.txt')
  assert.equal(staged.additions, 0)
  assert.equal(staged.deletions, 0)
  assert.deepEqual(staged.hunks, [])

  const stagedModified = await callRepository<DiffResult>('diff', {
    path: 'src/moved-destination.txt',
    staged: true,
    origPath: 'src/moved-source.txt',
  })
  assert.equal('commit' in stagedModified, false)
  if ('commit' in stagedModified) assert.fail('a working-tree diff has no commit')
  assert.equal(stagedModified.renameFrom, 'src/moved-source.txt')
  assert.equal(stagedModified.renameTo, 'src/moved-destination.txt')
  assert.equal(stagedModified.additions, 1)
  assert.equal(stagedModified.deletions, 0)
  assert.ok(
    stagedModified.hunks.some((hunk) =>
      hunk.lines.some((line) => line.t === '+' && line.text === 'line six'),
    ),
  )
})

test('unstaged rename diffs report the rename instead of an empty file', async () => {
  const status = await callRepository<StatusResult>('status')
  const row = status.files.find((entry) => entry.path === 'worktree-moved.txt')
  assert.ok(row)
  assert.equal(row.kind, 'renamed')
  assert.equal(row.origPath, 'worktree-old.txt')

  const diff = await callRepository<DiffResult>('diff', {
    path: 'worktree-moved.txt',
    staged: false,
    origPath: 'worktree-old.txt',
  })
  assert.equal('commit' in diff, false)
  if ('commit' in diff) assert.fail('a working-tree diff has no commit')
  assert.equal(diff.path, 'worktree-moved.txt')
  assert.equal(diff.staged, false)
  assert.equal(diff.untracked, false)
  assert.equal(diff.renameFrom, 'worktree-old.txt')
  assert.equal(diff.renameTo, 'worktree-moved.txt')
  assert.equal(diff.additions, 0)
  assert.equal(diff.deletions, 0)
  assert.deepEqual(diff.hunks, [])

  const modifiedRow = status.files.find(
    (entry) => entry.path === 'worktree-modified-destination.txt',
  )
  assert.ok(modifiedRow)
  assert.equal(modifiedRow.kind, 'renamed')
  assert.equal(modifiedRow.origPath, 'worktree-modified-source.txt')

  const modified = await callRepository<DiffResult>('diff', {
    path: 'worktree-modified-destination.txt',
    staged: false,
    origPath: 'worktree-modified-source.txt',
  })
  assert.equal('commit' in modified, false)
  if ('commit' in modified) assert.fail('a working-tree diff has no commit')
  assert.equal(modified.path, 'worktree-modified-destination.txt')
  assert.equal(modified.staged, false)
  assert.equal(modified.untracked, false)
  assert.equal(modified.renameFrom, 'worktree-modified-source.txt')
  assert.equal(modified.renameTo, 'worktree-modified-destination.txt')
  assert.equal(modified.additions, 1)
  assert.equal(modified.deletions, 0)
  assert.ok(
    modified.hunks.some((hunk) =>
      hunk.lines.some((line) => line.t === '+' && line.text === 'line six'),
    ),
  )
})

test('diff refuses invalid rename sources and linked paths without running Git on them', async () => {
  const current = requireDsh()
  const outside = await mkdtemp(join(tmpdir(), 'dsh-git-rename-diff-outside-'))
  tempRoots.push(outside)
  await writeFile(join(outside, 'secret.txt'), 'secret\n')
  await symlink(outside, join(repoRoot, 'linked'), 'dir')

  for (const [origPath, status, code] of [
    ['../outside.txt', 400, 'path-outside-repository'],
    ['/etc/passwd', 400, 'bad-request'],
    ['--cached', 400, 'bad-request'],
    ['bad\0path', 400, 'bad-request'],
    [42, 400, 'bad-request'],
    ['linked/old.txt', 400, 'path-outside-repository'],
  ] as const) {
    const refused = await current.rpc('diff', {
      sessionId,
      repoId,
      path: 'src/renamed-new.txt',
      staged: true,
      origPath,
    })
    assert.equal(refused.status, status, `origPath ${String(origPath)} status`)
    assert.equal(refused.body.ok, false, `origPath ${String(origPath)} fails`)
    if (refused.body.ok) assert.fail(`origPath ${String(origPath)} was accepted`)
    assert.equal(refused.body.error.code, code, `origPath ${String(origPath)} code`)
  }
})
