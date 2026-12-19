/**
 * Host tests for creating a repository in a Session working directory.
 *
 * Every case runs through the real loopback route, so validation, repository
 * discovery and file writes exercise the same path the browser calls.
 */
import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type { GitGraphOperation, GitGraphRpcValues } from '../src/shared/git.ts'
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
let tmpRoot = ''
let identityConfig = ''
let sha256DefaultConfig = ''
const MIT_LICENSE_TEXT = 'MIT License\n\nCopyright (c) <year> <copyright holders>\n'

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
  const response = await fetch(`${baseUrl}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: 'session-1', op, ...payload }),
  })
  return {
    status: response.status,
    body: (await response.json()) as RpcReply<GitGraphRpcValues[Operation]>,
  }
}

/** Replace the Host fetch only for SPDX requests while one test runs. */
async function withSpdxFetch<T>(
  respond: (url: string) => Response | Promise<Response>,
  run: () => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('https://spdx.org/')) return Promise.resolve().then(() => respond(url))
    return original(input, init)
  }) as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = original
  }
}

/** One SPDX license JSON answer. */
function spdxResponse(licenseId: string, licenseText: string): Response {
  return new Response(JSON.stringify({ licenseId, licenseText, isDeprecatedLicenseId: false }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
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
  process.env.GIT_CONFIG_SYSTEM = '/dev/null'
})

after(async () => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await rm(tmpRoot, { recursive: true, force: true })
})

test('init creates a repository on the chosen branch and writes starter files', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'files-'))
  await writeFile(join(directory, 'existing.txt'), 'already here\n')
  const result = await withSessionServer(directory, (url) =>
    callAt(url, 'init', { branch: 'trunk', gitignore: true, readme: true }),
  )
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  if (!result.body.ok) return
  assert.deepEqual(result.body.value, { ok: true, branch: 'trunk' })
  assert.equal((await git(directory, 'symbolic-ref', '--short', 'HEAD')).trim(), 'trunk')
  const ignore = await readFile(join(directory, '.gitignore'), 'utf8')
  assert.match(ignore, /\.DS_Store/)
  assert.match(ignore, /\*\.log/)
  assert.match(ignore, /!\.env\.example/)
  assert.doesNotMatch(ignore, /node_modules\//)
  assert.equal(await readFile(join(directory, 'README.md'), 'utf8'), `# ${basename(directory)}\n`)
  const status = (await git(directory, 'status', '--porcelain=v1', '--untracked-files=all'))
    .trim()
    .split('\n')
    .sort()
  assert.deepEqual(status, ['?? .gitignore', '?? README.md', '?? existing.txt'])
})

test('init creates a SHA-256 repository with an initial commit when selected', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'sha256-'))
  const result = await withSessionServer(directory, (url) =>
    callAt(url, 'init', {
      branch: 'main',
      objectFormat: 'sha256',
      readme: true,
      initialCommit: true,
    }),
  )
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal((await git(directory, 'rev-parse', '--show-object-format')).trim(), 'sha256')
  assert.equal((await git(directory, 'log', '-1', '--format=%H')).trim().length, 64)
  assert.equal((await git(directory, 'ls-files')).trim(), 'README.md')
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

test('init downloads the selected license from SPDX into LICENSE', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'license-'))
  let requested = ''
  const result = await withSpdxFetch(
    (url) => {
      requested = url
      return spdxResponse('MIT', MIT_LICENSE_TEXT)
    },
    () =>
      withSessionServer(directory, (url) =>
        callAt(url, 'init', { branch: 'main', license: 'MIT', readme: true }),
      ),
  )
  assert.equal(requested, 'https://spdx.org/licenses/MIT.json')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(await readFile(join(directory, 'LICENSE'), 'utf8'), MIT_LICENSE_TEXT)
})

test('an initial commit contains only the starter files', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'commit-'))
  await writeFile(join(directory, 'existing.txt'), 'keep workspace files untracked\n')
  const result = await withSpdxFetch(
    () => spdxResponse('MIT', MIT_LICENSE_TEXT),
    () =>
      withSessionServer(directory, (url) =>
        callAt(url, 'init', {
          branch: 'main',
          gitignore: true,
          license: 'MIT',
          readme: true,
          initialCommit: true,
        }),
      ),
  )
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal((await git(directory, 'log', '-1', '--format=%s')).trim(), 'Initial commit')
  assert.match(await readFile(join(directory, '.gitignore'), 'utf8'), /\.DS_Store/)
  const tracked = (await git(directory, 'ls-files')).trim().split('\n').sort()
  assert.deepEqual(tracked, ['.gitignore', 'LICENSE', 'README.md'])
  const status = (await git(directory, 'status', '--porcelain=v1', '--untracked-files=all')).trim()
  assert.equal(status, '?? existing.txt')
})

test('an initial commit without starter files creates an empty root commit', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'empty-commit-'))
  const result = await withSessionServer(directory, (url) =>
    callAt(url, 'init', { branch: 'main', initialCommit: true }),
  )
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal((await git(directory, 'rev-list', '--count', 'HEAD')).trim(), '1')
  assert.equal((await git(directory, 'log', '-1', '--format=%s')).trim(), 'Initial commit')
  assert.equal((await git(directory, 'ls-files')).trim(), '')
})

