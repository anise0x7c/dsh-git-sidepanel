/**
 * Direct unit tests for the `inert` value the panel writes on the Host's React.
 *
 * These import `src/client/panel/inert.ts` directly — no React and no DOM.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { inertValue } from '../../src/client/panel/inert.ts'

test('the inert value follows the React line the Host supplies', () => {
  // React 18 drops a boolean for an attribute it does not know and writes the
  // string; React 19 types the attribute as a boolean and reads an empty
  // string as false, so each line gets the value it honours.
  assert.equal(inertValue('18.3.1'), '')
  assert.equal(inertValue('18.2.0'), '')
  assert.equal(inertValue('19.3.1'), true)
  assert.equal(inertValue('20.0.0'), true)
})
