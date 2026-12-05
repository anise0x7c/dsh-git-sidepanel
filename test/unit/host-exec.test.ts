/**
 * Classification of a failed Git invocation that had to answer.
 *
 * The function reads the fields `runGit` records, so a spawn failure, a
 * timeout and an unexpected exit are checked without a Git process.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GitGraphError } from '../../src/host/errors.ts'
import { type GitResult, gitFailure } from '../../src/host/git/exec.ts'

/**
 * Build one finished invocation.
 * @param overrides - fields that differ from a failed run without output.
 * @returns the invocation record.
 */
function failedRun(overrides: Partial<GitResult> = {}): GitResult {
  return { ok: false, stdout: '', stderr: '', code: undefined, timedOut: false, ...overrides }
}

test('a spawn failure means Git cannot run on the Host', () => {
  const failure = gitFailure(failedRun({ code: 'EACCES' }), 'show-ref')
  assert.ok(failure instanceof GitGraphError)
  assert.equal(failure.code, 'git-unavailable')
  assert.equal(failure.status, 503)
})

test('a killed command is reported as an unfinished command', () => {
  const failure = gitFailure(failedRun({ timedOut: true }), 'for-each-ref')
  assert.equal(failure.code, 'git-command-failed')
  assert.equal(failure.status, 409)
  assert.match(failure.message, /git for-each-ref did not finish in time/)
})

test('an unexpected exit keeps the message Git printed', () => {
  const failure = gitFailure(
    failedRun({
      code: 128,
      stderr: "fatal: detected dubious ownership in repository at '/repo'\n",
    }),
    'rev-parse',
  )
  assert.equal(failure.code, 'git-command-failed')
  assert.equal(failure.status, 409)
  assert.equal(failure.message, "fatal: detected dubious ownership in repository at '/repo'")
})

test('an unexpected exit without a message still names the command', () => {
  const failure = gitFailure(failedRun({ code: 128 }), 'symbolic-ref')
  assert.equal(failure.message, 'git symbolic-ref failed')
})
