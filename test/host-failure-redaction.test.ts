/**
 * Real Git and loopback-Host coverage for failure text redaction and bounds:
 * remote lists, network failures, stored credentials and a dispatch-level 500.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import { GitGraphError } from '../src/host/errors.ts'
import { MAX_FAILURE_TEXT } from '../src/host/failure-text.ts'
import { addRemote, fetchFrom, pushTo, readRemotes, runRemote } from '../src/host/git/remotes.ts'
import { createFakeContext, routeServer, serverPort } from './support/host-server.ts'

const execFile = promisify(execFileCallback)
let tmpRoot = ''
let sessionRepository = ''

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
 * Quote a value as one POSIX shell word.
 * @param value - literal value.
 * @returns quoted word.
 */
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/**
 * Create an isolated repository with one commit.
 * @param prefix - temporary-directory prefix.
 * @returns repository root.
 */
async function createRepository(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Redaction Test')
  await git(directory, 'config', 'user.email', 'redaction@example.test')
  await writeFile(join(directory, 'base.txt'), 'base\n')
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', 'base')
  return directory
}

/**
 * Create an isolated bare repository.
 * @param prefix - temporary-directory prefix.
 * @returns bare repository root.
 */
async function createBare(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, prefix))
  await git(directory, 'init', '-q', '--bare', '-b', 'main')
  return directory
}

/**
 * Start one fake Host over a loopback server.
 * @param cwd - Session working directory.
 * @param services - optional fake services.
 * @returns server base URL and cleanup.
 */
async function startHost(
  cwd: string,
  services: Parameters<typeof createFakeContext>[2] = {},
): Promise<{ url: string; close: () => Promise<void> }> {
  const host = createFakeContext(cwd, {}, services)
  const server: Server = routeServer(host.routes)
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${serverPort(server)}`,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
      host.dispose()
    },
  }
}

/** Minimal RPC envelope shape read by these tests. */
interface RpcEnvelope {
  ok: boolean
  value?: { entries?: Array<{ level: string; scope: string; message: string }> }
  error?: { code: string; message: string }
}

/**
 * Send one trusted JSON RPC request.
 * @param base - server base URL.
 * @param payload - request body.
 * @returns HTTP status and parsed envelope.
 */
async function postRpc(
  base: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: RpcEnvelope }> {
  const response = await fetch(`${base}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify(payload),
  })
  return { status: response.status, body: (await response.json()) as RpcEnvelope }
}

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-redaction-'))
  sessionRepository = await createRepository('session-')
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

test('readRemotes returns redacted URLs without changing stored credentials or remote operations', async () => {
  const repository = await createRepository('remote-config-')
  const original =
    'https://alice:super-secret@example.test/team/repo.git?token=top-secret-token&keep=1'
  await git(repository, 'remote', 'add', 'origin', original)

  const [origin] = await readRemotes(repository)
  assert.ok(origin)
  assert.equal(origin.name, 'origin')
  assert.equal(
    origin.fetchUrl,
    'https://***@example.test/team/repo.git?keep=1',
    'userinfo and sensitive query parameters are removed from the display URL',
  )
  assert.equal(origin.pushUrl, origin.fetchUrl)
  for (const value of [origin.fetchUrl, origin.pushUrl]) {
    assert.doesNotMatch(value, /alice|super-secret|top-secret/)
  }
  assert.equal(
    (await git(repository, 'remote', 'get-url', 'origin')).trim(),
    original,
    'the stored remote URL keeps its real credentials',
  )

  const backup = 'https://bob:backup-pass@example.test/backup.git?access_token=backup-token'
  await addRemote(repository, 'backup', backup)
  const remotes = await readRemotes(repository)
  const shown = remotes.find((entry) => entry.name === 'backup')
  assert.deepEqual(shown, {
    name: 'backup',
    fetchUrl: 'https://***@example.test/backup.git',
    pushUrl: 'https://***@example.test/backup.git',
  })
  assert.equal(
    (await git(repository, 'remote', 'get-url', 'backup')).trim(),
    backup,
    'a form write keeps the URL the user supplied',
  )

  const redactedOrigin = origin.fetchUrl
  await assert.rejects(
    () => addRemote(repository, 'origin', redactedOrigin),
    (error: unknown) => {
      assert.ok(error instanceof GitGraphError)
      assert.equal(error.code, 'remote-exists')
      return true
    },
    'the displayed URL cannot overwrite the stored credential URL',
  )
  assert.equal(
    (await git(repository, 'remote', 'get-url', 'origin')).trim(),
    original,
    'rejecting the duplicate add leaves the stored credentials unchanged',
  )

  const bare = await createBare('bare-')
  const sync = await createRepository('sync-')
  await git(sync, 'remote', 'add', 'origin', bare)
  const [localRemote] = await readRemotes(sync)
  assert.ok(localRemote)
  assert.equal(
    localRemote.fetchUrl,
    '<path>',
    'absolute local remote paths are hidden from the browser list',
  )
  await pushTo(sync, 'origin')
  assert.equal(
    (await git(bare, 'rev-parse', '--verify', 'refs/heads/main')).trim(),
    (await git(sync, 'rev-parse', 'HEAD')).trim(),
    'push uses the original stored remote configuration',
  )

  const peer = await mkdtemp(join(tmpRoot, 'peer-'))
  await git(peer, 'clone', '-q', bare, '.')
  await git(peer, 'config', 'user.name', 'Peer')
  await git(peer, 'config', 'user.email', 'peer@example.test')
  await writeFile(join(peer, 'peer.txt'), 'from peer\n')
  await git(peer, 'add', '-A')
  await git(peer, 'commit', '-q', '-m', 'peer change')
  await git(peer, 'push', '-q', 'origin', 'main')
  const expected = (await git(peer, 'rev-parse', 'HEAD')).trim()

  await fetchFrom(sync, false, false)
  assert.equal(
    (await git(sync, 'rev-parse', 'refs/remotes/origin/main')).trim(),
    expected,
    'fetch uses the original stored remote configuration',
  )
})

