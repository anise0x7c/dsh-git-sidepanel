/**
 * Direct unit tests for the browser half's AI commit settings rules.
 *
 * These import `src/client/settings/ai-commit-settings.ts` without React, a
 * DOM or a build: the module turns a mirror value into complete settings and
 * describes the edits a save or a reset sends to the Host.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  AI_COMMIT_DEFAULTS,
  AI_COMMIT_FALLBACK_LIMITS,
  invalidReason,
  resetOperations,
  sameSettings,
  saveOperations,
  settingsOf,
  storedLength,
} from '../../src/client/settings/ai-commit-settings.ts'
import type { AiCommitSettings } from '../../src/shared/git.ts'

/** Complete settings with the defaults every other field keeps. */
function settings(overrides: Partial<AiCommitSettings> = {}): AiCommitSettings {
  return { ...AI_COMMIT_DEFAULTS, ...overrides }
}

describe('settingsOf', () => {
  test('reads the section from a mirror value and fills what it omits', () => {
    assert.deepEqual(settingsOf({ aiCommit: { language: 'zh', instructions: ' short ' } }), {
      ...AI_COMMIT_DEFAULTS,
      language: 'zh',
      instructions: 'short',
    })
  })

  test('falls back to the defaults for a value of another shape', () => {
    for (const value of [
      undefined,
      null,
      'aiCommit',
      42,
      {},
      { aiCommit: null },
      { aiCommit: 7 },
    ]) {
      assert.deepEqual(settingsOf(value), AI_COMMIT_DEFAULTS)
    }
  })

  test('replaces an unknown member and a non-string text with its default', () => {
    assert.deepEqual(
      settingsOf({
        aiCommit: { language: 'fr', route: 'nearest', scope: 3, provider: 1, model: null },
      }),
      AI_COMMIT_DEFAULTS,
    )
  })
})

describe('sameSettings', () => {
  test('compares trimmed text and every other field', () => {
    assert.equal(sameSettings(settings(), settings({ instructions: '  ' })), true)
    assert.equal(sameSettings(settings({ provider: ' p ' }), settings({ provider: 'p' })), true)
    assert.equal(sameSettings(settings(), settings({ language: 'zh' })), false)
    assert.equal(sameSettings(settings(), settings({ route: 'default' })), false)
    assert.equal(sameSettings(settings(), settings({ model: 'm' })), false)
    assert.equal(sameSettings(settings(), settings({ scope: 'staged' })), false)
    assert.equal(sameSettings(settings(), settings({ instructions: 'x' })), false)
  })
})

describe('saveOperations', () => {
  test('writes one operation per changed field, in field order', () => {
    assert.deepEqual(
      saveOperations(
        settings(),
        settings({ scope: 'staged', language: 'zh', model: 'm', provider: 'p', route: 'custom' }),
      ),
      [
        { op: 'set', path: ['aiCommit', 'language'], value: 'zh' },
        { op: 'set', path: ['aiCommit', 'route'], value: 'custom' },
        { op: 'set', path: ['aiCommit', 'provider'], value: 'p' },
        { op: 'set', path: ['aiCommit', 'model'], value: 'm' },
        { op: 'set', path: ['aiCommit', 'scope'], value: 'staged' },
      ],
    )
  })

  test('writes nothing for an unchanged draft', () => {
    assert.deepEqual(saveOperations(settings({ language: 'zh' }), settings({ language: 'zh' })), [])
  })

  test('writes trimmed text', () => {
    assert.deepEqual(saveOperations(settings(), settings({ instructions: '  keep it short  ' })), [
      { op: 'set', path: ['aiCommit', 'instructions'], value: 'keep it short' },
    ])
  })
})

describe('resetOperations', () => {
  test('drops the whole section so every field inherits again', () => {
    assert.deepEqual(resetOperations(), [{ op: 'unset', path: ['aiCommit'] }])
  })
})

describe('invalidReason', () => {
  test('accepts a complete draft', () => {
    assert.equal(invalidReason(settings(), AI_COMMIT_FALLBACK_LIMITS), null)
    assert.equal(
      invalidReason(
        settings({ route: 'custom', provider: 'p', model: 'm' }),
        AI_COMMIT_FALLBACK_LIMITS,
      ),
      null,
    )
  })

  test('names the id a custom route is missing', () => {
    assert.deepEqual(invalidReason(settings({ route: 'custom' }), AI_COMMIT_FALLBACK_LIMITS), {
      field: 'provider',
      reason: 'missing',
    })
    assert.equal(
      invalidReason(settings({ route: 'custom', provider: ' p ' }), AI_COMMIT_FALLBACK_LIMITS)
        ?.field,
      'model',
    )
    assert.equal(
      invalidReason(settings({ route: 'custom', model: 'm' }), AI_COMMIT_FALLBACK_LIMITS)?.field,
      'provider',
    )
    // Ids the other routes never use are still checked for their length.
    assert.equal(invalidReason(settings({ provider: '' }), AI_COMMIT_FALLBACK_LIMITS), null)
  })

  test('refuses text over the limit the Host reported, naming the field', () => {
    const limits = { provider: 3, model: 3, instructions: 4 }
    assert.deepEqual(invalidReason(settings({ provider: 'abcd' }), limits), {
      field: 'provider',
      reason: 'long',
    })
    assert.deepEqual(invalidReason(settings({ model: 'abcd' }), limits), {
      field: 'model',
      reason: 'long',
    })
    assert.deepEqual(invalidReason(settings({ instructions: 'abcde' }), limits), {
      field: 'instructions',
      reason: 'long',
    })
    assert.equal(invalidReason(settings({ instructions: 'abcd' }), limits), null)
    // The limit counts characters, not code units.
    assert.equal(invalidReason(settings({ instructions: '字字字字' }), limits), null)
    // Surrounding whitespace is not stored, so it does not count either.
    assert.equal(invalidReason(settings({ instructions: ' abcd ' }), limits), null)
  })
})

describe('storedLength', () => {
  test('counts the trimmed text’s characters', () => {
    assert.equal(storedLength(''), 0)
    assert.equal(storedLength('  '), 0)
    assert.equal(storedLength(' abc '), 3)
    assert.equal(storedLength('字字字字'), 4)
    // An astral character is one character, not two code units.
    assert.equal(storedLength('😀'), 1)
  })
})
