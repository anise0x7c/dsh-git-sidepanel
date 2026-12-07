/**
 * Direct unit tests for the remembered change view and display order.
 *
 * These import `src/client/panel/view-preference.ts` directly — no React, no
 * plugin context, no built `client.js`. A storage that is missing, refuses
 * access or holds an unknown value must never break the panel, so every case
 * that is not a remembered tree view reads as the flat list and every case that
 * is not a remembered name or status order reads as the path order.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  CHANGE_SORT_STORAGE_KEY,
  CHANGE_VIEW_STORAGE_KEY,
  readChangeSort,
  readChangeView,
  writeChangeSort,
  writeChangeView,
} from '../../src/client/panel/view-preference.ts'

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

describe('readChangeView', () => {
  test('an empty storage opens the flat list', () => {
    assert.equal(readChangeView(recordingStorage()), 'list')
  })

  test('a remembered tree view is read back', () => {
    assert.equal(readChangeView(recordingStorage({ [CHANGE_VIEW_STORAGE_KEY]: 'tree' })), 'tree')
  })

  test('a remembered flat list is read back', () => {
    assert.equal(readChangeView(recordingStorage({ [CHANGE_VIEW_STORAGE_KEY]: 'list' })), 'list')
  })

  test('an unknown stored value falls back to the flat list', () => {
    assert.equal(readChangeView(recordingStorage({ [CHANGE_VIEW_STORAGE_KEY]: 'grid' })), 'list')
  })

  test('a storage that refuses the read falls back to the flat list', () => {
    assert.equal(readChangeView(refusingStorage()), 'list')
  })

  test('no storage at all falls back to the flat list', () => {
    assert.equal(readChangeView(undefined), 'list')
  })
})

describe('writeChangeView', () => {
  test('the chosen view is stored under the plugin key', () => {
    const storage = recordingStorage()
    writeChangeView('tree', storage)
    assert.equal(storage.getItem(CHANGE_VIEW_STORAGE_KEY), 'tree')
    assert.equal(readChangeView(storage), 'tree')
  })

  test('a later choice replaces the earlier one', () => {
    const storage = recordingStorage()
    writeChangeView('tree', storage)
    writeChangeView('list', storage)
    assert.equal(readChangeView(storage), 'list')
  })

  test('a refusing storage does not throw', () => {
    assert.doesNotThrow(() => writeChangeView('tree', refusingStorage()))
  })

  test('no storage at all does not throw', () => {
    assert.doesNotThrow(() => writeChangeView('tree', undefined))
  })
})

describe('readChangeSort', () => {
  test('an empty storage opens the path order', () => {
    assert.equal(readChangeSort(recordingStorage()), 'path')
  })

  test('a remembered order is read back', () => {
    assert.equal(readChangeSort(recordingStorage({ [CHANGE_SORT_STORAGE_KEY]: 'name' })), 'name')
    assert.equal(
      readChangeSort(recordingStorage({ [CHANGE_SORT_STORAGE_KEY]: 'status' })),
      'status',
    )
    assert.equal(readChangeSort(recordingStorage({ [CHANGE_SORT_STORAGE_KEY]: 'path' })), 'path')
  })

  test('an unknown stored value falls back to the path order', () => {
    assert.equal(readChangeSort(recordingStorage({ [CHANGE_SORT_STORAGE_KEY]: 'size' })), 'path')
  })

  test('a storage that refuses the read falls back to the path order', () => {
    assert.equal(readChangeSort(refusingStorage()), 'path')
  })

  test('no storage at all falls back to the path order', () => {
    assert.equal(readChangeSort(undefined), 'path')
  })

  test('the view and the order use their own keys', () => {
    const storage = recordingStorage()
    writeChangeView('tree', storage)
    writeChangeSort('status', storage)
    assert.equal(storage.getItem(CHANGE_VIEW_STORAGE_KEY), 'tree')
    assert.equal(storage.getItem(CHANGE_SORT_STORAGE_KEY), 'status')
    assert.equal(readChangeView(storage), 'tree')
    assert.equal(readChangeSort(storage), 'status')
  })
})

describe('writeChangeSort', () => {
  test('the chosen order is stored under the plugin key', () => {
    const storage = recordingStorage()
    writeChangeSort('name', storage)
    assert.equal(storage.getItem(CHANGE_SORT_STORAGE_KEY), 'name')
    assert.equal(readChangeSort(storage), 'name')
  })

  test('a later choice replaces the earlier one', () => {
    const storage = recordingStorage()
    writeChangeSort('status', storage)
    writeChangeSort('path', storage)
    assert.equal(readChangeSort(storage), 'path')
  })

  test('a refusing storage does not throw', () => {
    assert.doesNotThrow(() => writeChangeSort('name', refusingStorage()))
  })

  test('no storage at all does not throw', () => {
    assert.doesNotThrow(() => writeChangeSort('name', undefined))
  })
})
