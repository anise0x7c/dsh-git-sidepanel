/**
 * Unit tests for the Host's bounded output channel: Session separation,
 * cursors, clearing and the retention bound. No Git process and no DOM.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearOutput,
  logInfo,
  logWarning,
  MAX_OUTPUT_ENTRIES,
  readOutput,
  resetOutput,
  runWithOutputSession,
} from '../../src/host/output.ts'
import type { OutputEntry } from '../../src/shared/git.ts'

test('output entries stay with the Session that wrote them, in cursor order', () => {
  resetOutput()
  runWithOutputSession('session-1', () => {
    logInfo('git', 'first line')
    logWarning('git', 'second line')
  })
  runWithOutputSession('session-2', () => {
    logInfo('model', 'another session')
  })

  const first = readOutput('session-1', 0)
  assert.deepEqual(
    first.entries.map((entry) => entry.message),
    ['first line', 'second line'],
  )
  assert.deepEqual(
    first.entries.map((entry) => entry.level),
    ['info', 'warning'],
  )
  assert.equal(first.cursor, first.entries.at(-1)?.seq)
  assert.equal(first.truncated, false)
  assert.deepEqual(readOutput('session-1', first.cursor).entries, [])

  const other = readOutput('session-2', 0)
  assert.deepEqual(
    other.entries.map((entry) => entry.message),
    ['another session'],
  )
})

test('work outside a Session is not written to any channel', () => {
  resetOutput()
  logInfo('git', 'unowned')
  assert.deepEqual(readOutput('session-1', 0).entries, [])
})

test('clearing one Session leaves another Session entries intact', () => {
  resetOutput()
  runWithOutputSession('session-1', () => logInfo('git', 'one'))
  runWithOutputSession('session-2', () => logInfo('git', 'two'))
  clearOutput('session-1')
  assert.deepEqual(readOutput('session-1', 0).entries, [])
  assert.deepEqual(
    readOutput('session-2', 0).entries.map((entry) => entry.message),
    ['two'],
  )
})

test('the channel keeps the newest bounded entries and reports dropped ones', () => {
  resetOutput()
  const total = MAX_OUTPUT_ENTRIES + 5
  runWithOutputSession('session-1', () => {
    for (let index = 0; index < total; index += 1) logInfo('git', `line ${index}`)
  })

  const collected: OutputEntry[] = []
  let cursor = 0
  for (;;) {
    const page = readOutput('session-1', cursor)
    collected.push(...page.entries)
    if (page.entries.length === 0) break
    cursor = page.cursor
  }
  assert.equal(collected.length, MAX_OUTPUT_ENTRIES)
  assert.equal(collected[0]?.message, 'line 5')
  assert.equal(collected.at(-1)?.message, `line ${total - 1}`)

  assert.equal(readOutput('session-1', 1).truncated, true)
  assert.equal(readOutput('session-1', 6).truncated, false)
})

test('a cursor beyond the retained sequence reads the channel from the start', () => {
  resetOutput()
  runWithOutputSession('session-1', () => logInfo('git', 'after restart'))
  const recovered = readOutput('session-1', 50)
  assert.deepEqual(
    recovered.entries.map((entry) => entry.message),
    ['after restart'],
  )
  assert.equal(recovered.cursor, 1)
})
