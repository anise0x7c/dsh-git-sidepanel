/**
 * Real-DSH Host integration for the Session-keyed output channels.
 *
 * Each test drives real Git work through the guarded RPC route and inspects the
 * bounded `git`, `commit` and `plugin` channels: command-line shape, duration,
 * exit codes, first error line, cursor paging, per-Session and per-channel
 * isolation, clearing, truncation, content omission and failure redaction.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { realpath, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from '@playwright/test'
import type {
  CommitResult,
  OutputResult,
  RemotesResult,
  RepositoriesResult,
  StatusResult,
} from '../../src/shared/git.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, startDsh } from './support/instance.ts'

let dsh: DshTestInstance | undefined
const disposers: Array<() => Promise<void>> = []
const createdPaths: string[] = []

function requireDsh(): DshTestInstance {
  assert.ok(dsh, 'DSH instance is running')
  return dsh
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function createRepo(name: string): Promise<GitRepo> {
  const repo = await createGitRepo({ name })
  createdPaths.push(repo.dir)
  disposers.push(() => repo.dispose())
  return repo
}

async function ok<T>(
  op: string,
  sessionId: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return requireDsh().rpcValue<T>(op, { sessionId, ...params })
}

async function expectError(
  op: string,
  sessionId: string,
  params: Record<string, unknown>,
  status: number,
  code: string,
): Promise<{ readonly code: string; readonly message: string }> {
  const response = await requireDsh().rpc(op, { sessionId, ...params })
  assert.equal(response.status, status, `${op} HTTP status`)
  assert.equal(response.body.ok, false, `${op} should fail`)
  if (response.body.ok) assert.fail(`${op} should fail`)
  assert.equal(response.body.error.code, code, `${op} failure code`)
  return response.body.error
}

async function openRepoSession(
  repo: GitRepo,
): Promise<{ sessionId: string; repoId: string; root: string }> {
  const instance = requireDsh()
  const workspaceId = await instance.createWorkspace(repo.dir)
  const sessionId = await instance.createSession({ workspaceId })
  const root = await realpath(repo.dir)
  const listed = await ok<RepositoriesResult>('repositories', sessionId)
  const entry = listed.repositories.find((candidate) => candidate.root === root)
  assert.ok(entry, `repositories discovers ${root}`)
  return { sessionId, repoId: entry.repoId, root }
}

function assertBoundedLines(entries: OutputResult['entries']): void {
  for (const entry of entries) {
    assert.equal(entry.message.includes('\n'), false, 'one output entry is one line')
    assert.ok(Array.from(entry.message).length <= 300, 'output entry text is bounded')
  }
}

test.beforeAll(async () => {
  dsh = await startDsh()
})

test.afterAll(async () => {
  const instance = dsh
  await instance?.stop()
  if (instance !== undefined) {
    assert.equal(isProcessAlive(instance.pid), false, 'DSH process exited')
    if (process.env.DSH_TEST_KEEP !== '1') {
      assert.equal(existsSync(instance.runDir), false, 'DSH run directory removed')
    }
  }
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  for (const path of createdPaths) {
    assert.equal(existsSync(path), false, `temporary path removed: ${path}`)
  }
})

test('output records Git command shape, duration, exit codes and error first lines', async () => {
  const repo = await createRepo('output-shape')
  const { sessionId, repoId } = await openRepoSession(repo)
  await ok('clear-output', sessionId, {})

  const before = Date.now()
  await ok<StatusResult>('status', sessionId, { repoId })
  const after = Date.now()
  const first = await ok<OutputResult>('output', sessionId, {})
  assert.equal(first.truncated, false)
  assert.equal(first.cursor, first.entries.at(-1)?.seq)
  const statusEntry = first.entries.find((entry) =>
    entry.message.startsWith('> git status --porcelain=v2 --branch -z --untracked-files=all '),
  )
  assert.ok(statusEntry)
  assert.equal(statusEntry.scope, 'git')
  assert.equal(statusEntry.level, 'info')
  assert.match(
    statusEntry.message,
    /^> git status --porcelain=v2 --branch -z --untracked-files=all \[\d+ms\]$/,
  )
  assert.ok(statusEntry.at >= before && statusEntry.at <= after)
  assert.ok(statusEntry.seq > 0)
  assert.ok(first.entries.length >= 2, 'status reads its Git directory and workspace')
  for (const entry of first.entries) {
    assert.equal(entry.scope, 'git')
    assert.ok(['info', 'warning', 'error'].includes(entry.level))
  }
  assertBoundedLines(first.entries)

  await repo.writeFile('file.txt', 'content\n')
  await ok('stage', sessionId, { repoId, entries: [{ path: 'file.txt' }] })
  const commit = await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: 'SECRET_COMMIT_MESSAGE_1',
  })
  assert.equal(commit.ok, true)
  const head = await repo.head()
  await ok('create-tag', sessionId, { repoId, oid: head, name: 'v1' })
  const failure = await expectError(
    'create-tag',
    sessionId,
    { repoId, oid: head, name: 'v1' },
    409,
    'git-command-failed',
  )
  assert.match(failure.message, /already exists/i)

  const later = await ok<OutputResult>('output', sessionId, { since: first.cursor })
  assert.ok(later.entries.length > 0)
  assert.equal(later.cursor, later.entries.at(-1)?.seq)
  assert.equal(later.truncated, false)
  assert.ok(later.entries.every((entry) => entry.seq > first.cursor))
  const commitEntry = later.entries.find((entry) => entry.message.startsWith('> git commit '))
  assert.ok(commitEntry)
  assert.match(commitEntry.message, /^> git commit -m <message> \[\d+ms\]$/)
  assert.equal(commitEntry.level, 'info')
  const emptyDiff = later.entries.find((entry) =>
    /^> git diff --cached --quiet \(1\) \[\d+ms\]$/.test(entry.message),
  )
  assert.ok(emptyDiff)
  assert.equal(emptyDiff.level, 'warning')
  const tagFailure = later.entries.find((entry) =>
    /^> git tag -- v1 [0-9a-f]{40} \(128\) \[\d+ms\]: fatal: tag 'v1' already exists$/.test(
      entry.message,
    ),
  )
  assert.ok(tagFailure)
  assert.equal(tagFailure.level, 'warning')
  assertBoundedLines(later.entries)
  const all = await ok<OutputResult>('output', sessionId, {})
  assert.equal(
    JSON.stringify(all.entries).includes('SECRET_COMMIT_MESSAGE_1'),
    false,
    'commit messages never reach the output channel',
  )
})

test('output omits repository contents, diffs, prompts and generated messages', async () => {
  const repo = await createRepo('output-content')
  const { sessionId, repoId } = await openRepoSession(repo)
  await ok('clear-output', sessionId, {})
  await ok('clear-output', sessionId, { channel: 'commit' })
  await ok('clear-output', sessionId, { channel: 'plugin' })

  const baseContent = 'SOURCE_CONTENT_CANARY_7f3a'
  const changedContent = 'CHANGED_CONTENT_CANARY_42de'
  const untrackedContent = 'UNTRACKED_CONTENT_CANARY_8e21'
  const firstMessage = 'COMMIT_MESSAGE_CANARY_91bc'
  const secondMessage = 'SECOND_MESSAGE_CANARY_5c6d'
  await repo.writeFile('src/app.txt', `${baseContent}\n`)
  await ok('stage', sessionId, { repoId, entries: [{ path: 'src/app.txt' }] })
  await ok('commit', sessionId, { repoId, message: firstMessage })

  await writeFile(join(repo.dir, 'src', 'app.txt'), `${baseContent}\n${changedContent}\n`, 'utf8')
  await repo.writeFile('notes.txt', `${untrackedContent}\n`)
  await ok<StatusResult>('status', sessionId, { repoId })
  const unstaged = await ok<unknown>('diff', sessionId, {
    repoId,
    path: 'src/app.txt',
    staged: false,
  })
  assert.equal(JSON.stringify(unstaged).includes(changedContent), true)
  await ok('stage', sessionId, { repoId, entries: [{ path: 'src/app.txt' }] })
  const staged = await ok<unknown>('diff', sessionId, {
    repoId,
    path: 'src/app.txt',
    staged: true,
  })
  assert.equal(JSON.stringify(staged).includes(changedContent), true)
  const untracked = await ok<unknown>('diff', sessionId, {
    repoId,
    path: 'notes.txt',
    untracked: true,
  })
  assert.equal(JSON.stringify(untracked).includes(untrackedContent), true)
  await ok('stage', sessionId, {
    repoId,
    entries: [{ path: 'src/app.txt' }, { path: 'notes.txt' }],
  })
  await ok<CommitResult>('commit', sessionId, {
    repoId,
    message: secondMessage,
  })
  await expectError('generate-commit-message', sessionId, { repoId }, 409, 'nothing-to-commit')

  const malformed = await requireDsh().raw('/api/dsh-git-sidepanel/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  })
  assert.equal(malformed.status, 400)
  const gitChannel = await ok<OutputResult>('output', sessionId, { channel: 'git' })
  const commitChannel = await ok<OutputResult>('output', sessionId, { channel: 'commit' })
  const pluginChannel = await ok<OutputResult>('output', sessionId, { channel: 'plugin' })
  assert.ok(gitChannel.entries.length > 0)
  assert.ok(commitChannel.entries.length > 0)
  assert.equal(
    commitChannel.entries.every((entry) => entry.scope === 'suggest'),
    true,
  )
  assert.deepEqual(pluginChannel.entries, [])
  assertBoundedLines(gitChannel.entries)
  assertBoundedLines(commitChannel.entries)
  assert.ok(
    gitChannel.entries.some((entry) => /^> git commit -m <message> \[\d+ms\]$/.test(entry.message)),
    'the commit command line is recorded with its message hidden',
  )
  assert.ok(
    commitChannel.entries.some((entry) => entry.level === 'error'),
    'the generation failure is recorded on the commit channel',
  )
  const serialized = JSON.stringify({
    git: gitChannel.entries,
    commit: commitChannel.entries,
    plugin: pluginChannel.entries,
  })
  for (const canary of [
    baseContent,
    changedContent,
    untrackedContent,
    firstMessage,
    secondMessage,
  ]) {
    assert.equal(serialized.includes(canary), false, `output omits ${canary}`)
  }
  for (const leaked of ['diff --git', '@@', '--- a/', '+++ b/']) {
    assert.equal(serialized.includes(leaked), false, `output omits diff text ${leaked}`)
  }
})

test('failure responses and output redact credentials, query tokens and absolute paths', async () => {
  const repo = await createRepo('output-redact')
  const { sessionId, repoId } = await openRepoSession(repo)
  await ok('clear-output', sessionId, {})

  const credUrl = 'https://alice:super-secret@127.0.0.1:1/repo.git?token=top-secret&keep=1'
  await ok('add-remote', sessionId, { repoId, name: 'origin', url: credUrl })
  assert.equal((await repo.git('config', '--get', 'remote.origin.url')).trim(), credUrl)
  const remotes = (await ok<RemotesResult>('remotes', sessionId, { repoId })).remotes
  assert.equal(remotes.length, 1)
  const origin = remotes[0]
  assert.ok(origin)
  assert.equal(origin.name, 'origin')
  assert.equal(origin.fetchUrl.includes('alice'), false)
  assert.equal(origin.fetchUrl.includes('super-secret'), false)
  assert.equal(origin.fetchUrl.includes('top-secret'), false)
  assert.match(origin.fetchUrl, /https:\/\/\*\*\*@127\.0\.0\.1:1\/repo\.git\?keep=1/)
  assert.equal(origin.pushUrl, origin.fetchUrl)

  const failed = await expectError('fetch', sessionId, { repoId }, 409, 'git-command-failed')
  assert.equal(/alice|super-secret|top-secret/.test(failed.message), false)
  assert.ok(Array.from(failed.message).length <= 500)
  assert.equal(failed.message.includes(repo.dir), false)
  const read = await ok<OutputResult>('output', sessionId, { channel: 'git' })
  assertBoundedLines(read.entries)
  const serialized = JSON.stringify(read.entries)
  assert.equal(/alice|super-secret|top-secret/.test(serialized), false)
  assert.equal(serialized.includes(repo.dir), false)
  const addEntry = read.entries.find((entry) =>
    entry.message.startsWith('> git remote add -- origin '),
  )
  assert.ok(addEntry)
  assert.match(
    addEntry.message,
    /> git remote add -- origin https:\/\/\*\*\*@127\.0\.0\.1:1\/repo\.git\?keep=1 \[\d+ms\]$/,
  )
  const fetchEntry = read.entries.find((entry) => entry.message.startsWith('> git fetch '))
  assert.ok(fetchEntry)
  assert.equal(fetchEntry.level, 'warning')
  assert.match(fetchEntry.message, /^> git fetch \(\d+\) \[\d+ms\]: /)
  assert.equal(/alice|super-secret|top-secret/.test(fetchEntry.message), false)

  await ok('remove-remote', sessionId, { repoId, name: 'origin' })
  const missing = join(dirname(repo.dir), `${repo.id}-missing.git`)
  await ok('add-remote', sessionId, { repoId, name: 'broken', url: missing })
  const pathFailure = await expectError('fetch', sessionId, { repoId }, 409, 'git-command-failed')
  assert.equal(pathFailure.message.includes(missing), false)
  assert.equal(pathFailure.message.includes(repo.dir), false)
  assert.match(pathFailure.message, /<path>/)
  const after = await ok<OutputResult>('output', sessionId, { channel: 'git' })
  assertBoundedLines(after.entries)
  const afterText = JSON.stringify(after.entries)
  assert.equal(afterText.includes(missing), false)
  assert.equal(afterText.includes(repo.dir), false)
  assert.ok(
    after.entries.some(
      (entry) => entry.level === 'warning' && entry.message.startsWith('> git fetch '),
    ),
  )
  assert.ok(afterText.includes('<path>'))
  assert.equal((await repo.git('config', '--get', 'remote.broken.url')).trim(), missing)
})

test('output is Session-scoped, paged by cursor, truncated after a clear and cleared per channel', async () => {
  const repoA = await createRepo('output-a')
  const repoB = await createRepo('output-b')
  const sessionA = await openRepoSession(repoA)
  const sessionB = await openRepoSession(repoB)
  await ok('clear-output', sessionA.sessionId, {})
  await ok('clear-output', sessionB.sessionId, {})

  await repoA.writeFile('alpha-session-a.txt', 'alpha content\n')
  await repoB.writeFile('beta-session-b.txt', 'beta content\n')
  await ok('stage', sessionA.sessionId, {
    repoId: sessionA.repoId,
    entries: [{ path: 'alpha-session-a.txt' }],
  })
  await ok('stage', sessionB.sessionId, {
    repoId: sessionB.repoId,
    entries: [{ path: 'beta-session-b.txt' }],
  })
  const outA = await ok<OutputResult>('output', sessionA.sessionId, {})
  const outB = await ok<OutputResult>('output', sessionB.sessionId, {})
  assert.ok(outA.entries.length > 0)
  assert.ok(outB.entries.length > 0)
  assert.ok(outA.entries.some((entry) => entry.message.includes('add -A -- alpha-session-a.txt')))
  assert.equal(JSON.stringify(outA.entries).includes('beta-session-b.txt'), false)
  assert.ok(outB.entries.some((entry) => entry.message.includes('add -A -- beta-session-b.txt')))
  assert.equal(JSON.stringify(outB.entries).includes('alpha-session-a.txt'), false)
  assert.equal(JSON.stringify(outA.entries).includes('alpha content'), false)
  assert.equal(JSON.stringify(outB.entries).includes('beta content'), false)
  const outADefault = await ok<OutputResult>('output', sessionA.sessionId, {})
  assert.deepEqual(
    outADefault.entries.map((entry) => entry.seq),
    outA.entries.map((entry) => entry.seq),
    'the default output channel is git',
  )

  await expectError('output', sessionA.sessionId, { since: -1 }, 400, 'bad-request')
  await expectError('output', sessionA.sessionId, { since: 1.5 }, 400, 'bad-request')
  await expectError('output', sessionA.sessionId, { since: 'later' }, 400, 'bad-request')
  await expectError('output', sessionA.sessionId, { channel: 'other' }, 400, 'bad-request')
  await expectError('clear-output', sessionA.sessionId, { channel: 'other' }, 400, 'bad-request')

  const settledA = await ok<OutputResult>('output', sessionA.sessionId, {
    since: outA.cursor,
  })
  assert.deepEqual(settledA.entries, [])
  assert.equal(settledA.cursor, outA.cursor)
  assert.equal(settledA.truncated, false)

  await ok('clear-output', sessionB.sessionId, {})
  const clearedB = await ok<OutputResult>('output', sessionB.sessionId, {})
  assert.deepEqual(clearedB.entries, [])
  const keptA = await ok<OutputResult>('output', sessionA.sessionId, {})
  assert.equal(keptA.entries.length, outA.entries.length)
  await ok<StatusResult>('status', sessionB.sessionId, { repoId: sessionB.repoId })
  const truncated = await ok<OutputResult>('output', sessionB.sessionId, {
    since: outB.cursor,
  })
  assert.equal(truncated.truncated, true)
  assert.ok(truncated.entries.length > 0)
  assert.ok(truncated.entries.every((entry) => entry.seq > outB.cursor))
  assert.equal(truncated.cursor, truncated.entries.at(-1)?.seq)
  const continued = await ok<OutputResult>('output', sessionB.sessionId, {
    since: truncated.cursor,
  })
  assert.deepEqual(continued.entries, [])
  assert.equal(continued.truncated, false)

  await ok<CommitResult>('commit', sessionA.sessionId, {
    repoId: sessionA.repoId,
    message: 'clean repo for generation',
  })
  await expectError(
    'generate-commit-message',
    sessionA.sessionId,
    { repoId: sessionA.repoId },
    409,
    'nothing-to-commit',
  )
  const gitA = await ok<OutputResult>('output', sessionA.sessionId, { channel: 'git' })
  const commitA = await ok<OutputResult>('output', sessionA.sessionId, { channel: 'commit' })
  const commitB = await ok<OutputResult>('output', sessionB.sessionId, { channel: 'commit' })
  assert.ok(gitA.entries.length > 0)
  assert.ok(commitA.entries.length > 0)
  assert.equal(
    commitA.entries.every((entry) => entry.scope === 'suggest'),
    true,
  )
  assert.equal(
    gitA.entries.some((entry) => entry.scope === 'suggest'),
    false,
  )
  assert.deepEqual(commitB.entries, [])

  await ok('clear-output', sessionA.sessionId, { channel: 'git' })
  const gitCleared = await ok<OutputResult>('output', sessionA.sessionId, { channel: 'git' })
  assert.deepEqual(gitCleared.entries, [])
  const commitKept = await ok<OutputResult>('output', sessionA.sessionId, { channel: 'commit' })
  assert.equal(commitKept.entries.length, commitA.entries.length)
  await ok('clear-output', sessionA.sessionId, { channel: 'commit' })
  assert.deepEqual(
    (await ok<OutputResult>('output', sessionA.sessionId, { channel: 'commit' })).entries,
    [],
  )
  const bStillThere = await ok<OutputResult>('output', sessionB.sessionId, { channel: 'git' })
  assert.ok(bStillThere.entries.length > 0)
  await ok('clear-output', sessionA.sessionId, { channel: 'plugin' })
  assert.deepEqual((await ok<OutputResult>('output', sessionA.sessionId)).entries, [])
})
