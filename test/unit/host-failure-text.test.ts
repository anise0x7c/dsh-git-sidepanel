/**
 * Unit tests for bounded, redacted Host failure text.
 *
 * These are pure checks over the shared sanitizer, the error normalization
 * wrapper and the output-channel clipping helper.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { GitGraphError, normalizeFailure } from '../../src/host/errors.ts'
import {
  MAX_FAILURE_TEXT,
  redactSensitiveText,
  sanitizeFailureText,
} from '../../src/host/failure-text.ts'
import { clipFailureText } from '../../src/host/output.ts'

describe('redactSensitiveText', () => {
  test('replaces URL userinfo and drops credential-like query parameters', () => {
    const cases: Array<[string, string]> = [
      [
        'https://alice:super-secret@example.test/team/repo.git?token=top-secret&keep=1',
        'https://***@example.test/team/repo.git?keep=1',
      ],
      [
        'https://token-only@example.test/repo.git?access_token=abc&api_key=def',
        'https://***@example.test/repo.git',
      ],
      [
        'https://example.test/repo.git?keep=1&X-Amz-Signature=sig&X-Amz-Credential=cred',
        'https://example.test/repo.git?keep=1',
      ],
      [
        'https://example.test/repo.git?to%6Ben=encoded&keep=1',
        'https://example.test/repo.git?keep=1',
      ],
      ['ssh://git@example.test/repo.git', 'ssh://***@example.test/repo.git'],
      ['git:secret@example.test:team/repo.git?token=scp-secret', '***@example.test:team/repo.git'],
    ]
    for (const [input, expected] of cases) {
      assert.equal(sanitizeFailureText(input), expected, input)
    }
  })

  test('keeps non-sensitive queries and fragments while hiding file paths', () => {
    assert.equal(
      sanitizeFailureText(
        "fatal: unable to access 'https://example.test/repo.git?branch=main#readme': 404",
      ),
      "fatal: unable to access 'https://example.test/repo.git?branch=main#readme': 404",
    )
    assert.equal(
      sanitizeFailureText('could not read file:///home/alice/team/repo.git'),
      'could not read file://<path>',
    )
  })

  test('keeps relative filenames and redacts POSIX and Windows absolute paths', () => {
    const text = [
      "fatal: '/home/alice/project/src/app.ts' and src/app.ts",
      'C:\\Users\\alice\\project\\src\\app.ts and ./src/app.ts and ../old.ts',
      'open "/users/alice/project/file.txt" and `D:/work/repo/file.txt`',
    ].join('\n')
    assert.equal(
      sanitizeFailureText(text),
      [
        "fatal: '<path>' and src/app.ts",
        '<path> and ./src/app.ts and ../old.ts',
        'open "<path>" and `<path>`',
      ].join('\n'),
    )
  })

  test('renders known repository paths relative and keeps outside paths hidden', () => {
    assert.equal(
      sanitizeFailureText(
        "fatal: '/home/alice/repo/src/a.ts' and /home/alice/repo and /home/alice/other/b.ts",
        { root: '/home/alice/repo' },
      ),
      "fatal: 'src/a.ts' and <repository> and <path>",
    )
    assert.equal(
      sanitizeFailureText('C:\\work\\repo\\src\\a.ts and C:\\work\\other\\b.ts', {
        root: 'C:\\work\\repo',
      }),
      'src/a.ts and <path>',
    )
  })

  test('replaces longest sensitive paths first', () => {
    assert.equal(
      redactSensitiveText("watch '/secret/repo/sub' failed", {
        sensitivePaths: ['/secret/repo', '/secret/repo/sub'],
      }),
      "watch '<path>' failed",
    )
  })

  test('redacts credentials and paths before clipping oversized output', () => {
    const input = [
      "fatal: https://alice:super-secret@example.test/repo.git?token=top-secret '/home/alice/project/file.txt'",
      'second line',
      'third line',
      'fourth line',
      'fifth line',
      'x'.repeat(10_000),
    ].join('\n')
    const result = sanitizeFailureText(input)
    assert.ok(Array.from(result).length <= MAX_FAILURE_TEXT)
    assert.ok(result.split('\n').length <= 5)
    assert.doesNotMatch(result, /super-secret|top-secret|\/home\/alice|alice/)
    assert.match(result, /https:\/\/\*\*\*@example\.test\/repo\.git/)
    assert.match(result, /<path>/)
    assert.match(result, /…/)
    assert.match(result, /^fatal:/m)
  })

  test('clips a single enormous line to the character bound', () => {
    const result = sanitizeFailureText(`prefix ${'a'.repeat(50_000)}`)
    const length = Array.from(result).length
    assert.equal(length, MAX_FAILURE_TEXT)
    assert.ok(result.endsWith('…'))
  })
})

describe('failure normalization and log clipping', () => {
  test('GitGraphError sanitizes and bounds its message at construction', () => {
    const failure = new GitGraphError(
      'internal',
      `ENOENT: open '/home/alice/secret.txt' https://user:pass@example.test/r.git?token=x\n${'detail '.repeat(200)}`,
      500,
    )
    assert.ok(Array.from(failure.message).length <= MAX_FAILURE_TEXT)
    assert.doesNotMatch(failure.message, /alice|secret\.txt|user:pass|token=x/)
    assert.match(failure.message, /<path>/)
  })

  test('normalizeFailure bounds unexpected exceptions without exposing paths', () => {
    const failure = normalizeFailure(
      new Error(
        "EACCES: permission denied, open '/home/alice/project/file.txt' https://alice:secret@example.test/r.git?token=abc\n" +
          'x'.repeat(1000),
      ),
    )
    assert.equal(failure.code, 'internal')
    assert.equal(failure.status, 500)
    assert.ok(Array.from(failure.message).length <= MAX_FAILURE_TEXT)
    assert.doesNotMatch(failure.message, /alice|secret@|token=abc|file\.txt/)
    assert.match(failure.message, /<path>/)
  })

  test('plain normalized messages remain intact', () => {
    assert.equal(normalizeFailure(new Error('boom')).message, 'boom')
    assert.equal(normalizeFailure('plain failure').message, 'plain failure')
  })

  test('clipFailureText redacts and bounds one log line', () => {
    const clipped = clipFailureText(
      `failed https://alice:secret@example.test/r.git?token=abc '/home/alice/repo/f' ${'z'.repeat(1000)}`,
    )
    assert.ok(Array.from(clipped).length <= 300)
    assert.doesNotMatch(clipped, /alice|secret@|token=abc|\/home\/alice/)
    assert.match(clipped, /\*\*\*@example\.test/)
    assert.match(clipped, /<path>/)
    assert.equal(clipFailureText('plain log line'), 'plain log line')
  })
})