test('runRemote bounds and redacts a failing remote command with a real hook', {
  skip: process.platform === 'win32',
  timeout: 30_000,
}, async () => {
  const repository = await createRepository('hook-repo-')
  const bare = await createBare('hook-bare-')
  await git(repository, 'remote', 'add', 'origin', bare)
  const hook = join(bare, 'hooks', 'pre-receive')
  await writeFile(
    hook,
    [
      '#!/bin/sh',
      `printf 'fatal: https://alice:super-secret@example.test/repo.git?token=top-secret at %s\\n' ${shellQuote(repository)} >&2`,
      `printf 'inside %s\\n' ${shellQuote(join(repository, 'src', 'file.txt'))} >&2`,
      'i=1',
      'while [ $i -le 8 ]; do echo "remote detail line $i padding padding padding" >&2; i=$((i+1)); done',
      "head -c 200000 /dev/zero | tr '\\0' 'x' >&2",
      'exit 1',
      '',
    ].join('\n'),
  )
  await chmod(hook, 0o755)

  let failure: GitGraphError | undefined
  try {
    await runRemote(repository, ['push', 'origin', 'HEAD:refs/heads/main'])
  } catch (error) {
    assert.ok(error instanceof GitGraphError)
    failure = error
  }
  assert.ok(failure, 'the rejected push must fail')
  assert.equal(failure.code, 'git-command-failed')
  assert.equal(failure.status, 409)
  assert.ok(Array.from(failure.message).length <= MAX_FAILURE_TEXT)
  assert.ok(failure.message.split('\n').length <= 5)
  assert.doesNotMatch(
    failure.message,
    /alice|super-secret|top-secret|\/home\/|hook-repo|hook-bare/,
    'credentials and absolute paths are absent from the failure',
  )
  assert.doesNotMatch(failure.message, /x{100}/, 'oversized output is clipped')
  assert.match(failure.message, /https:\/\/\*\*\*@example\.test\/repo\.git/)
  assert.match(failure.message, /<repository>|src\/file\.txt/)
})

test('an unexpected dispatch failure returns and logs bounded redacted text', async () => {
  const raw = [
    "ENOENT: no such file or directory, open '/home/alice/secret/project/config.txt' via https://alice:super-secret@example.test/repo.git?token=top-secret",
    `detail ${'z'.repeat(2000)}`,
  ].join('\n')
  const host = await startHost(sessionRepository, {
    sessionsError: Object.assign(new Error(raw), { code: 'ENOENT' }),
  })
  try {
    const failed = await postRpc(host.url, { sessionId: 'session-1', op: 'repositories' })
    assert.equal(failed.status, 500)
    assert.equal(failed.body.ok, false)
    assert.equal(failed.body.error?.code, 'internal')
    const message = failed.body.error?.message ?? ''
    assert.ok(Array.from(message).length <= MAX_FAILURE_TEXT)
    assert.doesNotMatch(message, /\/home\/alice|secret\/project|super-secret|top-secret/)
    assert.doesNotMatch(message, /\n\s+at /, 'no stack trace is returned')
    assert.match(message, /<path>/)
    assert.match(message, /https:\/\/\*\*\*@example\.test\/repo\.git/)

    const output = await postRpc(host.url, {
      sessionId: 'session-1',
      op: 'output',
      channel: 'plugin',
    })
    assert.equal(output.status, 200)
    assert.equal(output.body.ok, true)
    const entry = output.body.value?.entries?.find((row) => row.scope === 'dispatch')
    assert.ok(entry, 'the dispatch failure leaves a plugin-channel row')
    assert.equal(entry.level, 'error')
    assert.ok(Array.from(entry.message).length <= 300)
    assert.doesNotMatch(
      entry.message,
      /\/home\/alice|secret\/project|super-secret|top-secret|\/home\/|z{100}/,
    )
    assert.match(entry.message, /<path>/)
    assert.match(entry.message, /https:\/\/\*\*\*@example\.test\/repo\.git/)
  } finally {
    await host.close()
  }
})
