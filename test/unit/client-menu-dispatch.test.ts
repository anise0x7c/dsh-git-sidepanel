/**
 * Direct unit tests for the pure menu command dispatcher moved out of the
 * React hook. No React, no DOM and no bundle are involved.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  dispatchMenuCommand,
  type MenuCommandOptions,
} from '../../src/client/panel/commands/menu-dispatch.ts'
import type { ChangeEntry, RepositoryStatus } from '../../src/client/types/domain.ts'
import type { LocaleBinder } from '../../src/client/types/dsh.ts'

/** One changed-file entry with stable defaults. */
function change(path: string, fields: Partial<ChangeEntry> = {}): ChangeEntry {
  return {
    kind: 'ordinary',
    x: '.',
    y: 'M',
    path,
    conflict: false,
    untracked: false,
    ...fields,
  }
}

const repo: RepositoryStatus = {
  root: '/repo',
  cwd: '/repo',
  branch: 'main',
  detached: false,
  unborn: false,
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  headOid: 'a'.repeat(40),
  state: 'idle',
}

const t: LocaleBinder = (key, params) =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`

/** Recorder with every callback the dispatcher may invoke. */
function fixture(overrides: Partial<MenuCommandOptions> = {}) {
  const events: string[] = []
  const calls: Array<{ readonly label: string; readonly value: unknown }> = []
  const stage = (entries: readonly ChangeEntry[]) => {
    calls.push({ label: 'stage', value: entries.map((entry) => entry.path) })
    return Promise.resolve()
  }
  const unstage = (entries: readonly ChangeEntry[]) => {
    calls.push({ label: 'unstage', value: entries.map((entry) => entry.path) })
    return Promise.resolve()
  }
  const openDiff = (entry: ChangeEntry, mode: 'staged' | 'changes') => {
    calls.push({ label: 'openDiff', value: `${entry.path}:${mode}` })
  }
  const setConfirm = (value: unknown) => {
    calls.push({ label: 'setConfirm', value })
  }
  const options: MenuCommandOptions = {
    sessionId: 'session-1',
    panelId: 'panel-1',
    repo,
    busyRef: { current: null },
    t,
    files: [
      change('src/app.js'),
      change('src/conflict.js', { conflict: true }),
      change('src/untracked.js', { kind: 'untracked', x: '?', y: '?', untracked: true }),
      change('src/staged.js', { x: 'M', y: '.' }),
    ],
    stagedFiles: [change('src/staged.js', { x: 'M', y: '.' })],
    changedFiles: [
      change('src/app.js'),
      change('src/conflict.js', { conflict: true }),
      change('src/untracked.js', { kind: 'untracked', x: '?', y: '?', untracked: true }),
    ],
    mergeFiles: [change('src/conflict.js', { conflict: true })],
    refreshAll: () => {
      events.push('refreshAll')
    },
    stage,
    unstage,
    ignore: () => Promise.resolve(),
    checkout: () => {},
    checkoutDetached: () => {},
    createBranch: () => {},
    createTag: () => {},
    deleteBranch: () => {},
    viewCommit: () => true,
    setConfirm,
    notify: (text, success) => {
      events.push(`notify:${text}:${String(success)}`)
    },
    openDiff,
    ...overrides,
  }
  return { options, events, calls }
}

describe('dispatchMenuCommand', () => {
  test('ignores commands addressed to another session or panel and outside a repository', () => {
    for (const overrides of [
      { sessionId: 'other' },
      { panelId: 'other' },
      { repo: null },
    ] as const) {
      const { options, events, calls } = fixture(overrides)
      dispatchMenuCommand(options, { type: 'refresh', sessionId: 'session-1', panelId: 'panel-1' })
      assert.deepEqual(events, [], JSON.stringify(overrides))
      assert.deepEqual(calls, [], JSON.stringify(overrides))
    }
  })

  test('stages matching conflicted and unstaged paths with conflicts first', () => {
    const { options, calls } = fixture()
    dispatchMenuCommand(options, {
      type: 'stage',
      sessionId: 'session-1',
      panelId: 'panel-1',
      paths: ['src/app.js', 'src/conflict.js', 'src/untracked.js'],
    })
    assert.deepEqual(calls, [
      { label: 'stage', value: ['src/conflict.js', 'src/app.js', 'src/untracked.js'] },
    ])
  })

  test('unstages only matching staged paths and reports a stale target otherwise', () => {
    const { options, calls, events } = fixture()
    dispatchMenuCommand(options, {
      type: 'unstage',
      sessionId: 'session-1',
      paths: ['src/staged.js'],
    })
    dispatchMenuCommand(options, { type: 'unstage', paths: ['src/app.js'] })
    assert.deepEqual(calls, [{ label: 'unstage', value: ['src/staged.js'] }])
    assert.deepEqual(events, ['notify:menu.stale:false'])
  })

  test('opens a diff from the preferred section and falls back to the other pool', () => {
    const { options, calls } = fixture()
    dispatchMenuCommand(options, { type: 'open', section: 'staged', path: 'src/staged.js' })
    dispatchMenuCommand(options, { type: 'open', section: 'merge', path: 'src/app.js' })
    assert.deepEqual(calls, [
      { label: 'openDiff', value: 'src/staged.js:staged' },
      { label: 'openDiff', value: 'src/app.js:changes' },
    ])
  })

  test('asks for one discard confirmation when a single row is targeted', () => {
    const { options, calls } = fixture()
    dispatchMenuCommand(options, { type: 'discard', single: true, paths: ['src/app.js'] })
    assert.equal(calls.length, 1)
    assert.equal(calls[0]?.label, 'setConfirm')
    const confirm = calls[0]?.value as { readonly kind: string; readonly entry?: ChangeEntry }
    assert.equal(confirm.kind, 'discard')
    assert.equal(confirm.entry?.path, 'src/app.js')
  })

  test('ignores unknown paths for an action and reports the target stale', () => {
    const { options, events, calls } = fixture()
    dispatchMenuCommand(options, { type: 'ignore', path: 'missing.js' })
    dispatchMenuCommand(options, { type: 'open', paths: [] })
    assert.deepEqual(calls, [])
    assert.deepEqual(events, ['notify:menu.stale:false', 'notify:menu.stale:false'])
  })

  test('reports a busy write for any mutating command except viewCommit', () => {
    const { options, events, calls } = fixture({ busyRef: { current: 'stage' } })
    dispatchMenuCommand(options, { type: 'refresh' })
    dispatchMenuCommand(options, { type: 'viewCommit', oid: 'a'.repeat(40) })
    dispatchMenuCommand(options, { type: 'stage', paths: ['src/app.js'] })
    assert.deepEqual(events, ['refreshAll', 'notify:menu.busy:false'])
    assert.deepEqual(calls, [])
  })
})
