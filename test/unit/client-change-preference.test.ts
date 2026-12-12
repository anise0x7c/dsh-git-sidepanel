/**
 * Direct unit tests for the profile-backed change view and display order.
 *
 * These import `src/client/panel/change-preference.ts` directly — no React, no
 * plugin context, no built `client.js`. A composition without a settings form,
 * a profile that refuses a write and a record that names no known view or order
 * must never break the panel, so every case that is not a stored tree view
 * reads as the flat list and every case that is not a stored name or status
 * order reads as the path order.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  CHANGE_PREFERENCE_DEFAULTS,
  clearLegacyPreference,
  createChangePreferenceSource,
  LEGACY_CHANGE_SORT_KEY,
  LEGACY_CHANGE_VIEW_KEY,
  preferenceOperations,
  readChangePreference,
  readLegacyPreference,
  recordsPreference,
} from '../../src/client/panel/change-preference.ts'
import { createConfigForm } from '../support/fake-ctx.ts'

/** A storage whose every access throws, as a privacy-restricted page does. */
function refusingStorage(): Storage {
  const refuse = (): never => {
    throw new Error('storage is blocked')
  }
  return {
    get length(): number {
      return refuse()
    },
    clear: refuse,
    getItem: refuse,
    key: refuse,
    removeItem: refuse,
    setItem: refuse,
  }
}

