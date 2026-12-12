import assert from 'node:assert/strict'
import test from 'node:test'
import { menuAnchor } from '../../src/client/panel/menu-popover.tsx'

test('a floating menu anchors below its trigger and against the viewport', () => {
  assert.deepEqual(
    menuAnchor({ bottom: 100, right: 460, width: 24, height: 24 }, { width: 480, height: 900 }),
    { top: 106, right: 20, maxHeight: 786 },
  )
})

test('a floating menu keeps a usable height near the viewport bottom', () => {
  assert.deepEqual(
    menuAnchor({ bottom: 860, right: 10, width: 24, height: 24 }, { width: 480, height: 900 }),
    { top: 866, right: 470, maxHeight: 160 },
  )
})

test('a trigger that cannot be measured keeps the default menu position', () => {
  assert.equal(
    menuAnchor({ bottom: 0, right: 0, width: 0, height: 0 }, { width: 480, height: 900 }),
    undefined,
  )
})
