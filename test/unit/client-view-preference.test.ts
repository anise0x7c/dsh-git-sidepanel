/**
 * Unit tests for the profile-backed view visibility record.
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  createViewPreferenceSource,
  readViewPreference,
  VIEW_PREFERENCE_DEFAULTS,
  viewOperations,
} from '../../src/client/panel/view-preference.ts'
import type { ConfigForm, ConfigFormOp, ConfigFormSnapshot } from '../../src/client/types/dsh.ts'

function formOf(
  initial: Partial<ConfigFormSnapshot<unknown>> = {},
  options: { accept?: boolean; throwOnMutate?: boolean } = {},
): ConfigForm<unknown> & { readonly writes: ConfigFormOp[][] } {
  const snapshot: ConfigFormSnapshot<unknown> = {
    status: 'ready',
    value: { views: { ...VIEW_PREFERENCE_DEFAULTS } },
    base: { views: { ...VIEW_PREFERENCE_DEFAULTS } },
    user: {},
    revision: 1,
    writable: true,
    ...initial,
  }
  const writes: ConfigFormOp[][] = []
  const listeners = new Set<() => void>()
  return {
    writes,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async mutate(ops) {
      writes.push([...ops])
      if (options.throwOnMutate === true) throw new Error('refused')
      return options.accept !== false
    },
  }
}

describe('readViewPreference', () => {
  test('defaults Repositories to hidden and Workspace and Commit graph to shown', () => {
    assert.deepEqual(readViewPreference(undefined), {
      repositories: false,
      workspace: true,
      graph: true,
    })
    assert.deepEqual(readViewPreference({ views: {} }), readViewPreference(null))
  })

  test('accepts booleans and falls back for malformed fields', () => {
    assert.deepEqual(
      readViewPreference({
        views: { repositories: true, workspace: 'no', graph: false },
      }),
      { repositories: true, workspace: true, graph: false },
    )
    assert.deepEqual(readViewPreference({ views: null }), VIEW_PREFERENCE_DEFAULTS)
  })
})

describe('viewOperations', () => {
  test('writes chosen fields in fixed partition order', () => {
    assert.deepEqual(viewOperations({ graph: false, repositories: true, workspace: false }), [
      { op: 'set', path: ['views', 'repositories'], value: true },
      { op: 'set', path: ['views', 'workspace'], value: false },
      { op: 'set', path: ['views', 'graph'], value: false },
    ])
    assert.deepEqual(viewOperations({}), [])
  })
})

describe('createViewPreferenceSource', () => {
  test('publishes attached snapshots and writes the chosen field', async () => {
    const source = createViewPreferenceSource()
    assert.equal(source.getSnapshot().status, 'unavailable')
    assert.equal(await source.write({ repositories: true }), false)

    const form = formOf()
    let notified = 0
    const unsubscribe = source.subscribe(() => {
      notified += 1
    })
    source.attach(form)
    assert.equal(source.getSnapshot().status, 'ready')
    assert.equal(notified, 1)
    assert.equal(await source.write({ repositories: true }), true)
    assert.deepEqual(form.writes.at(-1), [
      { op: 'set', path: ['views', 'repositories'], value: true },
    ])

    source.attach(undefined)
    assert.equal(source.getSnapshot().status, 'unavailable')
    unsubscribe()
  })

  test('reports a refused or throwing write instead of throwing to the panel', async () => {
    const refused = createViewPreferenceSource()
    refused.attach(formOf({}, { accept: false }))
    assert.equal(await refused.write({ graph: false }), false)

    const throwing = createViewPreferenceSource()
    throwing.attach(formOf({}, { throwOnMutate: true }))
    assert.equal(await throwing.write({ graph: false }), false)
  })
})
