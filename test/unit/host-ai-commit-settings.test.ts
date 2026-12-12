/**
 * Direct unit tests for the Host half's AI commit settings rules.
 *
 * These import `src/host/ai-commit-settings.ts` and `src/host/config.ts`
 * without a Host context, a Git process or a build: the schema is the one DSH
 * validates the loader row with, and the reader is what turns whatever `apply`
 * received into the settings one generation runs with.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { AI_COMMIT_MODELS_TIMEOUT_MS, listAiCommitModels } from '../../src/host/ai-commit-models.ts'
import {
  AI_COMMIT_DEFAULTS,
  AI_COMMIT_LIMITS,
  normalizeAiCommitSettings,
  readAiCommitSettings,
} from '../../src/host/ai-commit-settings.ts'
import type { PluginConfig } from '../../src/host/config.ts'
import { Config } from '../../src/host/config.ts'
import type { HostContext, LlmService } from '../../src/host/context.ts'

/** A live reference whose value the test can change. */
function reference(value: unknown): PluginConfig {
  return { aiCommit: { get: () => value } }
}

/**
 * Validate one untrusted row configuration.
 * @param value - raw `config` of the loader row.
 * @returns the resolved configuration.
 */
function parse(value: unknown): ReturnType<typeof Config> {
  return Config(value as Parameters<typeof Config>[0])
}

describe('the configuration schema', () => {
  test('is the schemastery schema DSH validates a loader row with', () => {
    assert.equal(Config['~standard'].vendor, 'schemastery')
    assert.equal(typeof Config['~standard'].validate, 'function')
  })

  test('resolves an absent section to the documented defaults', () => {
    const resolved = parse({}).aiCommit.get()
    assert.deepEqual(resolved, AI_COMMIT_DEFAULTS)
    assert.deepEqual(AI_COMMIT_DEFAULTS, {
      language: 'auto',
      route: 'session',
      provider: '',
      model: '',
      scope: 'all',
      instructions: '',
    })
  })

  test('keeps saved values and fills the fields a row leaves out', () => {
    const resolved = parse({
      aiCommit: { language: 'zh', route: 'custom', provider: 'p', model: 'm', scope: 'staged' },
    }).aiCommit.get()
    assert.deepEqual(resolved, {
      language: 'zh',
      route: 'custom',
      provider: 'p',
      model: 'm',
      scope: 'staged',
      instructions: '',
    })
  })

  test('refuses a member outside an enumeration and a value over its limit', () => {
    assert.throws(() => parse({ aiCommit: { language: 'fr' } }), /expected "auto" \| "zh" \| "en"/)
    assert.throws(() => parse({ aiCommit: { route: 'nearest' } }), /expected/)
    assert.throws(() => parse({ aiCommit: { scope: 'index' } }), /expected/)
    assert.throws(
      () => parse({ aiCommit: { instructions: 'x'.repeat(AI_COMMIT_LIMITS.instructions + 1) } }),
      /expected string length <= 2000/,
    )
    assert.throws(
      () => parse({ aiCommit: { provider: 'x'.repeat(AI_COMMIT_LIMITS.provider + 1) } }),
      /expected string length <= 200/,
    )
  })

  test('reads every field through the live reference, including after a change', () => {
    let value: unknown = { language: 'zh' }
    const config: PluginConfig = { aiCommit: { get: () => value } }
    assert.equal(readAiCommitSettings(config).language, 'zh')
    value = { scope: 'staged' }
    const next = readAiCommitSettings(config)
    assert.equal(next.language, 'auto')
    assert.equal(next.scope, 'staged')
  })

  test('resolves the browser half’s view and order section to its defaults', () => {
    assert.deepEqual(parse({}).changes.get(), { view: 'list', sort: 'path' })
    assert.deepEqual(parse({ changes: { view: 'tree', sort: 'status' } }).changes.get(), {
      view: 'tree',
      sort: 'status',
    })
    assert.throws(() => parse({ changes: { view: 'grid' } }), /expected/)
    assert.throws(() => parse({ changes: { sort: 'size' } }), /expected/)
  })
})

describe('normalizeAiCommitSettings', () => {
  test('falls back to the defaults for anything that is not settings', () => {
    for (const value of [undefined, null, 'zh', 42, [], true]) {
      assert.deepEqual(normalizeAiCommitSettings(value), AI_COMMIT_DEFAULTS)
    }
  })

  test('replaces an unknown member and a non-string text with its default', () => {
    assert.deepEqual(
      normalizeAiCommitSettings({
        language: 'fr',
        route: 7,
        provider: null,
        model: { id: 'm' },
        scope: 'index',
        instructions: false,
      }),
      AI_COMMIT_DEFAULTS,
    )
  })

  test('trims text and cuts it to the schema limit', () => {
    const normalized = normalizeAiCommitSettings({
      provider: '  p  ',
      model: `  ${'m'.repeat(AI_COMMIT_LIMITS.model + 10)}  `,
      instructions: `  ${'字'.repeat(AI_COMMIT_LIMITS.instructions + 5)}  `,
    })
    assert.equal(normalized.provider, 'p')
    assert.equal(Array.from(normalized.model).length, AI_COMMIT_LIMITS.model)
    assert.equal(Array.from(normalized.instructions).length, AI_COMMIT_LIMITS.instructions)
    assert.ok(normalized.instructions.startsWith('字'))
  })

  test('keeps a value that is exactly at its limit', () => {
    const instructions = '字'.repeat(AI_COMMIT_LIMITS.instructions)
    assert.equal(normalizeAiCommitSettings({ instructions }).instructions, instructions)
  })
})

