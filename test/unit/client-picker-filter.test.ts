/**
 * Direct unit tests for the toolbar picker's pure filtering and path helpers.
 *
 * These import `src/client/panel/picker-filter.ts` directly — no React, no DOM
 * and no built bundle.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { matchesPickerFilter, pickerParentPath } from '../../src/client/panel/picker-filter.ts'

describe('matchesPickerFilter', () => {
  test('an empty filter matches every value', () => {
    assert.equal(matchesPickerFilter('', 'alpha'), true)
    assert.equal(matchesPickerFilter('', ''), true)
  })

  test('matches any searched value case-insensitively', () => {
    assert.equal(matchesPickerFilter('alp', 'Alpha', 'libs/alpha'), true)
    assert.equal(matchesPickerFilter('libs', 'alpha', 'libs/alpha'), true)
    assert.equal(matchesPickerFilter('missing', 'alpha', 'libs/alpha'), false)
  })
})

describe('pickerParentPath', () => {
  test('returns the parent directory of a nested repository path', () => {
    assert.equal(pickerParentPath('libs/core'), 'libs')
    assert.equal(pickerParentPath('libs/core/sub'), 'libs/core')
  })

  test('returns null for a top-level or empty path', () => {
    assert.equal(pickerParentPath(''), null)
    assert.equal(pickerParentPath('alpha'), null)
    assert.equal(pickerParentPath('/alpha'), null)
  })
})