test('init refuses a directory that is already inside a repository', async () => {
  const repository = await mkdtemp(join(tmpRoot, 'existing-'))
  await git(repository, 'init', '-q', '-b', 'main')
  const status = await withSessionServer(repository, async (url) => {
    const result = await callAt(url, 'init', { branch: 'other' })
    return result
  })
  assert.equal(status.status, 409)
  assert.equal(status.body.ok, false)
  if (!status.body.ok) assert.equal(status.body.error.code, 'repository-exists')
  assert.equal((await git(repository, 'symbolic-ref', '--short', 'HEAD')).trim(), 'main')

  const subdirectory = await mkdtemp(join(repository, 'nested-'))
  const nestedResult = await withSessionServer(subdirectory, (url) =>
    callAt(url, 'init', { branch: 'other' }),
  )
  assert.equal(nestedResult.status, 409)
  assert.equal(nestedResult.body.ok, false)
  if (!nestedResult.body.ok) assert.equal(nestedResult.body.error.code, 'repository-exists')
  assert.equal(await exists(join(subdirectory, '.git')), false)
})

test('init refuses existing .git metadata that Git cannot resolve as a repository', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'metadata-'))
  await mkdir(join(directory, '.git'))
  const result = await withSessionServer(directory, (url) =>
    callAt(url, 'init', { branch: 'main', readme: true }),
  )
  assert.equal(result.status, 409)
  assert.equal(result.body.ok, false)
  if (!result.body.ok) assert.equal(result.body.error.code, 'repository-exists')
  assert.equal(await exists(join(directory, '.git')), true)
  assert.equal(await exists(join(directory, 'README.md')), false)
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

    const license = await callAt(url, 'init', { branch: 'main', license: 'Proprietary' })
    assert.equal(license.status, 400)
    assert.equal(license.body.ok, false)
    if (!license.body.ok) assert.equal(license.body.error.code, 'bad-request')
  })
  assert.equal(await exists(join(directory, '.git')), false)
})

test('init refuses starter files that already exist without touching them', async () => {
  const ignoreDirectory = await mkdtemp(join(tmpRoot, 'ignore-exists-'))
  await writeFile(join(ignoreDirectory, '.gitignore'), 'mine\n')
  const ignoreResult = await withSessionServer(ignoreDirectory, (url) =>
    callAt(url, 'init', { branch: 'main', gitignore: true }),
  )
  assert.equal(ignoreResult.status, 409)
  assert.equal(ignoreResult.body.ok, false)
  if (!ignoreResult.body.ok) assert.equal(ignoreResult.body.error.code, 'init-file-exists')
  assert.equal(await readFile(join(ignoreDirectory, '.gitignore'), 'utf8'), 'mine\n')
  assert.equal(await exists(join(ignoreDirectory, '.git')), false)

  const readmeDirectory = await mkdtemp(join(tmpRoot, 'readme-exists-'))
  await writeFile(join(readmeDirectory, 'README.md'), 'my readme\n')
  const readmeResult = await withSessionServer(readmeDirectory, (url) =>
    callAt(url, 'init', { branch: 'main', readme: true }),
  )
  assert.equal(readmeResult.status, 409)
  assert.equal(readmeResult.body.ok, false)
  if (!readmeResult.body.ok) assert.equal(readmeResult.body.error.code, 'init-file-exists')
  assert.equal(await readFile(join(readmeDirectory, 'README.md'), 'utf8'), 'my readme\n')
  assert.equal(await exists(join(readmeDirectory, '.git')), false)

  const licenseDirectory = await mkdtemp(join(tmpRoot, 'license-exists-'))
  await writeFile(join(licenseDirectory, 'LICENSE'), 'my license\n')
  let fetched = false
  const licenseResult = await withSpdxFetch(
    () => {
      fetched = true
      return spdxResponse('MIT', MIT_LICENSE_TEXT)
    },
    () =>
      withSessionServer(licenseDirectory, (url) =>
        callAt(url, 'init', { branch: 'main', license: 'MIT' }),
      ),
  )
  assert.equal(licenseResult.status, 409)
  assert.equal(licenseResult.body.ok, false)
  if (!licenseResult.body.ok) assert.equal(licenseResult.body.error.code, 'init-file-exists')
  assert.equal(fetched, false, 'an existing LICENSE is refused before downloading')
  assert.equal(await readFile(join(licenseDirectory, 'LICENSE'), 'utf8'), 'my license\n')
  assert.equal(await exists(join(licenseDirectory, '.git')), false)
})

test('init refuses a license download failure before creating the repository', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'license-failure-'))
  const result = await withSpdxFetch(
    () => new Response('unavailable', { status: 503 }),
    () =>
      withSessionServer(directory, (url) =>
        callAt(url, 'init', {
          branch: 'main',
          gitignore: true,
          license: 'MIT',
          readme: true,
          initialCommit: true,
        }),
      ),
  )
  assert.equal(result.status, 502)
  assert.equal(result.body.ok, false)
  if (!result.body.ok) assert.equal(result.body.error.code, 'license-download-failed')
  assert.equal(await exists(join(directory, '.git')), false)
  assert.equal(await exists(join(directory, '.gitignore')), false)
  assert.equal(await exists(join(directory, 'README.md')), false)
  assert.equal(await exists(join(directory, 'LICENSE')), false)
})

test('init refuses an initial commit without a Git identity before writing anything', async () => {
  const directory = await mkdtemp(join(tmpRoot, 'identity-'))
  const result = await (async () => {
    process.env.GIT_CONFIG_GLOBAL = '/dev/null'
    try {
      return await withSessionServer(directory, (url) =>
        callAt(url, 'init', { branch: 'main', readme: true, initialCommit: true }),
      )
    } finally {
      process.env.GIT_CONFIG_GLOBAL = identityConfig
    }
  })()
  assert.equal(result.status, 409)
  assert.equal(result.body.ok, false)
  if (!result.body.ok) assert.equal(result.body.error.code, 'git-identity-missing')
  assert.equal(await exists(join(directory, '.git')), false)
  assert.equal(await exists(join(directory, 'README.md')), false)
})
