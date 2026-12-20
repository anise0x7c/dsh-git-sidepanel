/**
 * Structural checks for the repository row's geometry.
 *
 * These do not measure browser layout. They pin the width contract that keeps
 * the trailing menu control inside the list's overflow clip after the row
 * changed from a button to a flex item. DOM structure, class names and ARIA /
 * keyboard behavior live in `test/ui/repositories.test.ts`; only geometry and
 * theme tokens that markup cannot express stay here.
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

test('nested repository rows keep their positioning without a CSS guide layer', () => {
  const row = declarationsOf('.repoRow')
  assert.match(row, /position:\s*relative\s*;/)
  // The UI test asserts no guide element is rendered and the style
  // architecture gate rejects an orphaned guide class; this keeps the
  // CSS-only gradient layer out as well.
  assert.doesNotMatch(css, /repeating-linear-gradient\(/)
})

test('repository disclosure controls are square and sit in the reserved disclosure column with an inset hover layer', () => {
  const disclosure = declarationsOf('.disclosure')
  const highlight = declarationsOf('.disclosure::before')
  assert.match(disclosure, /position:\s*absolute\s*;/)
  assert.match(disclosure, /top:\s*0\s*;/)
  assert.match(disclosure, /width:\s*22px\s*;/)
  assert.match(disclosure, /height:\s*22px\s*;/)
  assert.match(disclosure, /background:\s*transparent\s*;/)
  assert.match(highlight, /inset:\s*2px\s*;/)
  assert.match(highlight, /pointer-events:\s*none\s*;/)
  assert.match(css, /\.disclosure:hover:not\(:disabled\)::before/)
  assert.match(css, /var\(--dsw-alias-interactive-bg-hover\)/)
})

test('the selected repository icon takes the primary tone', () => {
  const selected = declarationsOf('.repoSelectedIcon')
  assert.match(selected, /color:\s*var\(--dsw-alias-state-business-primary\)\s*;/)
})

test('repository row actions form one right-aligned strip beside the menu', () => {
  const actions = declarationsOf('.repoActions')
  assert.match(actions, /display:\s*flex\s*;/)
  assert.match(actions, /align-items:\s*center\s*;/)
  assert.match(actions, /gap:\s*2px\s*;/)
  assert.match(actions, /margin-left:\s*auto\s*;/)
})

test('the row Sync action widens for its divergence without leaving the compact slot', () => {
  const sync = declarationsOf('.repoSync')
  assert.match(sync, /width:\s*auto\s*;/)
  assert.match(sync, /min-width:\s*22px\s*;/)
  assert.match(sync, /gap:\s*4px\s*;/)
})
