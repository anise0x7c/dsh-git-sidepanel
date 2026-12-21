/**
 * Host clone destination safety regressions.
 *
 * Real temporary directories and symbolic links prove that a direct clone call
 * rechecks containment without writing outside the Session directory.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { cloneRepository } from '../src/host/git/clone.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''
let source = ''

/** Run Git in one directory and return its standard output. */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/** Create one local repository that a clone can use as its source URL. */
async function createSource(): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, 'clone-source-'))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Clone Safety Test')
  await git(directory, 'config', 'user.email', 'clone-safety@example.test')
  await writeFile(join(directory, 'file.txt'), 'base\n')
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', 'base commit')
  return directory
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-clone-safety-'))
  source = await createSource()
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('cloneRepository rechecks containment when called directly', async () => {
  const session = await mkdtemp(join(tmpRoot, 'session-direct-'))
  const outside = await mkdtemp(join(tmpRoot, 'outside-direct-'))
  await symlink(outside, join(session, 'linked'), 'dir')

  await assert.rejects(
    cloneRepository(session, source, join(session, 'linked', 'direct')),
    (error: unknown) =>
      error instanceof GitGraphError &&
      error.code === 'path-outside-repository' &&
      error.status === 400,
  )
  assert.deepEqual(await readdir(outside), [])
})
