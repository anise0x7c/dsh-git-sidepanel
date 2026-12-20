/**
 * Unit tests for the Host's bounded output channel: Session separation,
 * cursors, clearing and the retention bound. No Git process and no DOM.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearOutput,
  logCommitInfo,
  logInfo,
  logPluginError,
  logPluginWarning,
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

  const first = readOutput('session-1', 'git', 0)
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
  assert.deepEqual(readOutput('session-1', 'git', first.cursor).entries, [])

  const other = readOutput('session-2', 'git', 0)
  assert.deepEqual(
    other.entries.map((entry) => entry.message),
    ['another session'],
  )
})

test('work outside a Session is not written to any channel', () => {
  resetOutput()
  logInfo('git', 'unowned')
  assert.deepEqual(readOutput('session-1', 'git', 0).entries, [])
})

test('clearing one Session leaves another Session entries intact', () => {
  resetOutput()
  runWithOutputSession('session-1', () => logInfo('git', 'one'))
  runWithOutputSession('session-2', () => logInfo('git', 'two'))
  clearOutput('session-1', 'git')
  assert.deepEqual(readOutput('session-1', 'git', 0).entries, [])
  assert.deepEqual(
    readOutput('session-2', 'git', 0).entries.map((entry) => entry.message),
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
    const page = readOutput('session-1', 'git', cursor)
    collected.push(...page.entries)
    if (page.entries.length === 0) break
    cursor = page.cursor
  }
  assert.equal(collected.length, MAX_OUTPUT_ENTRIES)
  assert.equal(collected[0]?.message, 'line 5')
  assert.equal(collected.at(-1)?.message, `line ${total - 1}`)

  assert.equal(readOutput('session-1', 'git', 1).truncated, true)
  assert.equal(readOutput('session-1', 'git', 6).truncated, false)
})

test('a cursor beyond the retained sequence reads the channel from the start', () => {
  resetOutput()
  runWithOutputSession('session-1', () => logInfo('git', 'after restart'))
  const recovered = readOutput('session-1', 'git', 50)
  assert.deepEqual(
    recovered.entries.map((entry) => entry.message),
    ['after restart'],
  )
  assert.equal(recovered.cursor, 1)
})

test('the commit channel stays separate from the Git channel', () => {
  resetOutput()
  runWithOutputSession('session-1', () => {
    logInfo('git', 'git row')
    logCommitInfo('suggest', 'commit row')
  })

  assert.deepEqual(
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message),
    ['git row'],
  )
  assert.deepEqual(
    readOutput('session-1', 'commit', 0).entries.map((entry) => entry.message),
    ['commit row'],
  )

  clearOutput('session-1', 'commit')
  assert.deepEqual(readOutput('session-1', 'commit', 0).entries, [])
  assert.deepEqual(
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message),
    ['git row'],
    'clearing the commit channel leaves the Git channel intact',
  )
})

test('each channel keeps its own retention bound', () => {
  resetOutput()
  const total = MAX_OUTPUT_ENTRIES + 2
  runWithOutputSession('session-1', () => {
    for (let index = 0; index < total; index += 1) logCommitInfo('suggest', `commit ${index}`)
    logInfo('git', 'git row')
  })

  const collected: OutputEntry[] = []
  let cursor = 0
  for (;;) {
    const page = readOutput('session-1', 'commit', cursor)
    collected.push(...page.entries)
    if (page.entries.length === 0) break
    cursor = page.cursor
  }
  assert.equal(collected.length, MAX_OUTPUT_ENTRIES)
  assert.equal(collected[0]?.message, 'commit 2')
  assert.deepEqual(
    readOutput('session-1', 'git', 0).entries.map((entry) => entry.message),
    ['git row'],
    'the commit flood did not evict the Git row',
  )
})

test('plugin entries without a Session are dropped instead of shared', () => {
  resetOutput()
  // The guard, body reading and Session resolution all run before a Session
  // is known; a row with no owner must not leak into any panel.
  logPluginWarning('trust', 'origin')
  logPluginError('dispatch', '[internal] boom')
  logPluginWarning('body', 'json-parse: 1 bytes', '')
  logInfo('git', 'unowned git line')

  const plugin = readOutput('session-1', 'plugin', 0)
  assert.deepEqual(plugin.entries, [])
  assert.equal(plugin.cursor, 0)
  assert.deepEqual(
    readOutput('session-2', 'plugin', 0).entries,
    [],
    'no panel can read an entry that has no Session',
  )
  clearOutput('session-1', 'plugin')
  assert.deepEqual(readOutput('session-1', 'plugin', 0).entries, [])
  assert.deepEqual(readOutput('session-2', 'plugin', 0).entries, [])
  assert.deepEqual(readOutput('session-1', 'git', 0).entries, [], 'the Git channel stays owned')
})

test('plugin entries stay with their Session, and an explicit tag wins', () => {
  resetOutput()
  runWithOutputSession('session-1', () => logPluginError('dispatch', 'linking failed'))
  logPluginWarning('body', 'json-parse: 7 bytes')
  runWithOutputSession('session-1', () =>
    logPluginWarning('watch', 'for another panel', 'session-2'),
  )

  assert.deepEqual(
    readOutput('session-1', 'plugin', 0).entries.map((entry) => entry.message),
    ['linking failed'],
  )
  assert.deepEqual(
    readOutput('session-2', 'plugin', 0).entries.map((entry) => entry.message),
    ['for another panel'],
    'an explicit Session tag overrides the active Session',
  )
  assert.deepEqual(
    readOutput('session-3', 'plugin', 0).entries,
    [],
    'a panel outside both Sessions sees nothing',
  )
})

test('clearing the plugin channel keeps another Session entries', () => {
  resetOutput()
  logPluginWarning('trust', 'host-header')
  runWithOutputSession('session-1', () => logPluginError('dispatch', 'one'))
  runWithOutputSession('session-2', () => logPluginError('dispatch', 'two'))

  clearOutput('session-1', 'plugin')
  assert.deepEqual(readOutput('session-1', 'plugin', 0).entries, [])
  assert.deepEqual(
    readOutput('session-2', 'plugin', 0).entries.map((entry) => entry.message),
    ['two'],
    'another Session keeps its plugin rows and the unowned row was never stored',
  )
})
