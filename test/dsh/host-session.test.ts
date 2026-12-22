/**
 * Real-DSH Session boundary integration tests.
 *
 * Sessions created by the real Host bind a working directory (through a
 * Workspace or directly). Sessions are addressing and directory namespaces
 * behind the trust fence, not per-Session caller authentication: a trusted
 * local caller that knows another Session id can address it, while a repository
 * identity stays bound to the Session label that was issued it.
 */
import assert from 'node:assert/strict'
import { mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@playwright/test'
import type { OutputResult, RepositoriesResult, StatusResult } from '../../src/shared/git.ts'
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
let plainDir = ''
let repoADir = ''
let repoBDir = ''
let canonicalA = ''
let canonicalB = ''
let canonicalPlain = ''
let sessionA = ''
let sessionB = ''
let plainSession = ''
let repoIdA = ''
let repoIdB = ''

function requireDsh(): DshTestInstance {
  assert.ok(dsh !== undefined, 'the real DSH instance is running')
  return dsh
}

test.beforeAll(async () => {
  const current = await startDsh()
  dsh = current
  await waitForPlugin(current)
  plainDir = await mkdtemp(join(tmpdir(), 'dsh-git-session-plain-'))
  const first = await createGitRepo({ name: 'session-a' })
  repos.push(first)
  repoADir = first.dir
  const second = await createGitRepo({ name: 'session-b' })
  repos.push(second)
  repoBDir = second.dir
  canonicalA = await realpath(repoADir)
  canonicalB = await realpath(repoBDir)
  canonicalPlain = await realpath(plainDir)

  const firstOpened = await openWorkspaceSession(current, repoADir)
  sessionA = firstOpened.sessionId
  const secondOpened = await openWorkspaceSession(current, repoBDir)
  sessionB = secondOpened.sessionId
  const plainOpened = await openWorkspaceSession(current, plainDir)
  plainSession = plainOpened.sessionId

  repoIdA = containingRepository(await discoverRepositories(current, sessionA)).repoId
  repoIdB = containingRepository(await discoverRepositories(current, sessionB)).repoId
})

test.afterAll(async () => {
  await cleanupDshTest(dsh, repos, plainDir === '' ? [] : [plainDir])
})

test('a workspace-bound Session discovers its repository with a canonical directory and opaque identity', async () => {
  const current = requireDsh()
  const discovered = await discoverRepositories(current, sessionA)
  assert.equal(discovered.sessionDirectory, canonicalA)
  assert.equal(discovered.truncated, false)
  assert.equal(discovered.repositories.length, 1)
  const entry = discovered.repositories[0]
  assert.ok(entry)
  assert.equal(entry.repoId, repoIdA)
  assert.equal(entry.root, canonicalA)
  assert.equal(entry.name, repoADir.split(/[\\/]/).at(-1))
  assert.equal(entry.relativePath, '')
  assert.equal(entry.containsSession, true)
  assert.equal(entry.kind, 'repository')
  assert.match(entry.repoId, /^[A-Za-z0-9_-]+$/)
  assert.ok(entry.repoId.length > 40)
  assert.equal(entry.repoId.includes(canonicalA), false, 'the identity carries no plaintext path')
  assert.equal(entry.repoId.includes(repoADir), false)

  const repeated = await discoverRepositories(current, sessionA)
  assert.deepEqual(repeated, discovered, 'repeated discovery keeps identities deterministic')

  const status = await current.rpc<StatusResult>('status', { sessionId: sessionA, repoId: repoIdA })
  assert.equal(status.status, 200)
  assert.ok(status.body.ok)
  assert.equal(status.body.value.repo.root, canonicalA)
  assert.equal(status.body.value.repo.cwd, canonicalA)
  assert.equal(status.body.value.repo.branch, 'main')
})

test('a Session outside any repository answers an empty list without running Git', async () => {
  const current = requireDsh()
  await current.rpcValue('clear-output', { sessionId: plainSession, channel: 'git' })
  const discovered = await discoverRepositories(current, plainSession)
  assert.deepEqual(discovered, {
    sessionDirectory: canonicalPlain,
    repositories: [],
    truncated: false,
  })
  const entries = (
    await current.rpcValue<OutputResult>('output', {
      sessionId: plainSession,
      channel: 'git',
    })
  ).entries
  assert.deepEqual(entries, [], 'filesystem discovery logged no Git command')
})

test('two Sessions keep separate directories and per-Session repository identities', async () => {
  const current = requireDsh()
  const discoveredA = await discoverRepositories(current, sessionA)
  const discoveredB = await discoverRepositories(current, sessionB)
  assert.equal(discoveredA.sessionDirectory, canonicalA)
  assert.equal(discoveredB.sessionDirectory, canonicalB)
  assert.notEqual(discoveredA.sessionDirectory, discoveredB.sessionDirectory)
  const entryA = containingRepository(discoveredA)
  const entryB = containingRepository(discoveredB)
  assert.equal(entryA.root, canonicalA)
  assert.equal(entryB.root, canonicalB)
  assert.equal(entryA.repoId, repoIdA)
  assert.equal(entryB.repoId, repoIdB)
  assert.notEqual(repoIdA, repoIdB)

  await writeFile(join(repoBDir, 'only-in-session-b.txt'), 'second session\n')
  // The same trusted caller addresses either Session by naming its identity;
  // the label is an addressing namespace, not caller authentication.
  const statusB = await current.rpc<StatusResult>('status', {
    sessionId: sessionB,
    repoId: repoIdB,
  })
  assert.equal(statusB.status, 200)
  assert.ok(statusB.body.ok)
  assert.equal(statusB.body.value.repo.root, canonicalB)
  assert.ok(
    statusB.body.value.files.some(
      (entry) => entry.path === 'only-in-session-b.txt' && entry.untracked,
    ),
  )
  const statusA = await current.rpc<StatusResult>('status', {
    sessionId: sessionA,
    repoId: repoIdA,
  })
  assert.equal(statusA.status, 200)
  assert.ok(statusA.body.ok)
  assert.equal(statusA.body.value.repo.root, canonicalA)
  assert.deepEqual(statusA.body.value.files, [])

  for (const [sessionId, repoId] of [
    [sessionB, repoIdA],
    [sessionA, repoIdB],
  ] as const) {
    const foreign = await current.rpc('status', { sessionId, repoId })
    assert.equal(foreign.status, 404, `foreign identity under ${sessionId}`)
    assert.equal(foreign.body.ok, false)
    if (foreign.body.ok) assert.fail('a cross-Session repository identity resolved')
    assert.equal(foreign.body.error.code, 'repository-not-found')
    assert.equal(foreign.body.error.message, 'That repository is no longer available.')
    assert.equal(foreign.body.error.message.includes(canonicalA), false)
    assert.equal(foreign.body.error.message.includes(canonicalB), false)
  }
  const stillWorks = await current.rpc<StatusResult>('status', {
    sessionId: sessionA,
    repoId: repoIdA,
  })
  assert.equal(stillWorks.status, 200)
  assert.ok(stillWorks.body.ok)
  assert.equal(stillWorks.body.value.repo.root, canonicalA)
})

test('missing, malformed and unknown Session identities fail with stable codes', async () => {
  const current = requireDsh()
  const missing = await current.rpc('repositories', {})
  assert.equal(missing.status, 400)
  assert.equal(missing.body.ok, false)
  if (missing.body.ok) assert.fail('a missing Session identity resolved')
  assert.equal(missing.body.error.code, 'bad-request')
  assert.equal(missing.body.error.message, 'A Session identity is required.')

  const missingRepository = await current.rpc('status', { repoId: repoIdA })
  assert.equal(missingRepository.status, 400)
  assert.equal(missingRepository.body.ok, false)
  if (missingRepository.body.ok) assert.fail('a missing Session identity resolved')
  assert.equal(missingRepository.body.error.code, 'bad-request')

  for (const sessionId of ['', 'bad session', '../session-a', 's'.repeat(201), 42, null, ['a']]) {
    const malformed = await current.rpc<RepositoriesResult>('repositories', { sessionId })
    assert.equal(malformed.status, 400, `malformed Session ${JSON.stringify(sessionId)}`)
    assert.equal(malformed.body.ok, false)
    if (malformed.body.ok) assert.fail('a malformed Session identity resolved')
    assert.equal(malformed.body.error.code, 'bad-request')
    assert.equal(malformed.body.error.message, 'A Session identity is required.')
  }
  const malformedRepository = await current.rpc('status', {
    sessionId: 'bad session',
    repoId: repoIdA,
  })
  assert.equal(malformedRepository.status, 400)
  assert.equal(malformedRepository.body.ok, false)
  if (malformedRepository.body.ok) assert.fail('a malformed Session identity resolved')
  assert.equal(malformedRepository.body.error.code, 'bad-request')

  for (const sessionId of ['session-does-not-exist', '00000000-0000-4000-8000-000000000000']) {
    const unknown = await current.rpc<RepositoriesResult>('repositories', { sessionId })
    assert.equal(unknown.status, 404, `unknown Session ${sessionId}`)
    assert.equal(unknown.body.ok, false)
    if (unknown.body.ok) assert.fail('an unknown Session identity resolved')
    assert.equal(unknown.body.error.code, 'session-not-found')
    assert.equal(unknown.body.error.message, `Session "${sessionId}" has no working directory.`)
    assert.equal(unknown.body.error.message.includes(canonicalA), false)

    const unknownRepository = await current.rpc('status', { sessionId, repoId: repoIdA })
    assert.equal(unknownRepository.status, 404)
    assert.equal(unknownRepository.body.ok, false)
    if (unknownRepository.body.ok) assert.fail('an unknown Session identity resolved')
    assert.equal(unknownRepository.body.error.code, 'session-not-found')
  }
})