/** A storage that records writes and answers reads from one map. */
function recordingStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial))
  return {
    get length(): number {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

/** Expose one storage as the page's `localStorage` while `run` executes. */
async function withStorage<Value>(storage: Storage, run: () => Promise<Value>): Promise<Value> {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
  try {
    return await run()
  } finally {
    if (previous === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
    else Object.defineProperty(globalThis, 'localStorage', previous)
  }
}

/** Let the import's queued write and its continuation settle. */
async function settle(): Promise<void> {
  await new Promise<void>((resolve) => {
    setImmediate(resolve)
  })
}

describe('readChangePreference', () => {
  test('anything that is not a namespace value opens the flat list in path order', () => {
    for (const value of [undefined, null, 'tree', 42, []]) {
      assert.deepEqual(readChangePreference(value), CHANGE_PREFERENCE_DEFAULTS)
    }
    assert.deepEqual(readChangePreference({}), CHANGE_PREFERENCE_DEFAULTS)
    assert.deepEqual(readChangePreference({ changes: null }), CHANGE_PREFERENCE_DEFAULTS)
  })

  test('a stored tree view and name order are read back', () => {
    assert.deepEqual(readChangePreference({ changes: { view: 'tree', sort: 'name' } }), {
      view: 'tree',
      sort: 'name',
    })
  })

  test('an unknown member falls back to its default', () => {
    assert.deepEqual(readChangePreference({ changes: { view: 'grid', sort: 'size' } }), {
      view: 'list',
      sort: 'path',
    })
  })
})

describe('recordsPreference', () => {
  test('only the profile layer that writes the section counts as a record', () => {
    assert.equal(recordsPreference({ changes: { view: 'tree' } }), true)
    assert.equal(recordsPreference({ aiCommit: { language: 'zh' } }), false)
    assert.equal(recordsPreference({}), false)
    assert.equal(recordsPreference(undefined), false)
    assert.equal(recordsPreference(null), false)
  })
})

describe('preferenceOperations', () => {
  test('one set operation per chosen field', () => {
    assert.deepEqual(preferenceOperations({ view: 'tree', sort: 'status' }), [
      { op: 'set', path: ['changes', 'view'], value: 'tree' },
      { op: 'set', path: ['changes', 'sort'], value: 'status' },
    ])
    assert.deepEqual(preferenceOperations({ sort: 'name' }), [
      { op: 'set', path: ['changes', 'sort'], value: 'name' },
    ])
    assert.deepEqual(preferenceOperations({}), [])
  })
})

describe('the browser keys an earlier release wrote', () => {
  test('known values are read and unusable ones are left out', () => {
    assert.deepEqual(
      readLegacyPreference(
        recordingStorage({ [LEGACY_CHANGE_VIEW_KEY]: 'tree', [LEGACY_CHANGE_SORT_KEY]: 'status' }),
      ),
      { view: 'tree', sort: 'status' },
    )
    assert.deepEqual(
      readLegacyPreference(
        recordingStorage({ [LEGACY_CHANGE_VIEW_KEY]: 'grid', [LEGACY_CHANGE_SORT_KEY]: 'size' }),
      ),
      {},
    )
    assert.deepEqual(readLegacyPreference(recordingStorage()), {})
  })

  test('a storage that refuses the read and no storage at all answer with nothing', (context) => {
    context.mock.method(console, 'warn', () => {})
    assert.deepEqual(readLegacyPreference(refusingStorage()), {})
    assert.deepEqual(readLegacyPreference(undefined), {})
  })

  test('clearing drops both keys and a refusing storage does not throw', (context) => {
    context.mock.method(console, 'warn', () => {})
    const storage = recordingStorage({
      [LEGACY_CHANGE_VIEW_KEY]: 'tree',
      [LEGACY_CHANGE_SORT_KEY]: 'name',
    })
    clearLegacyPreference(storage)
    assert.equal(storage.getItem(LEGACY_CHANGE_VIEW_KEY), null)
    assert.equal(storage.getItem(LEGACY_CHANGE_SORT_KEY), null)
    assert.doesNotThrow(() => clearLegacyPreference(refusingStorage()))
    assert.doesNotThrow(() => clearLegacyPreference(undefined))
  })
})

describe('createChangePreferenceSource', () => {
  test('without a settings form the panel reads the defaults and no write is stored', async (context) => {
    const warning = context.mock.method(console, 'warn', () => {})
    const source = createChangePreferenceSource()
    const snapshot = source.getSnapshot()
    assert.equal(snapshot.status, 'unavailable')
    assert.equal(snapshot.writable, false)
    assert.deepEqual(snapshot.preference, CHANGE_PREFERENCE_DEFAULTS)
    assert.equal(await source.write({ view: 'tree' }), false)
    assert.equal(warning.mock.callCount(), 1)
  })

  test('attaching a form publishes its record and notifies subscribers', () => {
    const source = createChangePreferenceSource()
    const form = createConfigForm({
      value: { changes: { view: 'tree', sort: 'name' } },
      user: { changes: { view: 'tree', sort: 'name' } },
    })
    let notified = 0
    const unsubscribe = source.subscribe(() => {
      notified += 1
    })
    source.attach(form.form)
    assert.equal(notified, 1)
    const snapshot = source.getSnapshot()
    assert.equal(snapshot.status, 'ready')
    assert.equal(snapshot.recorded, true)
    assert.deepEqual(snapshot.preference, { view: 'tree', sort: 'name' })
    // Nothing changed, so the same reference comes back and nobody is notified.
    assert.equal(source.getSnapshot(), snapshot)
    assert.equal(notified, 1)
    form.publish({ ...form.form.getSnapshot(), value: { changes: { view: 'list', sort: 'path' } } })
    assert.equal(notified, 2)
    assert.deepEqual(source.getSnapshot().preference, CHANGE_PREFERENCE_DEFAULTS)
    unsubscribe()
    source.attach(undefined)
    assert.equal(notified, 2, 'an unsubscribed listener is not called any more')
    assert.equal(source.getSnapshot().status, 'unavailable')
  })

  test('a write stores the chosen field and the mirror fences it with its newest revision', async () => {
    const source = createChangePreferenceSource()
    const form = createConfigForm()
    source.attach(form.form)
    assert.equal(await source.write({ view: 'tree' }), true)
    assert.deepEqual(form.writes, [
      { ops: [{ op: 'set', path: ['changes', 'view'], value: 'tree' }], revision: undefined },
    ])
    assert.deepEqual(source.getSnapshot().preference, { view: 'tree', sort: 'path' })
  })

  test('a refused write resolves false and a form that has not answered stores nothing', async (context) => {
    const warning = context.mock.method(console, 'warn', () => {})
    const source = createChangePreferenceSource()
    const form = createConfigForm()
    source.attach(form.form)
    form.accept = false
    assert.equal(await source.write({ sort: 'name' }), false)
    assert.deepEqual(source.getSnapshot().preference, CHANGE_PREFERENCE_DEFAULTS)

    const loading = createChangePreferenceSource()
    loading.attach(createConfigForm({ status: 'loading' }).form)
    assert.equal(await loading.write({ view: 'tree' }), false)
    assert.equal(warning.mock.callCount(), 1)
  })

  test('the first ready record imports what an earlier release left in browser storage', async () => {
    const storage = recordingStorage({
      [LEGACY_CHANGE_VIEW_KEY]: 'tree',
      [LEGACY_CHANGE_SORT_KEY]: 'name',
    })
    const source = createChangePreferenceSource()
    const form = createConfigForm()
    await withStorage(storage, async () => {
      source.attach(form.form)
      await settle()
    })
    assert.deepEqual(form.writes, [
      {
        ops: [
          { op: 'set', path: ['changes', 'view'], value: 'tree' },
          { op: 'set', path: ['changes', 'sort'], value: 'name' },
        ],
        revision: undefined,
      },
    ])
    assert.equal(storage.getItem(LEGACY_CHANGE_VIEW_KEY), null)
    assert.equal(storage.getItem(LEGACY_CHANGE_SORT_KEY), null)
    assert.deepEqual(source.getSnapshot().preference, { view: 'tree', sort: 'name' })
  })

  test('a refused import keeps the browser keys for the next opening', async () => {
    const storage = recordingStorage({ [LEGACY_CHANGE_VIEW_KEY]: 'tree' })
    const source = createChangePreferenceSource()
    const form = createConfigForm()
    form.accept = false
    await withStorage(storage, async () => {
      source.attach(form.form)
      await settle()
    })
    assert.equal(form.writes.length, 1)
    assert.equal(storage.getItem(LEGACY_CHANGE_VIEW_KEY), 'tree')
    assert.deepEqual(source.getSnapshot().preference, CHANGE_PREFERENCE_DEFAULTS)
  })

  test('a profile that already records the section drops the stale keys without a write', async () => {
    const storage = recordingStorage({ [LEGACY_CHANGE_SORT_KEY]: 'status' })
    const source = createChangePreferenceSource()
    const form = createConfigForm({
      value: { changes: { view: 'tree', sort: 'path' } },
      user: { changes: { view: 'tree' } },
    })
    await withStorage(storage, async () => {
      source.attach(form.form)
      await settle()
    })
    assert.equal(form.writes.length, 0)
    assert.equal(storage.getItem(LEGACY_CHANGE_SORT_KEY), null)
    assert.deepEqual(source.getSnapshot().preference, { view: 'tree', sort: 'path' })
  })

  test('nothing to import writes nothing', async () => {
    const source = createChangePreferenceSource()
    const form = createConfigForm()
    await withStorage(recordingStorage(), async () => {
      source.attach(form.form)
      await settle()
    })
    assert.equal(form.writes.length, 0)
  })
})
