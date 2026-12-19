/**
 * Structural checks for the repository row's geometry.
 *
 * These do not measure browser layout. They pin the width contract that keeps
 * the trailing menu control inside the list's overflow clip after the row
 * changed from a button to a flex item.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(
  new URL('../../src/client/panel/views/RepositoriesSection.module.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read one rule's declarations.
 * @param selector - class selector the rule is keyed by.
 * @returns the declaration block, without braces.
 */
function declarationsOf(selector: string): string {
  const match = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css)
  assert.ok(match?.[1] !== undefined, `RepositoriesSection.module.css has no ${selector} rule`)
  return match[1]
}

test('repository rows stretch inside the list without clipping their trailing menu control', () => {
  const list = declarationsOf('.list')
  const row = declarationsOf('.repoRow')
  assert.match(list, /display:\s*flex\s*;/)
  assert.match(list, /flex-direction:\s*column\s*;/)
  assert.match(list, /overflow-x:\s*hidden\s*;/)
  assert.match(row, /color:\s*inherit\s*;/, 'the shared row typography stays in control')
  assert.doesNotMatch(
    row,
    /\bwidth:\s*100%\s*;/,
    'a content-box width on the row div overflows the list and hides the menu trigger',
  )
})

test('nested repository rows draw their indent guides outside the row flex layout', () => {
  const row = declarationsOf('.repoRow')
  const guides = declarationsOf('.guides')
  assert.match(row, /position:\s*relative\s*;/)
  assert.match(guides, /position:\s*absolute\s*;/)
  assert.match(guides, /pointer-events:\s*none\s*;/)
  assert.match(guides, /repeating-linear-gradient\(/)
  assert.match(guides, /var\(--dsw-alias-border-l3\)/)
  assert.match(guides, /14px/)
})
