/**
 * Host tests for one-click commit-message generation.
 *
 * Every case goes through the real loopback route, so the trust fence, the
 * JSON envelope and the Git reads run exactly as the panel calls them; only the
 * model itself is a deterministic fake, which lets the test assert the route
 * and prompt the Host builds.
 */

import assert from 'node:assert/strict'
import { execFile as execFileCallback } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'
import type {
  LlmGenerateOptions,
  LlmService,
  LlmStreamChunk,
  ModelRoute,
} from '../src/host/context.ts'
import { withSessionServer } from './support/host-server.ts'

const execFile = promisify(execFileCallback)
const SESSION_ID = 'session-1'
let tmpRoot = ''

before(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'dshgg-suggest-'))
})

after(async () => {
  await rm(tmpRoot, { recursive: true, force: true })
})

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFile('git', args, { cwd })
  return stdout
}

/**
 * Create a repository with one commit plus both a modified and an untracked
 * file, so the Host has working-tree and untracked changes to describe.
 * @returns the repository directory.
 */
async function createRepository(): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, 'repo-'))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Suggestion Test')
  await git(directory, 'config', 'user.email', 'suggest@example.test')
  await writeFile(join(directory, 'base.txt'), 'base\n')
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', 'base commit')
  await writeFile(join(directory, 'base.txt'), 'base changed\n')
  await writeFile(join(directory, 'added.txt'), 'new line\n')
  return directory
}

/**
 * Build a model service that records its options and streams one reply.
 * @param reply - text the fake streams back.
 * @param seen - list receiving every request the service receives.
 * @returns the fake model service.
 */
function streamingModel(reply: string, seen: LlmGenerateOptions[]): LlmService {
  return {
    async *stream(options): AsyncIterable<LlmStreamChunk> {
      seen.push(options)
      yield { type: 'text-delta', text: reply }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
}

/** One suggestion reply as the panel receives it. */
interface SuggestReply {
  status: number
  body: {
    ok?: boolean
    value?: { message?: string }
    error?: { code?: string }
  }
}

/**
 * Ask the Host for a commit message over the real route.
 * @param base - loopback base URL of the test server.
 * @returns the HTTP status and parsed envelope.
 */
async function suggest(base: string): Promise<SuggestReply> {
  const response = await fetch(`${base}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: SESSION_ID, op: 'generate-commit-message' }),
  })
  return { status: response.status, body: (await response.json()) as SuggestReply['body'] }
}

test('generates a message from the changes with the session model and a Chinese prompt', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const sessionSelection: ModelRoute = { provider: 'test-provider', model: 'test-model' }
  const reply = await withSessionServer(
    directory,
    async (base) => suggest(base),
    {
      llm: streamingModel('修复: 提交框支持一键生成\n\n- 复用当前会话模型\n- 默认输出中文', seen),
      sessionSelection,
      defaultSelection: { provider: 'test-provider', model: 'fallback-model' },
    },
  )

  assert.equal(reply.status, 200)
  assert.equal(
    reply.body.value?.message,
    '修复: 提交框支持一键生成\n\n- 复用当前会话模型\n- 默认输出中文',
  )
  assert.equal(seen.length, 1)
  const request = seen[0]
  assert.ok(request)
  assert.equal(request.provider, sessionSelection.provider)
  assert.equal(request.model, sessionSelection.model)
  assert.match(request.system ?? '', /简体中文/)
  const text = request.messages[0]?.content[0]?.text ?? ''
  assert.match(text, /base\.txt/)
  assert.match(text, /added\.txt/)
})

test('falls back to the profile default route when the session projects none', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(
    directory,
    async (base) => suggest(base),
    {
      llm: streamingModel('修复: 回退到默认模型', seen),
      defaultSelection: { provider: 'test-provider', model: 'fallback-model' },
    },
  )

  assert.equal(reply.status, 200)
  assert.equal(seen[0]?.model, 'fallback-model')
})

test('reports an unavailable model instead of failing the route', async () => {
  const directory = await createRepository()
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    defaultSelection: { provider: 'test-provider', model: 'test-model' },
  })

  assert.equal(reply.status, 503)
  assert.equal(reply.body.error?.code, 'model-unavailable')
})

test('refuses to describe a clean workspace', async () => {
  const directory = await createRepository()
  await git(directory, 'checkout', '--', 'base.txt')
  await rm(join(directory, 'added.txt'))
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(
    directory,
    async (base) => suggest(base),
    { llm: streamingModel('不会用到', seen), defaultSelection: { provider: 'p', model: 'm' } },
  )

  assert.equal(reply.status, 409)
  assert.equal(reply.body.error?.code, 'nothing-to-commit')
  assert.equal(seen.length, 0)
})
