/**
 * Plugin output channel lifecycle: each reading Session gets one lifecycle
 * row per plugin instance, independent of the other channels and other
 * Sessions; clearing removes it without it reappearing until a restart.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clearOutput, readOutput, resetOutput, runWithOutputSession } from '../src/host/output.ts'

test('each Session gets one scoped lifecycle row in the Plugin channel', () => {
  resetOutput()
  try {
    const first = readOutput('session-a', 'plugin', 0)
    assert.equal(first.entries.length, 1)
    assert.equal(first.entries[0]?.scope, 'lifecycle')
    assert.equal(first.entries[0]?.level, 'info')
    assert.equal(first.cursor, 1)

    const again = readOutput('session-a', 'plugin', first.cursor)
    assert.deepEqual(again.entries, [])
    assert.equal(again.cursor, first.cursor)

    runWithOutputSession('session-a', () => {
      readOutput('session-a', 'git', 0)
    })
    assert.deepEqual(readOutput('session-a', 'git', 0).entries, [])

    const other = readOutput('session-b', 'plugin', 0)
    assert.equal(other.entries.length, 1)
    assert.equal(other.entries[0]?.scope, 'lifecycle')
    assert.equal((other.entries[0]?.seq ?? 0) > first.cursor, true)
    assert.equal(readOutput('session-a', 'plugin', 0).entries.length, 1)
  } finally {
    resetOutput()
  }
})

test('clearing the Plugin channel keeps its lifecycle row gone until reset', () => {
  resetOutput()
  try {
    const first = readOutput('session-a', 'plugin', 0)
    assert.equal(first.entries.length, 1)
    clearOutput('session-a', 'plugin')
    assert.deepEqual(readOutput('session-a', 'plugin', 0).entries, [])

    resetOutput()
    const restarted = readOutput('session-a', 'plugin', 0)
    assert.equal(restarted.entries.length, 1)
    assert.equal(restarted.entries[0]?.scope, 'lifecycle')
  } finally {
    resetOutput()
  }
})
