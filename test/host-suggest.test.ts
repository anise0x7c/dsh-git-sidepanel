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
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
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
import { isSensitiveChangePath } from '../src/host/suggest.ts'
import type { OutputChannel, OutputResult } from '../src/shared/git.ts'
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
 * @param subject - message of the repository's one commit.
 * @returns the repository directory.
 */
async function createRepository(subject = 'base commit'): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, 'repo-'))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Suggestion Test')
  await git(directory, 'config', 'user.email', 'suggest@example.test')
  await writeFile(join(directory, 'base.txt'), 'base\n')
  await git(directory, 'add', '-A')
  await git(directory, 'commit', '-q', '-m', subject)
  await writeFile(join(directory, 'base.txt'), 'base changed\n')
  await writeFile(join(directory, 'added.txt'), 'new line\n')
  return directory
}

/**
 * Create a repository with no commits but an untracked file to describe.
 * @returns the repository directory.
 */
async function createUnbornRepository(): Promise<string> {
  const directory = await mkdtemp(join(tmpRoot, 'unborn-'))
  await git(directory, 'init', '-q', '-b', 'main')
  await git(directory, 'config', 'user.name', 'Suggestion Test')
  await git(directory, 'config', 'user.email', 'suggest@example.test')
  await writeFile(join(directory, 'first.txt'), 'first line\n')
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

/**
 * Build a model service that streams a reply and finishes for another reason.
 * @param kind - finish reason kind the fake reports.
 * @param seen - list receiving every request the service receives.
 * @returns the fake model service.
 */
function finishingModel(kind: string, seen: LlmGenerateOptions[]): LlmService {
  return {
    async *stream(options): AsyncIterable<LlmStreamChunk> {
      seen.push(options)
      yield { type: 'text-delta', text: '修复: 生成中的提交信息' }
      yield { type: 'finish', reason: { kind } }
    },
  }
}

/**
 * Build a model service that aborts the Host's own deadline signal and then
 * reports the abort as a finish reason, the way the real runtime normalizes it.
 *
 * A signal cannot abort itself, so the test records the controller the Host
 * creates and the fake aborts the one whose signal it received.
 * @param seen - list receiving every request the service receives.
 * @param controllers - controllers recorded while the request was served.
 * @returns the fake model service.
 */
function abortingModel(seen: LlmGenerateOptions[], controllers: AbortController[]): LlmService {
  return {
    async *stream(options): AsyncIterable<LlmStreamChunk> {
      seen.push(options)
      controllers.find((controller) => controller.signal === options.signal)?.abort()
      yield { type: 'finish', reason: { kind: 'aborted' } }
    },
  }
}

/**
 * Record every `AbortController` created while running an operation.
 *
 * The Host keeps its deadline controller private, so the test substitutes the
 * global constructor for the duration of one request and restores it after.
 * This is not a fake timer: the real deadline stays armed and the fake model
 * only exercises the runtime's aborted-finish path.
 * @param operation - receives the recorded controllers.
 * @returns the operation result.
 */
async function withRecordedControllers<T>(
  operation: (controllers: AbortController[]) => Promise<T>,
): Promise<T> {
  const controllers: AbortController[] = []
  const RealAbortController = globalThis.AbortController
  globalThis.AbortController = class extends RealAbortController {
    constructor() {
      super()
      controllers.push(this)
    }
  }
  try {
    return await operation(controllers)
  } finally {
    globalThis.AbortController = RealAbortController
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

/**
 * Read one output channel over the real route.
 * @param base - loopback base URL of the test server.
 * @param channel - channel to read.
 * @returns the parsed output value.
 */
async function readChannel(base: string, channel: OutputChannel): Promise<OutputResult> {
  const response = await fetch(`${base}/api/dsh-git-sidepanel/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-git-sidepanel': '1' },
    body: JSON.stringify({ sessionId: SESSION_ID, op: 'output', channel }),
  })
  assert.equal(response.status, 200)
  const body = (await response.json()) as { ok?: boolean; value?: OutputResult }
  assert.equal(body.ok, true)
  const value = body.value
  assert.ok(value, 'the output route returned a value')
  return value
}

test('generates a message from the changes with the session model and the history language', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const sessionSelection: ModelRoute = { provider: 'test-provider', model: 'test-model' }
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('feat: generate a commit message\n\n- reuse the session model', seen),
    sessionSelection,
    defaultSelection: { provider: 'test-provider', model: 'fallback-model' },
  })

  assert.equal(reply.status, 200)
  assert.equal(
    reply.body.value?.message,
    'feat: generate a commit message\n\n- reuse the session model',
  )
  assert.equal(seen.length, 1)
  const request = seen[0]
  assert.ok(request)
  assert.equal(request.provider, sessionSelection.provider)
  assert.equal(request.model, sessionSelection.model)
  assert.match(request.system ?? '', /最近提交主题中的主要语言/)
  assert.match(request.system ?? '', /没有最近提交主题时，使用英文/)
  assert.doesNotMatch(request.system ?? '', /必须使用简体中文/)
  const text = request.messages[0]?.content[0]?.text ?? ''
  assert.match(text, /最近提交主题/)
  assert.match(text, /base commit/)
  assert.match(text, /base\.txt/)
  assert.match(text, /added\.txt/)
  assert.doesNotMatch(text, /已跳过/)
})

test('records the generation in the AI commit log without carrying prompt text', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const outcome = await withSessionServer(
    directory,
    async (base) => {
      const reply = await suggest(base)
      return {
        reply,
        commit: await readChannel(base, 'commit'),
        git: await readChannel(base, 'git'),
      }
    },
    {
      llm: streamingModel('feat: generate a commit message', seen),
      defaultSelection: { provider: 'test-provider', model: 'test-model' },
    },
  )

  assert.equal(outcome.reply.status, 200)
  const messages = outcome.commit.entries.map((entry) => entry.message)
  assert.match(messages[0] ?? '', /Commit message generation requested/)
  assert.ok(messages.some((message) => message.includes('Model route: test-provider/test-model')))
  assert.ok(messages.some((message) => message.includes('Prompt: 2 file excerpt(s)')))
  assert.ok(messages.some((message) => message.includes('First text after')))
  assert.match(messages.at(-1) ?? '', /Commit message generated/)
  assert.ok(
    outcome.commit.entries.every((entry) => entry.scope === 'suggest'),
    'every row comes from the generation scope',
  )
  const joined = messages.join('\n')
  assert.doesNotMatch(joined, /base changed/, 'the diff is not copied into the log')
  assert.doesNotMatch(joined, /new line/, 'the added lines are not copied into the log')
  assert.doesNotMatch(joined, /feat: generate a commit message/, 'the answer is not logged')
  assert.ok(
    outcome.git.entries.every((entry) => entry.scope !== 'suggest'),
    'the Git channel keeps the generation rows out',
  )
  assert.ok(
    outcome.git.entries.some((entry) => entry.scope === 'git'),
    'the generation still used the Git channel for its reads',
  )
})

test('records a failed generation in the AI commit log', async () => {
  const directory = await createRepository()
  const outcome = await withSessionServer(
    directory,
    async (base) => {
      const reply = await suggest(base)
      return { reply, log: await readChannel(base, 'commit') }
    },
    { defaultSelection: { provider: 'test-provider', model: 'test-model' } },
  )

  assert.equal(outcome.reply.status, 503)
  const messages = outcome.log.entries.map((entry) => entry.message)
  assert.match(messages[0] ?? '', /Commit message generation requested/)
  assert.match(messages.at(-1) ?? '', /Generation failed \[model-unavailable\]/)
  const failure = outcome.log.entries.at(-1)
  assert.equal(failure?.level, 'error')
})

test('carries the recent commit subjects into the prompt', async () => {
  const directory = await createRepository('修复: 处理空输入')
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('修复: 处理空输入', seen),
    defaultSelection: { provider: 'test-provider', model: 'test-model' },
  })

  assert.equal(reply.status, 200)
  const text = seen[0]?.messages[0]?.content[0]?.text ?? ''
  assert.match(text, /<<<提交主题开始>>>/)
  assert.match(text, /修复: 处理空输入/)
  assert.match(text, /<<<提交主题结束>>>/)
})

test('defaults to English when the repository has no commit history', async () => {
  const directory = await createUnbornRepository()
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('feat: add the first file', seen),
    defaultSelection: { provider: 'test-provider', model: 'test-model' },
  })

  assert.equal(reply.status, 200)
  const request = seen[0]
  assert.ok(request)
  assert.match(request.system ?? '', /没有最近提交主题时，使用英文/)
  const text = request.messages[0]?.content[0]?.text ?? ''
  assert.doesNotMatch(text, /提交主题开始/)
  assert.match(text, /first\.txt/)
})

test('falls back to the profile default route when the session projects none', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('修复: 回退到默认模型', seen),
    defaultSelection: { provider: 'test-provider', model: 'fallback-model' },
  })

  assert.equal(reply.status, 200)
  assert.equal(seen[0]?.model, 'fallback-model')
})

test('records both broken model routes before reporting the model unavailable', async () => {
  const directory = await createRepository()
  const outcome = await withSessionServer(
    directory,
    async (base) => {
      const reply = await suggest(base)
      return { reply, commit: await readChannel(base, 'commit') }
    },
    {
      llm: streamingModel('unused', []),
      sessionSelectionError: new Error('projection store offline'),
      defaultSelectionError: new Error('profile store offline'),
    },
  )

  assert.equal(outcome.reply.status, 503)
  assert.equal(outcome.reply.body.error?.code, 'model-unavailable')
  const messages = outcome.commit.entries.map((entry) => entry.message)
  assert.ok(
    messages.some((message) =>
      message.startsWith(
        'Route: the Session model selection could not be read (unexpected): projection store offline',
      ),
    ),
    'the Session projection failure is recorded',
  )
  assert.ok(
    messages.some((message) =>
      message.startsWith(
        'Route: the configured default model could not be read (unexpected): profile store offline',
      ),
    ),
    'the default-route failure is recorded',
  )
  assert.ok(
    outcome.commit.entries.every((entry) => entry.scope === 'suggest'),
    'the route rows stay in the generation scope',
  )
})

test('records how many files the prompt could not read', async () => {
  const directory = await createRepository()
  await symlink('/nonexistent-suggestion-target', join(directory, 'linked.txt'))
  const seen: LlmGenerateOptions[] = []
  const outcome = await withSessionServer(
    directory,
    async (base) => {
      const reply = await suggest(base)
      return { reply, commit: await readChannel(base, 'commit') }
    },
    {
      llm: streamingModel('feat: describe the change', seen),
      defaultSelection: { provider: 'test-provider', model: 'test-model' },
    },
  )

  assert.equal(outcome.reply.status, 200)
  const prompt = outcome.commit.entries.find((entry) => entry.message.startsWith('Prompt:'))
  assert.ok(prompt, 'the prompt is recorded')
  assert.match(prompt.message, /unreadable files: 1/)
  const text = seen[0]?.messages[0]?.content[0]?.text ?? ''
  assert.doesNotMatch(text, /linked\.txt/, 'an unreadable path stays out of the prompt')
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
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('不会用到', seen),
    defaultSelection: { provider: 'p', model: 'm' },
  })

  assert.equal(reply.status, 409)
  assert.equal(reply.body.error?.code, 'nothing-to-commit')
  assert.equal(seen.length, 0)
})

test('fails the suggestion when the model stops at its token limit', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: finishingModel('max-tokens', seen),
    defaultSelection: { provider: 'p', model: 'm' },
  })

  assert.equal(reply.status, 502)
  assert.equal(reply.body.error?.code, 'model-failed')
})

test('reports an aborted stream on its own deadline as a timeout', async () => {
  const directory = await createRepository()
  const seen: LlmGenerateOptions[] = []
  const reply = await withRecordedControllers((controllers) =>
    withSessionServer(directory, async (base) => suggest(base), {
      llm: abortingModel(seen, controllers),
      defaultSelection: { provider: 'p', model: 'm' },
    }),
  )

  assert.equal(reply.status, 504)
  assert.equal(reply.body.error?.code, 'model-timeout')
  assert.equal(seen[0]?.signal?.aborted, true)
})

test('keeps credential files out of the prompt and mentions the skipped count', async () => {
  const directory = await createRepository()
  await writeFile(join(directory, '.env'), 'OPENAI_API_KEY=sk-live-not-for-prompts\n')
  await writeFile(join(directory, 'id_rsa'), '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n')
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('修复: 只描述普通文件', seen),
    defaultSelection: { provider: 'p', model: 'm' },
  })

  assert.equal(reply.status, 200)
  const text = seen[0]?.messages[0]?.content[0]?.text ?? ''
  assert.doesNotMatch(text, /sk-live-not-for-prompts/)
  assert.doesNotMatch(text, /BEGIN OPENSSH PRIVATE KEY/)
  assert.doesNotMatch(text, /id_rsa/)
  assert.doesNotMatch(text, /\.env/)
  assert.match(text, /已跳过 2 个疑似凭据文件/)
  assert.match(text, /base\.txt/)
  assert.match(text, /added\.txt/)
})

test('reports no readable changes when only credential files changed', async () => {
  const directory = await createRepository()
  await git(directory, 'checkout', '--', 'base.txt')
  await rm(join(directory, 'added.txt'))
  await writeFile(join(directory, '.env'), 'TOKEN=secret\n')
  const seen: LlmGenerateOptions[] = []
  const reply = await withSessionServer(directory, async (base) => suggest(base), {
    llm: streamingModel('不会用到', seen),
    defaultSelection: { provider: 'p', model: 'm' },
  })

  assert.equal(reply.status, 409)
  assert.equal(reply.body.error?.code, 'no-readable-changes')
  assert.equal(seen.length, 0)
})

test('recognizes credential paths and leaves public files readable', () => {
  const sensitive = [
    '.env',
    '.env.local',
    '.env.production',
    'config/.env.staging',
    'docs/.env',
    'server.pem',
    'certs/tls.key',
    'store.p12',
    'store.pfx',
    'app.keystore',
    'app.jks',
    'vault.kdbx',
    'key.ppk',
    'id_rsa',
    'id_dsa',
    'id_ecdsa',
    'id_ed25519',
    'deploy/keys/id_ed25519',
    'aws-credentials.json',
    'credentials.yml',
    '.npmrc',
    '.netrc',
    '.pypirc',
    '.git-credentials',
    'secrets.yaml',
    'secrets',
    'CASE.PEM',
  ]
  for (const path of sensitive) {
    assert.equal(isSensitiveChangePath(path), true, path)
  }

  const readable = [
    'id_rsa.pub',
    'deploy/keys/id_ed25519.pub',
    'src/env.ts',
    'docs/environment.md',
    'README.md',
    'secret.txt',
    '',
  ]
  for (const path of readable) {
    assert.equal(isSensitiveChangePath(path), false, path)
  }
})
