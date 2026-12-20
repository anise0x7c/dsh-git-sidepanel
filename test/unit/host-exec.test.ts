/**
 * Classification of a failed Git invocation that had to answer.
 *
 * The function reads the fields `runGit` records, so a spawn failure, a
 * timeout and an unexpected exit are checked without a Git process.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GitGraphError } from '../../src/host/errors.ts'
import { type GitResult, gitExitCode, gitFailure } from '../../src/host/git/exec.ts'

/**
 * Build one finished invocation.
 * @param overrides - fields that differ from a failed run without output.
 * @returns the invocation record.
 */
function failedRun(overrides: Partial<GitResult> = {}): GitResult {
  return {
    ok: false,
    stdout: '',
    stderr: '',
    code: undefined,
    timedOut: false,
    failure: 'exit',
    ...overrides,
  }
}

test('a spawn failure means Git cannot run on the Host', () => {
  const failure = gitFailure(failedRun({ code: 'EACCES', failure: 'spawn' }), 'show-ref')
  assert.ok(failure instanceof GitGraphError)
  assert.equal(failure.code, 'git-unavailable')
  assert.equal(failure.status, 503)
})

test('a killed command is reported as a timeout', () => {
  const failure = gitFailure(failedRun({ timedOut: true, failure: 'timeout' }), 'for-each-ref')
  assert.equal(failure.code, 'git-timeout')
  assert.equal(failure.status, 504)
  assert.match(failure.message, /git for-each-ref did not finish in time/)
})

test('an output limit is reported separately from a timeout', () => {
  const failure = gitFailure(failedRun({ failure: 'output-limit' }), 'show')
  assert.equal(failure.code, 'git-output-limit')
  assert.equal(failure.status, 409)
  assert.match(failure.message, /git show produced more output than the Host can accept/)
})

test('a cancelled command is reported separately from a timeout', () => {
  const failure = gitFailure(failedRun({ failure: 'cancelled', cancelled: true }), 'commit')
  assert.equal(failure.code, 'git-cancelled')
  assert.equal(failure.status, 499)
  assert.match(failure.message, /git commit was cancelled/)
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
  assert.equal(
    failure.message,
    "fatal: detected dubious ownership in repository at '<path>'",
    'an absolute path outside a known repository is redacted',
  )
})

test('an unexpected exit without a message still names the command', () => {
  const failure = gitFailure(failedRun({ code: 128 }), 'symbolic-ref')
  assert.equal(failure.message, 'git symbolic-ref failed')
})

test('only an ordinary exit exposes a negative exit code', () => {
  assert.equal(gitExitCode(failedRun({ code: 1 })), 1)
  assert.equal(gitExitCode(failedRun({ code: 'EACCES', failure: 'spawn' })), undefined)
  assert.equal(gitExitCode(failedRun({ timedOut: true, failure: 'timeout' })), undefined)
  assert.equal(gitExitCode(failedRun({ failure: 'output-limit' })), undefined)
  assert.equal(gitExitCode(failedRun({ failure: 'cancelled' })), undefined)
})
