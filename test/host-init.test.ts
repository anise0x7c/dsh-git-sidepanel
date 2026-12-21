/**
 * Host tests for creating a repository in a Session working directory.
 *
 * Every case runs through the real loopback route, so validation, repository
 * discovery and Git initialization exercise the same path the browser calls.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type { GitGraphOperation, GitGraphRpcValues } from '../src/shared/git.ts'
import { withRepositoryId } from './support/host-repo-call.ts'
import { withSessionServer } from './support/host-server.ts'
import type { RpcReply } from './support/types.ts'

const execFile = promisify(execFileCallback)
const ENV_KEYS = [
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
] as const
const savedEnv: Record<string, string | undefined> = {}
/** Git's null config file on the running platform. */
const NULL_CONFIG = process.platform === 'win32' ? 'NUL' : '/dev/null'
let tmpRoot = ''
let identityConfig = ''
let sha256DefaultConfig = ''

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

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
  tmpRoot = await mkdtemp(join(tmpdir(), 'dsh-git-sidepanel-init-'))
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
  identityConfig = join(tmpRoot, 'gitconfig')
  await writeFile(identityConfig, '[user]\n\tname = Init Test\n\temail = init@example.test\n')
  sha256DefaultConfig = join(tmpRoot, 'gitconfig-sha256-default')
  await writeFile(
    sha256DefaultConfig,
    '[user]\n\tname = Init Test\n\temail = init@example.test\n[init]\n\tdefaultObjectFormat = sha256\n',
  )
  process.env.GIT_CONFIG_GLOBAL = identityConfig
  process.env.GIT_CONFIG_SYSTEM = NULL_CONFIG
})

after(async () => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await rm(tmpRoot, { recursive: true, force: true })
})

test('init honors explicit SHA-1 even when Git defaults new repositories to SHA-256', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'sha1-override-'))
  const previous = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = sha256DefaultConfig
  try {
    const result = await withSessionServer(directory, (url) =>
      callAt(url, 'init', { branch: 'main' }),
    )
    assert.equal(result.status, 200)
    assert.equal(result.body.ok, true)
  } finally {
    process.env.GIT_CONFIG_GLOBAL = previous
  }
  assert.equal((await git(directory, 'rev-parse', '--show-object-format')).trim(), 'sha1')
})

test('init succeeds without a configured Git identity because no commit is made', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'identity-'))
  const result = await (async () => {
    process.env.GIT_CONFIG_GLOBAL = NULL_CONFIG
    try {
      return await withSessionServer(directory, (url) => callAt(url, 'init', { branch: 'main' }))
    } finally {
      process.env.GIT_CONFIG_GLOBAL = identityConfig
    }
  })()
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  await assert.rejects(git(directory, 'rev-parse', '--verify', 'HEAD'))
})

test('init refuses malformed .git files with repository-exists and writes nothing', async () => {
  for (const [label, content] of [
    ['missing-gitdir', 'gitdir: /nonexistent/git/metadata\n'],
    ['invalid-format', 'not a gitdir line\n'],
  ] as const) {
    const directory = await mkdtemp(join(tmpRoot, `${label}-`))
    await writeFile(join(directory, '.git'), content, 'utf8')
    await writeFile(join(directory, 'kept.txt'), 'keep\n', 'utf8')
    const result = await withSessionServer(directory, (url) =>
      callAt(url, 'init', { branch: 'main' }),
    )
    assert.equal(result.status, 409, `${label} status`)
    assert.equal(result.body.ok, false, `${label} fails`)
    if (result.body.ok) assert.fail(`${label} must refuse existing Git metadata`)
    assert.equal(result.body.error.code, 'repository-exists', `${label} code`)
    assert.equal(await readFile(join(directory, '.git'), 'utf8'), content)
    assert.equal(await readFile(join(directory, 'kept.txt'), 'utf8'), 'keep\n')
    assert.deepEqual((await readdir(directory)).sort(), ['.git', 'kept.txt'])
  }
})

test('init rejects invalid options before creating Git metadata', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'invalid-'))
  await withSessionServer(directory, async (url) => {
    const branch = await callAt(url, 'init', { branch: 'bad name' })
    assert.equal(branch.status, 400)
    assert.equal(branch.body.ok, false)
    if (!branch.body.ok) assert.equal(branch.body.error.code, 'bad-request')

    const empty = await callAt(url, 'init', { branch: '' })
    assert.equal(empty.status, 400)

    const optionLike = await callAt(url, 'init', { branch: '-main' })
    assert.equal(optionLike.status, 400)
    assert.equal(optionLike.body.ok, false)
    if (!optionLike.body.ok) {
      assert.match(optionLike.body.error.message, /not a valid branch name/)
    }

    const objectFormat = await callAt(url, 'init', { branch: 'main', objectFormat: 'md5' })
    assert.equal(objectFormat.status, 400)
    assert.equal(objectFormat.body.ok, false)
    if (!objectFormat.body.ok) assert.equal(objectFormat.body.error.code, 'bad-request')
  })
  assert.equal(await exists(join(directory, '.git')), false)
})
