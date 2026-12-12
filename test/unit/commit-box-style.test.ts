/**
 * Structural checks for the generation button's placement.
 *
 * These do not measure browser layout. They pin the two facts the offset is
 * derived from — the message's first-line height and the button's own size —
 * so changing either one fails here instead of leaving the control a pixel or
 * two off the line it should sit on.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(
  new URL('../../src/client/panel/views/CommitBox.module.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

/**
 * Read one rule's declarations.
 * @param selector - class selector the rule is keyed by.
 * @returns the declaration block, without braces.
 */
function declarationsOf(selector: string): string {
  const match = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(css)
  assert.ok(match?.[1] !== undefined, `CommitBox.module.css has no ${selector} rule`)
  return match[1]
}

test('the generation button centres on the message first line', () => {
  const button = declarationsOf('.commitSuggest')
  const top = /top:\s*([^;]+);/.exec(button)?.[1]
  assert.ok(top !== undefined, 'the generation button declares a top offset')
  assert.match(
    top,
    /--dsw-font-xs-13-line-height/,
    'the offset follows the Host line-height token instead of a bare length',
  )
  assert.match(top, /,\s*\d+px\)/, 'the token carries a fallback for a Host that lacks it')
  assert.match(button, /height:\s*24px;/, 'the offset subtracts half of the button height')

  const message = declarationsOf('.commitMessage')
  assert.match(
    message,
    /padding:\s*6px\s+36px\s+6px\s+8px;/,
    'the offset assumes the message box padding it corrects for',
  )
  assert.match(message, /border:\s*0\.5px/, 'the offset assumes the message box border')
  assert.match(message, /font:\s*var\(--dsw-font-xs-13\);/, 'the first line uses the same token')
})
