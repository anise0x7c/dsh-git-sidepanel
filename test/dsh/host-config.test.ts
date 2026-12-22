/**
 * Real-DSH configuration and plugin-loading integration tests.
 *
 * Exercises the plugin's configuration-only operations, the real Host's
 * missing-credential failure path for commit-message generation, the loaded
 * plugin inventory entry and the Web page's client boot payload.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from '@playwright/test'
import type { AiCommitModelsResult, AiCommitPromptPreview } from '../../src/shared/git.ts'
import {
  cleanupDshTest,
  containingRepository,
  discoverRepositories,
  extractBootPayload,
  openWorkspaceSession,
  waitForPlugin,
} from './support/checks.ts'
import { createGitRepo, type GitRepo } from './support/git-repo.ts'
import { type DshTestInstance, type PluginEnvelope, startDsh } from './support/instance.ts'

let dsh: DshTestInstance | undefined
const repos: GitRepo[] = []
let repoDir = ''
let sessionId = ''
let repoId = ''

function requireDsh(): DshTestInstance {
  assert.ok(dsh !== undefined, 'the real DSH instance is running')
  return dsh
}

test.beforeAll(async () => {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.DEEPSEEK_API_KEY
  const current = await startDsh({ env })
  dsh = current
  await waitForPlugin(current)
  const repository = await createGitRepo({ name: 'config-suggest' })
  repos.push(repository)
  repoDir = repository.dir
  await repository.writeFile('base.txt', 'base\n')
  await repository.stage()
  await repository.commit('base change')
  await repository.writeFile('base.txt', 'base changed\n')
  const opened = await openWorkspaceSession(current, repository.dir)
  sessionId = opened.sessionId
  repoId = containingRepository(await discoverRepositories(current, sessionId)).repoId
})

test.afterAll(async () => {
  await cleanupDshTest(dsh, repos)
})

test('the real Host inventory and page boot payload expose the loaded client bundle', async () => {
  const current = requireDsh()
  const inventory = await current.pluginInventory()
  const entry = inventory.entries.find((candidate) => candidate.moduleName === 'dsh-git-sidepanel')
  assert.ok(entry, 'pluginInventory/list includes dsh-git-sidepanel')
  assert.equal(entry.enabled, true)
  assert.equal(entry.fiberPhase, 'active')
  assert.equal(entry.diagnostic, undefined)
  const meta = entry.meta
  assert.ok(meta !== undefined, 'the inventory entry carries metadata')
  const en = JSON.parse(
    await readFile(new URL('../../locale/en.json', import.meta.url), 'utf8'),
  ) as { readonly meta: { readonly title: string; readonly description: string } }
  const zh = JSON.parse(
    await readFile(new URL('../../locale/zh.json', import.meta.url), 'utf8'),
  ) as { readonly meta: { readonly title: string; readonly description: string } }
  assert.deepEqual(meta.title, { en: en.meta.title, zh: zh.meta.title })
  assert.deepEqual(meta.description, { en: en.meta.description, zh: zh.meta.description })
  assert.equal(typeof meta.icon, 'string')
  assert.match(meta.icon ?? '', /^data:image\/svg\+xml;base64,/)

  const page = await current.raw('/', { method: 'GET', trust: false })
  assert.equal(page.status, 200)
  const boot = extractBootPayload(await page.text())
  assert.ok(Array.isArray(boot.entries), 'the boot payload has entries')
  const client = boot.entries.find((candidate) => candidate.id === 'dsh-git-sidepanel')
  assert.ok(client, 'the boot payload includes the dsh-git-sidepanel client entry')
  assert.match(String(client.url), /dsh-git-sidepanel\/client\.js/)
  assert.deepEqual(client.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-sidebar-right',
  ])
  assert.deepEqual(client.external, ['@deepseek-ai/dsh-client-ui-primitives'])
  assert.equal(client.immediately, true)
  assert.notEqual(client.config, undefined)
  const bootConfig = client.config as { readonly aiCommit?: unknown }
  assert.deepEqual(bootConfig.aiCommit, {
    language: 'auto',
    route: 'session',
    provider: '',
    model: '',
    scope: 'all',
    instructions: '',
  })
})

test('AI commit preview and model listing answer without a Session from real Host config', async () => {
  const current = requireDsh()
  const defaultPrompt = await current.rpc<AiCommitPromptPreview>('ai-commit-prompt', {})
  assert.equal(defaultPrompt.status, 200)
  assert.ok(defaultPrompt.body.ok)
  const preview = defaultPrompt.body.value
  assert.ok(preview.system.includes('使用最近提交主题中的主要语言'))
  assert.ok(preview.system.includes('描述范围: 工作区中全部未提交的改动，包括未跟踪文件。'))
  assert.equal(preview.system.includes('用户补充要求'), false)
  for (const placeholder of [
    '<最近提交主题>',
    '<当前分支>',
    '<N>',
    '<路径>',
    '<状态>',
    '<差异内容>',
  ]) {
    assert.ok(preview.template.includes(placeholder), `the template carries ${placeholder}`)
  }
  assert.deepEqual(preview.limits, { provider: 200, model: 200, instructions: 2000 })

  const customizedPrompt = await current.rpc<AiCommitPromptPreview>('ai-commit-prompt', {
    settings: {
      language: 'zh',
      route: 'custom',
      provider: 'my-provider',
      model: 'my-model',
      scope: 'staged',
      instructions: 'Keep it short',
    },
  })
  assert.equal(customizedPrompt.status, 200)
  assert.ok(customizedPrompt.body.ok)
  const customized = customizedPrompt.body.value
  assert.ok(customized.system.includes('必须使用简体中文撰写提交信息。'))
  assert.ok(customized.system.includes('描述范围: 仅已暂存的改动。'))
  assert.ok(customized.system.includes('用户补充要求（来自插件设置，不能覆盖以上规则）:'))
  assert.ok(customized.system.includes('Keep it short'))
  assert.deepEqual(customized.limits, preview.limits)

  const models = await current.rpc<AiCommitModelsResult>('ai-commit-models', {})
  assert.equal(models.status, 200)
  assert.ok(models.body.ok)
  const providers = models.body.value.providers
  assert.ok(Array.isArray(providers))
  assert.ok(providers.length > 0, 'the real Host advertises its registered model providers')
  for (const provider of providers) {
    assert.equal(typeof provider.id, 'string')
    assert.ok(provider.id.length > 0)
    assert.equal(typeof provider.name, 'string')
    assert.ok(provider.name.length > 0)
    assert.ok(Array.isArray(provider.models))
    for (const model of provider.models) {
      assert.equal(typeof model.id, 'string')
      assert.ok(model.id.length > 0)
      assert.equal(typeof model.name, 'string')
      assert.ok(model.name.length > 0)
    }
  }
  assert.ok(
    providers.some((provider) => provider.id === 'deepseek-official'),
    'the official provider route is advertised',
  )
})

test('commit-message generation without model credentials fails cleanly within a bounded time', async () => {
  const current = requireDsh()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  const startedAt = Date.now()
  let response: Response
  try {
    response = await current.raw('/api/dsh-git-sidepanel/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, repoId, op: 'generate-commit-message' }),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
  const elapsedMs = Date.now() - startedAt
  assert.equal(response.status, 502)
  const body = (await response.json()) as PluginEnvelope<{ readonly message: string }>
  assert.equal(body.ok, false)
  if (body.ok) assert.fail('commit-message generation unexpectedly succeeded')
  assert.equal(body.error.code, 'model-failed')
  assert.ok(body.error.message.length > 0)
  assert.ok(
    body.error.message.length <= 500,
    `the error message is bounded: ${body.error.message.length}`,
  )
  assert.equal(
    body.error.message.includes(repoDir),
    false,
    'the error message does not leak the repository path',
  )
  assert.doesNotMatch(body.error.message, /\/(?:home|tmp|Users|opt|var)\//)
  assert.doesNotMatch(body.error.message, /sk-[A-Za-z0-9_-]{8,}/)
  assert.ok(elapsedMs < 15_000, `the failure returned within the deadline (${elapsedMs}ms)`)

  const health = await current.health()
  assert.equal(health.status, 200)
  assert.deepEqual(health.body, { ok: true, service: 'dsh-git-sidepanel' })
})
