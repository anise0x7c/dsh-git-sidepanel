/**
 * Host clone destination safety regressions.
 *
 * Real temporary directories, symbolic links and the real loopback route prove
 * that a clone refuses linked destinations without writing outside the Session,
 * while ordinary nested destinations still clone normally.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { cloneRepository } from '../src/host/git/clone.ts'
import type { GitGraphOperation, GitGraphRpcValues } from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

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

/** Post one operation to a test server with the trust header. */
async function callAt<Operation extends GitGraphOperation>(
  baseUrl: string,
  op: Operation,
  payload: Record<string, unknown> = {},
): Promise<{ status: number; body: RpcReply<GitGraphRpcValues[Operation]> }> {
  const requestPayload = await withRepositoryId(baseUrl, 'session-1', op, payload)
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: 'session-1', op, ...requestPayload }),
  })
  return {
    status: response.status,
    body: (await response.json()) as RpcReply<GitGraphRpcValues[Operation]>,
  }
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-clone-safety-'))
  source = await createSource()
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('clone refuses a symlinked parent pointing outside the Session directory', async () => {
  const session = await mkdtemp(join(tmpRoot, 'session-external-'))
  const outside = await mkdtemp(join(tmpRoot, 'outside-target-'))
  await symlink(outside, join(session, 'linked'), 'dir')

  await withSessionServer(session, async (baseUrl) => {
    const escaped = await callAt(baseUrl, 'clone', { url: source, path: 'linked/cloned' })
    assert.equal(escaped.status, 400)
    assert.equal(escaped.body.ok, false)
    assert.equal(escaped.body.error.code, 'path-outside-repository')
    assert.deepEqual(await readdir(outside), [], 'the outside directory stays untouched')
    await assert.rejects(
      () => lstat(join(outside, 'cloned')),
      (error: NodeJS.ErrnoException) => error.code === 'ENOENT',
    )
  })
})

test('clone refuses a symlinked destination component even when it points inside', async () => {
  const session = await mkdtemp(join(tmpRoot, 'session-internal-'))
  await mkdir(join(session, 'real'))
  await symlink(join(session, 'real'), join(session, 'linked'), 'dir')

  await withSessionServer(session, async (baseUrl) => {
    const refused = await callAt(baseUrl, 'clone', { url: source, path: 'linked/cloned' })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.ok, false)
    assert.equal(refused.body.error.code, 'path-outside-repository')
    assert.deepEqual(await readdir(join(session, 'real')), [])
  })
})

test('clone refuses a destination that is itself a symbolic link', async () => {
  const session = await mkdtemp(join(tmpRoot, 'session-final-link-'))
  const outside = await mkdtemp(join(tmpRoot, 'outside-final-'))
  await symlink(outside, join(session, 'linked-target'), 'dir')

  await withSessionServer(session, async (baseUrl) => {
    const refused = await callAt(baseUrl, 'clone', {
      url: source,
      path: 'linked-target',
    })
    assert.equal(refused.status, 400)
    assert.equal(refused.body.ok, false)
    assert.equal(refused.body.error.code, 'path-outside-repository')
    assert.deepEqual(await readdir(outside), [])
  })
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

test('clone still creates a repository at an ordinary nested destination', async () => {
  const session = await mkdtemp(join(tmpRoot, 'session-nested-'))
  await mkdir(join(session, 'nested', 'deeper'), { recursive: true })

  await withSessionServer(session, async (baseUrl) => {
    const cloned = await callAt(baseUrl, 'clone', {
      url: source,
      path: 'nested/deeper/cloned',
    })
    assert.equal(cloned.status, 200)
    assert.equal(cloned.body.ok, true)
    assert.equal(cloned.body.value.ok, true)
    assert.equal(cloned.body.value.path, 'nested/deeper/cloned')
    assert.equal(
      await readFile(join(session, 'nested', 'deeper', 'cloned', 'file.txt'), 'utf8'),
      'base\n',
    )
    assert.equal(
      (
        await git(join(session, 'nested', 'deeper', 'cloned'), 'rev-parse', '--show-toplevel')
      ).trim(),
      join(session, 'nested', 'deeper', 'cloned'),
    )

    const existing = await callAt(baseUrl, 'clone', {
      url: source,
      path: 'nested/deeper/cloned',
    })
    assert.equal(existing.status, 409)
    assert.equal(existing.body.ok, false)
    assert.equal(existing.body.error.code, 'clone-target-exists')
  })
})