describe('readAiCommitSettings', () => {
  test('reads a plain section from a Host without live references', () => {
    assert.deepEqual(readAiCommitSettings({ aiCommit: { language: 'en', scope: 'staged' } }), {
      ...AI_COMMIT_DEFAULTS,
      language: 'en',
      scope: 'staged',
    })
  })

  test('uses the defaults without a configuration or with an unusable reference', () => {
    assert.deepEqual(readAiCommitSettings(undefined), AI_COMMIT_DEFAULTS)
    assert.deepEqual(readAiCommitSettings({}), AI_COMMIT_DEFAULTS)
    assert.deepEqual(readAiCommitSettings(reference(undefined)), AI_COMMIT_DEFAULTS)
    assert.deepEqual(
      readAiCommitSettings({ aiCommit: { get: 'not a function' } } as unknown as PluginConfig),
      AI_COMMIT_DEFAULTS,
    )
  })
})

/** A Host context whose model service is the given double. */
function contextWith(llm: LlmService | undefined): HostContext {
  return { get: (name: string) => (name === 'llm' ? llm : undefined) } as unknown as HostContext
}

/** A model service that never streams; only its listings are used here. */
function listingService(lists: Record<string, () => Promise<readonly unknown[]>>): LlmService {
  // The doubles answer with untrusted entries on purpose, so the listing
  // result is not the service's own model type.
  return {
    // biome-ignore lint/correctness/useYield: the double is never streamed from.
    async *stream() {
      return
    },
    listProviders: () => Object.keys(lists).map((id) => ({ id, name: id.toUpperCase() })),
    listModels: (provider: string) => lists[provider]?.() ?? Promise.resolve([]),
  } as unknown as LlmService
}

describe('listAiCommitModels', () => {
  test('answers with no provider when the service cannot list them', async () => {
    assert.deepEqual(await listAiCommitModels(contextWith(undefined)), { providers: [] })
    assert.deepEqual(await listAiCommitModels(contextWith({} as LlmService)), { providers: [] })
  })

  test('keeps the advertised fields and drops entries without an id', async () => {
    const llm = listingService({
      'test-provider': async () => [
        { id: 'fast', name: 'Fast' },
        { id: 'smart' },
        { name: 'no id' },
        null,
      ],
      empty: async () => [],
    })
    assert.deepEqual((await listAiCommitModels(contextWith(llm))).providers, [
      {
        id: 'test-provider',
        name: 'TEST-PROVIDER',
        models: [
          { id: 'fast', name: 'Fast' },
          { id: 'smart', name: 'smart' },
        ],
      },
      { id: 'empty', name: 'EMPTY', models: [] },
    ])
  })

  test('a provider that fails or throws keeps its place with no model', async () => {
    const llm = listingService({
      rejected: () => Promise.reject(new Error('the adapter is offline')),
      thrown: () => {
        throw new Error('the adapter refuses the call')
      },
    })
    assert.deepEqual((await listAiCommitModels(contextWith(llm))).providers, [
      { id: 'rejected', name: 'REJECTED', models: [] },
      { id: 'thrown', name: 'THROWN', models: [] },
    ])
  })

  test('a provider that never answers does not hold the list open', async () => {
    const llm = listingService({
      'test-provider': async () => [{ id: 'fast', name: 'Fast' }],
      hanging: () => new Promise<readonly unknown[]>(() => {}),
    })
    const startedAt = Date.now()
    const result = await listAiCommitModels(contextWith(llm), 50)
    assert.ok(Date.now() - startedAt < AI_COMMIT_MODELS_TIMEOUT_MS)
    assert.deepEqual(result.providers, [
      { id: 'test-provider', name: 'TEST-PROVIDER', models: [{ id: 'fast', name: 'Fast' }] },
      { id: 'hanging', name: 'HANGING', models: [] },
    ])
  })

  test('bounds how many providers and models one answer carries', async () => {
    const lists: Record<string, () => Promise<readonly unknown[]>> = {}
    for (let index = 0; index < 60; index += 1) {
      lists[`provider-${index}`] = async () =>
        Array.from({ length: 250 }, (_value, model) => ({ id: `model-${model}` }))
    }
    const { providers } = await listAiCommitModels(contextWith(listingService(lists)))
    assert.equal(providers.length, 50)
    assert.equal(providers[0]?.models.length, 200)
  })
})
