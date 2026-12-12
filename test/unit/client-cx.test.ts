/** CSS-module class joining regressions. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cx } from '../../src/client/styles/cx.ts'

test('cx joins resolved classes and drops inactive conditions', () => {
  assert.equal(cx('a', undefined, 'b', false, null, ''), 'a b')
  assert.equal(cx(), '')
  assert.equal(cx(false, null, undefined), '')
})

test('cx preserves the resolved scoped-plus-alias value as one entry', () => {
  const value = 'dshgg-card_abc123 dshgg-card'
  assert.equal(cx(value, 'dshgg-root'), `${value} dshgg-root`)
})
