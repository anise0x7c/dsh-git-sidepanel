/**
 * Unit tests for the browser's defensive failure-text display.
 *
 * Mapped failures keep localized copy; unmapped messages are bounded and
 * redacted consistently with the Host sanitizer.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { MAX_FAILURE_TEXT, sanitizeFailureText } from '../../src/client/git/failure-text.ts'
import { errorText } from '../../src/client/git/format.ts'
import type { LocaleBinder } from '../../src/client/types/dsh.ts'
import { sanitizeFailureText as hostSanitizeFailureText } from '../../src/host/failure-text.ts'

const t: LocaleBinder = (key) => `T(${key})`

describe('client errorText redaction', () => {
  test('keeps localized text for mapped codes regardless of message contents', () => {
    assert.equal(
      errorText(t, {
        code: 'workspace-not-found',
        message: 'The working directory "/home/secret/project" does not exist.',
      }),
      'T(error.workspaceNotFound)',
    )
    assert.equal(
      errorText(t, { code: 'git-unavailable', message: 'raw' }),
      'T(gitUnavailable.desc)',
    )
    assert.equal(errorText(t, { code: 'git-output-limit' }), 'T(gitOutputLimit.desc)')
  })

  test('redacts credentials, query tokens and absolute paths in unmapped messages', () => {
    const text = errorText(t, {
      code: 'internal',
      message:
        "unable to access 'https://alice:super-secret@example.test/repo.git?token=top-secret&keep=1' at '/home/alice/project/file.txt' or C:\\Users\\alice\\project\\file.txt; keep src/app.ts",
    })
    assert.doesNotMatch(text, /alice|super-secret|top-secret|token=|\/home|C:\\Users/)
    assert.match(text, /https:\/\/\*\*\*@example\.test\/repo\.git\?keep=1/)
    assert.match(text, /<path>/)
    assert.match(text, /src\/app\.ts/)
  })

  test('bounds long or multi-line unmapped messages', () => {
    const text = errorText(t, {
      code: 'internal',
      message: ['first', 'second', 'third', 'fourth', 'fifth', 'x'.repeat(5000)].join('\n'),
    })
    assert.ok(Array.from(text).length <= MAX_FAILURE_TEXT)
    assert.ok(text.split('\n').length <= 5)
    assert.match(text, /^first\nsecond\nthird\nfourth\n…/)
  })

  test('matches the Host sanitizer for representative messages', () => {
    const cases = [
      "fatal: unable to access 'https://alice:pass@example.test/repo.git?token=abc'",
      "ENOENT: no such file or directory, open '/home/alice/project/file.txt'",
      "open 'C:\\Users\\alice\\project\\file.txt'",
      'src/app.ts remains relative and visible',
      ['one', 'two', 'three', 'four', 'five', 'six'].join('\n'),
    ]
    for (const input of cases) {
      assert.equal(sanitizeFailureText(input), hostSanitizeFailureText(input), input)
      assert.equal(errorText(t, { message: input }), sanitizeFailureText(input), input)
    }
  })

  test('falls back to the unknown text for empty or missing messages', () => {
    assert.equal(errorText(t, { message: '' }), 'T(error.unknown)')
    assert.equal(errorText(t, { message: '   ' }), 'T(error.unknown)')
    assert.equal(errorText(t, null), 'T(error.unknown)')
  })
})
