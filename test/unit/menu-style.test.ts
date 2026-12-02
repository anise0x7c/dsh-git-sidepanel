/** Structural menu regressions; these do not measure computed styles. */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const sheet = readFileSync(
  new URL('../../src/client/styles/branch-menu.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read the declarations of one leaf rule.
 * @param selector - the exact selector text of the rule.
 * @returns its declarations joined across repeats in source order.
 */
function declarations(selector: string): string {
  const found = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((match) => (match[1] ?? '').trim() === selector)
    .map((match) => match[2] ?? '')
  assert.ok(found.length > 0, `missing menu rule for ${selector}`)
  return found.join('\n')
}

test('an unavailable menu command dims like the host menu rows', () => {
  // The host's menu draws disabled rows at 40% opacity with a not-allowed
  // pointer; the plugin's own menus follow that treatment instead of leaving
  // the row looking enabled.
  const disabled = declarations('.dshgg-menuItem:disabled')
  assert.match(disabled, /opacity:\s*0\.4/)
  assert.match(disabled, /cursor:\s*not-allowed/)
})

test('an unavailable menu command never takes the hover fill', () => {
  const hover = declarations('.dshgg-menuItem:hover:not(:disabled)')
  assert.match(hover, /background:\s*var\(--dsw-alias-interactive-bg-hover\)/)
  assert.doesNotMatch(sheet, /\.dshgg-menuItem:hover\s*\{/)
})
