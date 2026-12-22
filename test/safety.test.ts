/**
 * Security-boundary tests for the Host route: trust fence, Session and
 * repository identities, Git process isolation, option-shaped input, and
 * bounded/redacted failure text.
 */
import assert from 'node:assert/strict'
import { chmod, readFile, realpath, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import {
  MAX_FAILURE_TEXT,
  redactSensitiveText,
  sanitizeFailureText,
} from '../src/shared/failure-text.ts'
import type { RepositoriesResult, StatusResult } from '../src/shared/git.ts'
import { git, makeTempDir, makeTempRoot, removeTempRoot, write } from './support/git-repo.ts'
import { call, HEALTH_PATH, type RpcResult, sendRpc, startHost, withHost } from './support/host.ts'

const TRUSTED = { 'x-dsh-git-sidepanel': '1' }
let tmpRoot = ''

before(async () => {
  tmpRoot = await makeTempRoot('dsh-git-sidepanel-safety')
})

after(async () => {
  if (tmpRoot !== '') await removeTempRoot(tmpRoot)
})

async function createRepo(name: string, files: Record<string, string> = {}): Promise<string> {
  const directory = await makeTempDir(tmpRoot, name)
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Safety Test')
  await git(directory, 'config', 'user.email', 'safety@example.test')
  const entries = Object.entries(files)
  if (entries.length > 0) {
    for (const [path, content] of entries) await write(directory, path, content)
    await git(directory, 'add', '-A')
    await git(directory, 'commit', '-q', '-m', 'initial commit')
  }
  return directory
}

async function createBare(name: string): Promise<string> {
  const directory = await makeTempDir(tmpRoot, name)
  await git(directory, 'init', '-q', '--bare', '-b', 'main')
  return directory
}

async function head(directory: string): Promise<string> {
  return (await git(directory, 'rev-parse', 'HEAD')).trim()
}

async function refValue(directory: string, ref: string): Promise<string | null> {
  try {
    return (await git(directory, 'rev-parse', '--verify', ref)).trim()
  } catch {
    return null
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function ok<T>(reply: RpcResult<T>): T {
  if (!reply.body.ok) {
    assert.fail(`${reply.status} ${reply.body.error.code}: ${reply.body.error.message}`)
  }
  return reply.body.value
}

function expectFailure(reply: RpcResult<unknown>, status: number, code: string): string {
  assert.equal(reply.status, status)
  assert.equal(reply.body.ok, false)
  if (reply.body.ok) assert.fail('expected a failure envelope')
  assert.equal(reply.body.error.code, code)
  return reply.body.error.message
}

function rpc<T>(baseUrl: string, payload: Record<string, unknown>): Promise<RpcResult<T>> {
  return sendRpc<T>(baseUrl, payload, TRUSTED)
}

test('the trust fence rejects requests without same-origin loopback bundle markers', async () => {
  const repo = await createRepo('trust', { 'file.txt': 'base\n' })
  const initial = await head(repo)
  await write(repo, 'file.txt', 'changed\n')

  await withHost(repo, async (base) => {
    assert.equal((await sendRpc(base, { sessionId: 'session-1', op: 'repositories' })).status, 403)
    assert.equal((await fetch(`${base}${HEALTH_PATH}`)).status, 403)

    const health = await fetch(`${base}${HEALTH_PATH}`, { headers: TRUSTED })
    assert.equal(health.status, 200)
    assert.deepEqual(await health.json(), { ok: true, service: 'dsh-git-sidepanel' })

    const repoId = ok(await call(base, 'repositories')).repositories[0]?.repoId
    assert.ok(repoId)
    const rejected = [
      { ...TRUSTED, 'x-forwarded-for': '127.0.0.1' },
      { ...TRUSTED, 'sec-fetch-site': 'cross-site' },
      { ...TRUSTED, origin: 'http://evil.example' },
    ]
    for (const headers of rejected) {
      const reply: RpcResult<unknown> = await sendRpc<unknown>(
        base,
        {
          sessionId: 'session-1',
          op: 'commit',
          repoId,
          message: 'untrusted',
          stageAll: true,
        },
        headers,
      )
      assert.equal(reply.status, 403, JSON.stringify(headers))
      assert.equal(reply.body.ok, false)
    }
    assert.equal(await head(repo), initial)
    assert.equal((await git(repo, 'diff', '--cached', '--name-only')).trim(), '')
    assert.equal(await readFile(join(repo, 'file.txt'), 'utf8'), 'changed\n')
  })
})

test('Session and repository identities scope access and browser paths are ignored', async () => {
  const repoA = await createRepo('scope-a', { 'a.txt': 'base\n' })
  const repoB = await createRepo('scope-b', { 'b.txt': 'base\n' })
  await write(repoA, 'a.txt', 'changed\n')
  await write(repoB, 'b.txt', 'changed\n')
  const host = await startHost({ 'session-1': repoA, 'session-2': repoB })
  try {
    const listA = ok(
      await rpc<RepositoriesResult>(host.baseUrl, {
        sessionId: 'session-1',
        op: 'repositories',
      }),
    )
    const listB = ok(
      await rpc<RepositoriesResult>(host.baseUrl, {
        sessionId: 'session-2',
        op: 'repositories',
      }),
    )
    const idA = listA.repositories[0]?.repoId
    const idB = listB.repositories[0]?.repoId
    assert.ok(idA !== undefined && idB !== undefined)
    assert.notEqual(idA, idB)
    assert.equal(idA.includes(await realpath(repoA)), false)
    assert.equal(idB.includes(await realpath(repoB)), false)

    expectFailure(
      await rpc(host.baseUrl, { sessionId: 'session-1', op: 'status', repoId: idB }),
      404,
      'repository-not-found',
    )
    const spoofed = ok(
      await rpc<StatusResult>(host.baseUrl, {
        sessionId: 'session-1',
        op: 'status',
        repoId: idA,
        root: repoB,
        cwd: repoB,
        path: repoB,
      }),
    )
    assert.equal(spoofed.repo.root, await realpath(repoA))
    assert.deepEqual(
      spoofed.files.map((file) => file.path),
      ['a.txt'],
    )

    expectFailure(
      await rpc(host.baseUrl, { sessionId: 'session-1', op: 'status', repoId: repoB }),
      404,
      'repository-not-found',
    )
    expectFailure(
      await rpc(host.baseUrl, { sessionId: 'session-1', op: 'status' }),
      400,
      'bad-request',
    )

    const redirected = ok(
      await rpc<RepositoriesResult>(host.baseUrl, {
        sessionId: 'session-1',
        op: 'repositories',
        cwd: repoB,
      }),
    )
    assert.equal(await realpath(redirected.sessionDirectory), await realpath(repoA))
    assert.deepEqual(
      redirected.repositories.map((entry) => entry.root),
      [await realpath(repoA)],
    )
  } finally {
    await host.close()
  }
})

test('inherited GIT_* variables cannot redirect status or staging', async () => {
  const target = await createRepo('env-target', { 'base.txt': 'base\n' })
  await write(target, 'local.txt', 'local\n')
  const foreign = await createRepo('env-foreign', { 'foreign.txt': 'foreign\n' })
  await git(foreign, 'checkout', '-q', '-b', 'other')
  await write(foreign, 'foreign-staged.txt', 'foreign staged\n')
  await git(foreign, 'add', 'foreign-staged.txt')
  const foreignHead = await head(foreign)
  const foreignIndex = await git(foreign, 'ls-files', '--stage')

  const injected: Record<string, string> = {
    GIT_DIR: join(foreign, '.git'),
    GIT_WORK_TREE: foreign,
    GIT_INDEX_FILE: join(foreign, '.git', 'index'),
    GIT_OBJECT_DIRECTORY: join(foreign, '.git', 'objects'),
    GIT_COMMON_DIR: join(foreign, '.git'),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.bare',
    GIT_CONFIG_VALUE_0: 'true',
  }
  const saved = new Map(Object.keys(injected).map((key) => [key, process.env[key]]))
  for (const [key, value] of Object.entries(injected)) process.env[key] = value
  try {
    await withHost(target, async (base) => {
      const status = ok(await call(base, 'status'))
      assert.equal(status.repo.branch, 'main')
      assert.deepEqual(
        status.files.map((file) => file.path),
        ['local.txt'],
      )
      ok(await call(base, 'stage', { entries: [{ path: 'local.txt' }] }))
    })
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  assert.equal((await git(target, 'diff', '--cached', '--name-only')).trim(), 'local.txt')
  assert.equal((await git(foreign, 'symbolic-ref', '--short', 'HEAD')).trim(), 'other')
  assert.equal(await head(foreign), foreignHead)
  assert.equal(await git(foreign, 'ls-files', '--stage'), foreignIndex)
  assert.equal(await readFile(join(foreign, 'foreign-staged.txt'), 'utf8'), 'foreign staged\n')
})

test('a repository-configured fsmonitor command is disabled for plugin reads', {
  skip: process.platform === 'win32',
}, async () => {
  const repo = await createRepo('fsmonitor', { 'tracked.txt': 'base\n' })
  const marker = join(tmpRoot, 'fsmonitor-ran')
  const hook = join(tmpRoot, 'fsmonitor-hook.sh')
  await write(
    tmpRoot,
    'fsmonitor-hook.sh',
    `#!/bin/sh\nprintf 'ran\\n' > ${shellQuote(marker)}\nprintf 'token\\n'\n`,
  )
  await chmod(hook, 0o755)
  await git(repo, 'config', 'core.fsmonitor', hook)

  await git(repo, 'status', '--porcelain=v2')
  assert.equal(await exists(marker), true, 'the fixture fsmonitor did not run')
  await rm(marker)

  await withHost(repo, async (base) => {
    const status = ok(await call(base, 'status'))
    assert.equal(status.repo.branch, 'main')
    assert.deepEqual(status.files, [])
    assert.equal(await exists(marker), false, 'plugin status ran the fsmonitor command')
  })
})

test('option-shaped inputs are rejected before Git can treat them as options', async () => {
  const repo = await createRepo('options', { 'file.txt': 'base\n' })
  const bare = await createBare('options-bare')
  const commit = await head(repo)

  await withHost(repo, async (base) => {
    expectFailure(await call(base, 'stage', { entries: [{ path: '--all' }] }), 400, 'bad-request')
    expectFailure(await call(base, 'checkout', { branch: '--force' }), 400, 'bad-request')
    expectFailure(
      await call(base, 'create-tag', { oid: commit, name: '--annotate' }),
      400,
      'bad-request',
    )
    expectFailure(
      await call(base, 'add-remote', { name: '--mirror', url: bare }),
      400,
      'bad-request',
    )
    expectFailure(
      await call(base, 'add-remote', { name: 'origin', url: '--upload-pack=evil' }),
      400,
      'bad-request',
    )
    expectFailure(await call(base, 'diff', { path: '--no-index' }), 400, 'bad-request')
    expectFailure(
      await call(base, 'clone', { url: '--upload-pack=evil', path: 'cloned' }),
      400,
      'bad-request',
    )

    assert.equal((await git(repo, 'branch', '--show-current')).trim(), 'main')
    assert.equal((await git(repo, 'tag', '--list')).trim(), '')
    assert.equal((await git(repo, 'remote')).trim(), '')
    assert.equal((await git(repo, 'status', '--porcelain')).trim(), '')
    await assert.rejects(stat(join(repo, 'cloned')))
  })
})

test('shared failure text redacts by default and honors explicit options', () => {
  assert.equal(sanitizeFailureText('  \n '), '')
  assert.equal(
    redactSensitiveText('token https://u:p@h/r?api_key=x&view=1'),
    'token https://***@h/r?view=1',
  )
  assert.equal(
    sanitizeFailureText(
      'fatal: https://alice:secret@example.test/r.git?token=t&keep=1 at /srv/file.ts',
    ),
    'fatal: https://***@example.test/r.git?keep=1 at <path>',
  )
  assert.equal(sanitizeFailureText('one\ntwo\nthree\nfour\nfive'), 'one\ntwo\nthree\nfour\n…')
  assert.equal(sanitizeFailureText('one\ntwo\nthree', { maxLines: 2 }), 'one\ntwo\n…')
  const bounded = Array.from(sanitizeFailureText('y'.repeat(100), { maxLength: 40 }))
  assert.equal(bounded.length, 40)
  assert.equal(bounded.at(-1), '…')
  assert.equal(
    sanitizeFailureText(
      'at /tmp/work/repo/src/a.ts and /tmp/work/private/key.txt and /tmp/work/repo',
      { root: '/tmp/work/repo', sensitivePaths: ['/tmp/work/private/key.txt'] },
    ),
    'at src/a.ts and <path> and <repository>',
  )
})

test('remote URLs are redacted for display without changing stored configuration', async () => {
  const repo = await createRepo('redact-remotes', { 'file.txt': 'base\n' })
  const raw = 'https://alice:super-secret@example.test/team/repo.git?token=top-secret&keep=1'
  await git(repo, 'remote', 'add', 'origin', raw)
  const bare = await createBare('redact-bare')

  await withHost(repo, async (base) => {
    const shown = ok(await call(base, 'remotes')).remotes
    assert.equal(shown.length, 1)
    const origin = shown[0]
    assert.ok(origin)
    assert.equal(origin.fetchUrl, 'https://***@example.test/team/repo.git?keep=1')
    assert.equal(origin.pushUrl, origin.fetchUrl)
    assert.doesNotMatch(origin.fetchUrl, /alice|super-secret|top-secret/)
    assert.equal((await git(repo, 'remote', 'get-url', 'origin')).trim(), raw)

    ok(await call(base, 'add-remote', { name: 'local', url: bare }))
    ok(
      await call(base, 'add-remote', {
        name: 'backup',
        url: 'https://bob:backup-pass@example.test/backup.git?access_token=backup-token',
      }),
    )
    const listed = ok(await call(base, 'remotes')).remotes
    const local = listed.find((entry) => entry.name === 'local')
    const backup = listed.find((entry) => entry.name === 'backup')
    assert.equal(local?.fetchUrl, '<path>')
    assert.equal(local?.pushUrl, '<path>')
    assert.equal(backup?.fetchUrl, 'https://***@example.test/backup.git')
    assert.equal(backup?.pushUrl, 'https://***@example.test/backup.git')
    assert.doesNotMatch(
      JSON.stringify(listed),
      /bob|backup-pass|backup-token|alice|super-secret|top-secret/,
    )

    expectFailure(
      await call(base, 'add-remote', { name: 'origin', url: origin.fetchUrl }),
      409,
      'remote-exists',
    )
    assert.equal((await git(repo, 'remote', 'get-url', 'origin')).trim(), raw)
  })
})

test('failed remote output is bounded and redacts credentials and absolute paths', {
  skip: process.platform === 'win32',
  timeout: 30_000,
}, async () => {
  const repo = await createRepo('redact-failure', { 'file.txt': 'base\n' })
  const bare = await createBare('redact-failure-bare')
  await git(repo, 'remote', 'add', 'origin', bare)
  await write(
    bare,
    'hooks/pre-receive',
    [
      '#!/bin/sh',
      `printf 'fatal: https://alice:super-secret@example.test/repo.git?token=top-secret at %s\\n' ${shellQuote(repo)} >&2`,
      `printf 'inside %s\\n' ${shellQuote(join(repo, 'src', 'file.txt'))} >&2`,
      'i=1',
      'while [ $i -le 8 ]; do echo "remote detail line $i padding padding padding" >&2; i=$((i+1)); done',
      "head -c 200000 /dev/zero | tr '\\0' 'x' >&2",
      'exit 1',
      '',
    ].join('\n'),
  )
  await chmod(join(bare, 'hooks', 'pre-receive'), 0o755)

  await withHost(repo, async (base) => {
    const failed = await call(base, 'publish')
    assert.equal(failed.status, 409)
    assert.equal(failed.body.ok, false)
    if (failed.body.ok) return
    assert.equal(failed.body.error.code, 'git-command-failed')
    const message = failed.body.error.message
    assert.ok(Array.from(message).length <= MAX_FAILURE_TEXT)
    assert.ok(message.split('\n').length <= 5)
    assert.doesNotMatch(message, /alice|super-secret|top-secret|x{100}/)
    assert.ok(!message.includes(tmpRoot))
    assert.match(message, /https:\/\/\*\*\*@example\.test\/repo\.git/)
    assert.match(message, /<repository>|src\/file\.txt/)

    const output = ok(await call(base, 'output', { channel: 'git' }))
    assert.ok(output.entries.length > 0)
    for (const entry of output.entries) {
      assert.ok(Array.from(entry.message).length <= MAX_FAILURE_TEXT)
      assert.doesNotMatch(entry.message, /alice|super-secret|top-secret/)
      assert.ok(!entry.message.includes(tmpRoot))
    }
    assert.equal(await refValue(bare, 'refs/heads/main'), null)
  })
})
