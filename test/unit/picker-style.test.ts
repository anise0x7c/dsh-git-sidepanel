/**
 * Structural checks for the toolbar picker's two-column scrolling layout.
 *
 * These do not measure browser layout; they pin the flex columns, the
 * bounded, independently scrolling lists, the filter field and the narrow
 * stacked fallback owned by the picker stylesheet.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(
  new URL('../../src/client/panel/views/PickerPanel.module.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read one rule's declarations.
 * @param selector - class selector the rule is keyed by.
 * @returns the declaration block, without braces.
 */
function declarationsOf(selector: string): string {
  const match = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css)
  assert.ok(match?.[1] !== undefined, `PickerPanel.module.css has no ${selector} rule`)
  return match[1]
}

test('the picker lays repositories and branches out in side-by-side columns', () => {
  const columns = declarationsOf('.pickerColumns')
  const section = declarationsOf('.pickerSection')
  assert.match(columns, /display:\s*flex\s*;/)
  assert.match(columns, /align-items:\s*stretch\s*;/)
  assert.match(section, /flex:\s*1 1 0\s*;/)
  assert.doesNotMatch(css, /\.pickerBranchSection/, 'both columns share the same width')
  assert.match(css, /\.pickerSection\s*\+\s*\.pickerSection\s*\{[^}]*border-left:/)
})

test('each picker list scrolls independently inside its column', () => {
  const list = declarationsOf('.pickerList')
  assert.match(list, /min-height:\s*0\s*;/)
  assert.match(list, /max-height:\s*220px\s*;/)
  assert.match(list, /overflow-x:\s*hidden\s*;/)
  assert.match(list, /overflow-y:\s*auto\s*;/)
  assert.match(list, /overscroll-behavior:\s*contain\s*;/)
})

test('a narrow panel stacks the columns and keeps names readable', () => {
  assert.match(
    css,
    /@container\s*\(max-width:\s*360px\)\s*\{[\s\S]*\.pickerColumns\s*\{[^}]*flex-direction:\s*column\s*;/,
    'the columns stack when the panel is narrow',
  )
  assert.match(
    css,
    /@container\s*\(max-width:\s*360px\)\s*\{[\s\S]*\.pickerSection\s*\+\s*\.pickerSection\s*\{[^}]*border-top:/,
    'the stacked branch column replaces the vertical divider with a horizontal one',
  )
  assert.match(
    css,
    /@container\s*\(max-width:\s*360px\)\s*\{[\s\S]*\.pickerSection:first-child \.pickerList\s*\{[^}]*max-height:\s*88px\s*;/,
    'the repository list takes fewer rows than the branch list when stacked',
  )
})

test('the filter field owns its height and its clear control', () => {
  const body = declarationsOf('.pickerBody')
  const filter = declarationsOf('.pickerFilter')
  const input = declarationsOf('.pickerInput')
  const clear = declarationsOf('.pickerClear')
  assert.match(body, /container-type:\s*inline-size\s*;/)
  assert.match(filter, /position:\s*relative\s*;/)
  assert.match(input, /height:\s*28px\s*;/)
  assert.match(clear, /position:\s*absolute\s*;/)
  assert.match(clear, /right:\s*2px\s*;/)
})
